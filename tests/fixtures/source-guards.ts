import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const file = `${directory}/${entry.name}`;
      return entry.isDirectory()
        ? sourceFiles(file)
        : /\.tsx?$/.test(file) && !file.endsWith(".d.ts")
          ? [file]
          : [];
    })
    .sort();
}

export function syntax(
  file: string,
  text = readFileSync(file, "utf8"),
): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

const repoRoot = path.resolve(import.meta.dirname, "../..");
function within({ base, target }: { base: string; target: string }): boolean {
  const relative = path.relative(base, target);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

/**
 * Every game's package name (`games/<id>/package.json`), by its directory id: Fuse Riders' is `fuse-riders-game`. A
 * game still being scaffolded, with source but no package yet, is named by its directory so the guard still covers it.
 */
export function gamePackages(root = repoRoot): Map<string, string> {
  return new Map(
    readdirSync(path.join(root, "games"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry): [string, string] => {
        const manifest = path.join(root, "games", entry.name, "package.json");
        if (!existsSync(manifest)) return [entry.name, entry.name];
        const { name } = JSON.parse(readFileSync(manifest, "utf8")) as {
          name: string;
        };
        return [entry.name, name];
      }),
  );
}

/**
 * Why `specifier`, imported from `file` in `games/<game>/`, leaves that game, or undefined when it may. A game
 * imports its own modules and the shared packages (by name or by path), never another game, by package name or by
 * path, and nothing else outside it, such as `service/`.
 */
export function gameImportViolation(
  { game, file, specifier }: { game: string; file: string; specifier: string },
  packages: ReadonlyMap<string, string> = gamePackages(),
  root = repoRoot,
): string | undefined {
  if (!specifier.startsWith(".")) {
    const other = [...packages].find(
      ([id, name]) =>
        id !== game && (specifier === name || specifier.startsWith(`${name}/`)),
    );
    return other ? `${specifier} is the game ${other[0]}` : undefined;
  }
  const target = path.resolve(path.dirname(file), specifier);
  return within({ base: path.join(root, "games", game), target }) ||
    within({ base: path.join(root, "packages"), target })
    ? undefined
    : `${specifier} leaves games/${game}/`;
}

type Member = ts.PropertyAccessExpression | ts.ElementAccessExpression;

function isMember(node: ts.Node): node is Member {
  return (
    ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
  );
}

function keyOf(member: Member) {
  if (ts.isPropertyAccessExpression(member)) return member.name.text;
  return member.argumentExpression &&
    ts.isStringLiteralLike(member.argumentExpression)
    ? member.argumentExpression.text
    : undefined;
}

function mathObject(node: ts.Node, file: ts.SourceFile): boolean {
  if (ts.isIdentifier(node)) return node.text === "Math";
  return (
    isMember(node) &&
    node.expression.getText(file) === "globalThis" &&
    keyOf(node) === "Math"
  );
}

function extractsMath(node: ts.Node, file: ts.SourceFile): boolean {
  if (!mathObject(node, file)) return false;
  const parent = node.parent;
  if (isMember(parent) && parent.expression === node) return false;
  // The Math in globalThis.Math is a property name, not a second extraction.
  return !(
    ts.isPropertyAccessExpression(parent) &&
    parent.name === node &&
    mathObject(parent, file)
  );
}

function isPower(node: ts.Node): boolean {
  if (!ts.isBinaryExpression(node)) return false;
  const op = node.operatorToken.kind;
  return (
    op === ts.SyntaxKind.AsteriskAsteriskToken ||
    op === ts.SyntaxKind.AsteriskAsteriskEqualsToken
  );
}

function inspectMember(node: Member, file: ts.SourceFile, found: Set<string>) {
  const key = keyOf(node);
  if (key === "localeCompare") found.add(key);
  if (!mathObject(node.expression, file)) return;
  if (
    key === undefined ||
    /^(a?(sin|cos|tan)h?|atan2|hypot|pow|exp(m1)?|log\w*|cbrt|random)$/.test(
      key,
    )
  )
    found.add("Math." + (key ?? "[dynamic]"));
}

export function deterministicViolations(file: ts.SourceFile): string[] {
  const found = new Set<string>();
  function visit(node: ts.Node): void {
    if (extractsMath(node, file)) found.add("Math extraction");
    if (
      ts.isIdentifier(node) &&
      (node.text === "Date" || node.text === "performance")
    )
      found.add(node.text);
    if (isPower(node)) found.add("exponentiation");
    if (isMember(node)) inspectMember(node, file, found);
    ts.forEachChild(node, visit);
  }
  visit(file);
  return [...found].sort();
}

type Layer = "engine" | "net" | "render" | "app" | "shared" | "external";
// `career-stats` is the history service's settlement and the account panel's reading of it (Elo and ratings moved to
// packages/fuse-platform): one authority computes it after a match, no replica folds it, and nothing the simulation
// owns imports it. `game-id` names Fuse Riders on the shared backend.
// `combat-stats` is not here: match statistics carry it through every tick, so it stays engine-owned and guarded.
// `avatars` is the labels and the sprite-sheet cells only; the ids the simulation validates are
// `engine/avatar-id.ts`, and this file takes its order from them.
const shared = new Set([
  "avatars",
  "career-stats",
  "game-id",
  "protocol",
  "firebase-config",
]);
const network = new Set([
  "endpoints",
  "fuse-game",
  "net-stats",
  "room-runtime",
  "telemetry",
]);
function isNetworkSource(file: string): boolean {
  return (
    file.startsWith("games/fuse-riders/src/net/") ||
    (file.startsWith("games/fuse-riders/src/online/") &&
      network.has(path.basename(file, path.extname(file)))) ||
    file.startsWith("packages/")
  );
}
/** Ownership by directory, with the files under `games/fuse-riders/src/online/` that are netcode rather than app listed by name. */
export function layer(file: string): Layer {
  if (/^fuse-(network-(fe|be|protocol)|netcode)(\/|$)/.test(file)) return "net";
  if (file.startsWith("games/fuse-riders/src/engine/")) return "engine";
  // `games/fuse-riders/src/shared/` keeps only what is not simulation. Anything else that turns up there is held to the engine's rules
  // until it is listed above, so a simulation file cannot dodge the guards by being put in the wrong directory.
  if (file.startsWith("games/fuse-riders/src/shared/"))
    return shared.has(path.basename(file, path.extname(file)))
      ? "shared"
      : "engine";
  if (isNetworkSource(file)) return "net";
  if (file.startsWith("games/fuse-riders/src/render/")) return "render";
  if (file.startsWith("games/fuse-riders/src/") || file.startsWith("service/"))
    return "app";
  return "external";
}

function moduleSpecifier(node: ts.Node, file: ts.SourceFile) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return node.moduleSpecifier;
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      node.expression.getText(file) === "require")
  )
    return node.arguments[0];
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return node.argument.literal;
  return undefined;
}

