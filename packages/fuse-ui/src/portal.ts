import { isEmbeddedPage } from "./embedded.js";

/** What a game writes in its `games/<id>/portal.json` to appear on the app portal. */
export interface PortalEntry {
  /** Display name, e.g. "Fuse Riders". */
  name: string;
  /** One short line shown under the name. */
  tagline: string;
  /** One to three characters drawn in the game's tile, e.g. "FR". */
  mark: string;
  /** Tile colour as `#rrggbb`. */
  accent: string;
  /** Lower sorts first; games without one sort after those with one, by name. */
  order: number;
  /** First playable release as a calendar date (YYYY-MM-DD). */
  releaseDate?: string;
  /** Site-relative gameplay capture, shown behind the game's desktop window while it loads. */
  screenshot?: string;
  /** Distinct game captures in Fusteam's carousel, in display order. */
  screenshots?: readonly string[];
}

/** A portal entry as the build hands it to the page: the game id and its path under the site base. */
export interface PortalGame extends PortalEntry {
  id: string;
  /** Dashless game name under the site base, e.g. `fuseriders/`. */
  path: string;
  /**
   * Site-relative 64x64 desktop icon (`fuseos/game-icons/<id>.png`, with a 32x32 `<id>-16.png` beside it), set by
   * the build when the file exists; FuseOS draws the lettermark tile for a game without one.
   */
  icon?: string;
}

declare const __FUSE_PORTAL_GAMES__: readonly PortalGame[] | undefined;

/** Every game on the portal, filled in by vite.config.ts from `games/<id>/portal.json`; empty outside a Vite build. */
export const PORTAL_GAMES: readonly PortalGame[] =
  typeof __FUSE_PORTAL_GAMES__ === "undefined" ? [] : __FUSE_PORTAL_GAMES__;

const DEFAULT_ORDER = 100;
let portals = 0;
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

function validDate(releaseDate: unknown): releaseDate is string {
  if (
    typeof releaseDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)
  )
    return false;
  const date = new Date(releaseDate);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== releaseDate
  )
    return false;
  return true;
}
function galleryImage(path: unknown): path is string {
  return (
    typeof path === "string" &&
    /^gallery\/[a-z0-9-]+\.(jpg|webp|png)$/.test(path)
  );
}
function gallery(paths: unknown): paths is string[] {
  return (
    Array.isArray(paths) &&
    paths.length >= 1 &&
    paths.length <= 5 &&
    new Set(paths).size === paths.length &&
    paths.every(galleryImage)
  );
}
function releaseDetails(
  releaseDate: unknown,
  screenshot: unknown,
  screenshots: unknown,
) {
  if (releaseDate !== undefined && !validDate(releaseDate)) return null;
  if (screenshot !== undefined && !galleryImage(screenshot)) return null;
  if (screenshots !== undefined && !gallery(screenshots)) return null;
  return {
    ...(releaseDate !== undefined ? { releaseDate } : {}),
    ...(typeof screenshot === "string" ? { screenshot } : {}),
    ...(Array.isArray(screenshots) ? { screenshots: screenshots } : {}),
  };
}

/** Validates a parsed `portal.json`; null when a field is missing or malformed. */
export function parsePortalEntry(raw: unknown): PortalEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const {
    name,
    tagline,
    mark,
    accent,
    order,
    releaseDate,
    screenshot,
    screenshots,
  } = raw as Record<string, unknown>;
  if (!text(name, 40) || !text(tagline, 80) || !text(mark, 3)) return null;
  if (typeof accent !== "string" || !/^#[0-9a-f]{6}$/i.test(accent))
    return null;
  if (order !== undefined && !Number.isFinite(order)) return null;
  const details = releaseDetails(releaseDate, screenshot, screenshots);
  if (!details) return null;
  return {
    name,
    tagline,
    mark,
    accent,
    order: typeof order === "number" ? order : DEFAULT_ORDER,
    ...details,
  };
}

export interface AppPortalOptions {
  document: Document;
  /** The id of the game showing the portal; its tile is marked as the current page. */
  current: string;
  /** The site base, `import.meta.env.BASE_URL` (e.g. "/" or "/fuse-games/"). */
  base: string;
  /** The page's `location.search`; a `mute` flag carries over to the other games. */
  search?: string;
  games?: readonly PortalGame[];
  /**
   * The page runs inside another page. FuseOS embeds open games in the desktop.
   * Party embeds leave the Cup running and open standalone links in a new tab.
   */
  embedded?: boolean;
}

/** The query that asks the desktop to open a game in a window. */
export function desktopOpenQuery(gameId: string, muted: boolean): string {
  return `?${OPEN_PARAM}=${encodeURIComponent(gameId)}${muted ? "&mute" : ""}`;
}

/** Legacy root links and the desktop read the same parameter. */
export const OPEN_PARAM = "open";

