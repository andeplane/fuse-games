import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";
import { gamePackages, sourceFiles, syntax } from "./fixtures/source-guards.js";

// The shared radio belongs to the document. A hard navigation destroys it,
// even if the new URL only changes the puzzle number. Allow room entry,
// leaving and recovery outside play actions.
function playNavigations(file: string, text: string) {
  const violations: string[] = [];
  if (!text.includes("location")) return violations;
  const tree = syntax(file, text);
  function visit(node: ts.Node) {
    const target =
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      /\blocation(?:\.href)?$/.test(node.left.getText())
        ? node.right
        : ts.isCallExpression(node) &&
            /\blocation\.(assign|replace|reload)$/.test(
              node.expression.getText(),
            )
          ? (node.arguments[0] ?? node)
          : undefined;
    if (target) {
      const destination = target.getText();
      const playUrl = /\b(solo|puzzle|level|round|rematch|replay|stage|map)\b/i;
      const playAction =
        /^(onAction|onSolo|rematch|replay|playAgain|next\w*|startRound|startLevel)$/i;
      const action = ts.findAncestor(
        node,
        (parent) =>
          (ts.isFunctionDeclaration(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isPropertyAssignment(parent) ||
            ts.isVariableDeclaration(parent)) &&
          !!parent.name &&
          playAction.test(parent.name.getText()),
      );
      if (action || playUrl.test(destination))
        violations.push(file + ": " + node.getText());
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return violations;
}

test("play navigation guard catches hard transitions and allows in-place changes", () => {
  const source = `
    const results = { onAction() { location.href = pageUrl({ solo: "1", puzzle: "2" }); } };
    function nextMap() { window.location.reload(); }
    location.assign("?level=2");
    history.replaceState(null, "", "?level=2");
    location.href = pageUrl({ room: code });
  `;
  assert.equal(playNavigations("example.ts", source).length, 3);
});

test("games keep the radio document alive across solo, next and replay actions", () => {
  const violations: string[] = [];
  for (const game of gamePackages().keys()) {
    const src = join(import.meta.dirname, "..", "games", game, "src");
    for (const file of sourceFiles(src))
      violations.push(...playNavigations(file, readFileSync(file, "utf8")));
  }
  assert.deepEqual(
    violations,
    [],
    "Use enterSolo or change rounds in place to preserve music",
  );
});