export function imports(file: ts.SourceFile): string[] {
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    const specifier = moduleSpecifier(node, file);
    if (specifier && ts.isStringLiteralLike(specifier))
      found.add(specifier.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found];
}

interface ImportEdge {
  source: string;
  specifier: string;
}

function resolveImport({ source, specifier }: ImportEdge) {
  return specifier.startsWith(".")
    ? path.posix
        .normalize(path.posix.join(path.posix.dirname(source), specifier))
        .replace(/\.js$/, ".ts")
    : specifier;
}

interface Edge {
  source: string;
  target: string;
}
function allowedMathLibrary({ source, target }: Edge) {
  return (
    source.endsWith("/deterministic-math.ts") &&
    /^@stdlib\/math-base-special-(sin|cos|atan2)\/lib\/main.js$/.test(target)
  );
}

// Unlisted layers have no layer-specific restrictions. The service and package
// boundaries still apply to every import.
const dependencies: Partial<Record<Layer, readonly Layer[]>> = {
  engine: ["engine"],
  net: ["engine", "net", "external"],
  render: ["render", "external"],
};

function allowedLayer(edge: Edge): boolean {
  const from = layer(edge.source);
  const allowed = dependencies[from];
  if (!allowed || allowed.includes(layer(edge.target))) return true;
  if (from === "engine") return allowedMathLibrary(edge);
  return (
    from === "render" &&
    /^games\/fuse-riders\/src\/engine\/view(?:-kit)?\.ts$/.test(edge.target)
  );
}

export function forbiddenEdge(edge: ImportEdge): string | undefined {
  const { source } = edge;
  const target = resolveImport(edge);
  if (
    source.startsWith("packages/") &&
    (target.startsWith("games/") || target.startsWith("service/"))
  )
    return `${source} -> ${target}`;
  // The service composes the games; a game never reaches back into it (its registration is its own `platform.ts`).
  if (source.startsWith("games/") && target.startsWith("service/"))
    return `${source} -> ${target}`;
  return allowedLayer({ source, target })
    ? undefined
    : source + " -> " + target;
}

function importsTypes(clause: ts.ImportClause | undefined): boolean {
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const bindings = clause.namedBindings;
  return (
    !clause.name &&
    !!bindings &&
    ts.isNamedImports(bindings) &&
    bindings.elements.every((e) => e.isTypeOnly)
  );
}

function exportsTypes(node: ts.ExportDeclaration): boolean {
  const bindings = node.exportClause;
  return (
    node.isTypeOnly ||
    (!!bindings &&
      ts.isNamedExports(bindings) &&
      bindings.elements.every((e) => e.isTypeOnly))
  );
}

function valueTarget(node: ts.Node) {
  if (ts.isImportDeclaration(node))
    return importsTypes(node.importClause) ? undefined : node.moduleSpecifier;
  if (ts.isExportDeclaration(node))
    return exportsTypes(node) ? undefined : node.moduleSpecifier;
  if (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
  )
    return node.arguments[0];
  return undefined;
}

/**
 * `games/fuse-riders/src/render/` may take VALUES only from `engine/view-kit.ts`; from `engine/view.ts` it takes types. A value import of
 * the view (`toView`) would pull the tuning and the rules in behind the contract, so every import or re-export of
 * `engine/view.ts` from a render file must be type-only, and a dynamic import of it is refused outright.
 */
export function renderValueImportsOfView(file: ts.SourceFile): string[] {
  const source = file.fileName;
  if (!source.startsWith("games/fuse-riders/src/render/")) return [];
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const target = valueTarget(node);
    if (
      target &&
      ts.isStringLiteralLike(target) &&
      target.text.startsWith(".") &&
      resolveImport({ source, specifier: target.text }) ===
        "games/fuse-riders/src/engine/view.ts"
    ) {
      found.push(source + ": " + node.getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

export function layerViolations(): string[] {
  return [
    ...new Set(
      [
        ...sourceFiles("games/fuse-riders/src"),
        ...sourceFiles("games/dice/src"),
        ...sourceFiles("games/fuse-drivers/src"),
        ...sourceFiles("service"),
        ...sourceFiles("packages"),
      ].flatMap((file) =>
        imports(syntax(file)).flatMap(
          (specifier) => forbiddenEdge({ source: file, specifier }) ?? [],
        ),
      ),
    ),
  ].sort();
}