export interface AppPortal {
  element: HTMLElement;
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

function portalContent(options: AppPortalOptions, close: () => void) {
  const { document, current } = options;
  // Every game page lives one level below the site root, including static --base ./ builds.
  const base =
    options.base === "./" || options.base === "" ? "../" : options.base;
  const games = options.games ?? PORTAL_GAMES;
  const query = new URLSearchParams(
    options.search ?? document.defaultView?.location?.search ?? "",
  );
  const muted = query.has("mute");
  const embedded = options.embedded ?? isEmbeddedPage(document.defaultView);
  const party = embedded && query.get("party") === "1";
  const suffix = muted ? "?mute" : "";
  const target = (link: HTMLAnchorElement) => {
    if (party) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else if (embedded) link.target = "_top";
  };
  const element = document.createElement("div");
  element.className = "fui-portal";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "fui-portal-toggle";
  toggle.setAttribute("aria-label", "Fuse games");
  toggle.setAttribute("aria-haspopup", "true");
  toggle.setAttribute("aria-expanded", "false");
  toggle.title = "Fuse games";
  for (let dot = 0; dot < 9; dot++) {
    const span = document.createElement("span");
    span.className = "fui-portal-dot";
    toggle.append(span);
  }
  const panel = document.createElement("nav");
  panel.className = "fui-portal-panel";
  // A page can hold more than one portal (Hook Havok's entrance and room header), so each panel id is its own.
  panel.id = `fui-portal-${++portals}`;
  panel.setAttribute("aria-label", "Fuse games");
  panel.setAttribute("hidden", "");
  toggle.setAttribute("aria-controls", panel.id);
  const heading = document.createElement("a");
  heading.className = "fui-portal-heading";
  heading.textContent = party ? "FUSE PARTY ↗" : "ALL GAMES ↗";
  heading.href = party
    ? `${base}party/${suffix}`
    : embedded
      ? `${base}desktop/${suffix}`
      : `${base}${suffix}#games`;
  target(heading);
  heading.addEventListener("click", () => close());
  const links = {
    document,
    panel,
    current,
    base,
    party,
    embedded,
    muted,
    suffix,
    target,
    close,
  };
  const grid = portalGrid(games, links);
  panel.append(heading, grid);
  element.append(toggle, panel);
  if (games.length === 0) element.setAttribute("hidden", "");
  return { element, toggle, panel, games, document };
}
interface PortalLinks {
  document: Document;
  panel: HTMLElement;
  current: string;
  base: string;
  party: boolean;
  embedded: boolean;
  muted: boolean;
  suffix: string;
  target(link: HTMLAnchorElement): void;
  close(): void;
}
function portalGrid(games: readonly PortalGame[], links: PortalLinks) {
  const { document } = links;
  const grid = document.createElement("ul");
  grid.className = "fui-portal-grid";
  for (const game of games) {
    const item = portalItem(links, game, grid);
    grid.append(item);
  }
  return grid;
}
function portalItem(
  links: PortalLinks,
  game: PortalGame,
  grid: HTMLUListElement,
) {
  const {
    document,
    panel,
    embedded,
    party,
    muted,
    base,
    suffix,
    target,
    current,
    close,
  } = links;
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.className = "fui-portal-game";
  link.href =
    embedded && !party
      ? `${base}desktop/${desktopOpenQuery(game.id, muted)}`
      : `${base}${game.path}${suffix}`;
  target(link);
  link.style.setProperty("--fui-portal-accent", game.accent);
  if (game.id === current) link.setAttribute("aria-current", "page");
  const mark = document.createElement("span");
  mark.className = "fui-portal-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = game.mark;
  const name = document.createElement("span");
  name.id = `${panel.id}-name-${grid.children.length}`;
  name.className = "fui-portal-name";
  name.textContent = game.name;
  const description = document.createElement("span");
  description.className = "fui-portal-description";
  const tagline = document.createElement("span");
  tagline.id = `${panel.id}-tagline-${grid.children.length}`;
  tagline.className = "fui-portal-tagline";
  tagline.textContent = game.tagline;
  link.setAttribute("aria-labelledby", name.id);
  link.setAttribute("aria-describedby", tagline.id);
  description.append(name, tagline);
  link.append(mark, description);
  link.addEventListener("click", () => close());
  item.append(link);
  return item;
}

/**
 * A Google-style app launcher: a 3×3 dot button that opens a grid of every Fuse game. Games put `element` first in
 * their header, top left; it renders nothing when the build lists no games.
 */
export function createAppPortal(options: AppPortalOptions): AppPortal {
  const { document, element, toggle, panel, games } = portalContent(
    options,
    close,
  );

  let isOpen = false;
  const onPointer = (event: Event) => {
    if (!element.isConnected || !element.contains(event.target as Node))
      close();
  };
  const onKey = (event: Event) => {
    if (!isOpen || (event as KeyboardEvent).key !== "Escape") return;
    // This Escape closed the grid: it is not a page's Back or a match's pause as well.
    event.preventDefault();
    close();
    toggle.focus();
  };
  // In an app's top bar a key pressed with the focus on the button never reaches the document (the bar keeps its
  // keys from the game under it), so the portal hears its own keys too.
  element.addEventListener("keydown", onKey);
  function open() {
    if (isOpen || games.length === 0) return;
    isOpen = true;
    panel.removeAttribute("hidden");
    toggle.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    panel.setAttribute("hidden", "");
    toggle.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onPointer);
    document.removeEventListener("keydown", onKey);
  }
  toggle.addEventListener("click", () => (isOpen ? close() : open()));
  return {
    element,
    open,
    close,
    get isOpen() {
      return isOpen;
    },
  };
}
