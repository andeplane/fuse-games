import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import test from "node:test";
import {
  createAppPortal,
  desktopOpenQuery,
  isEmbeddedPage,
  OPEN_PARAM,
  parsePortalEntry,
  PORTAL_GAMES,
  type EmbeddingView,
  type PortalGame,
} from "fuse-ui";
import { HOSTILE, event, page } from "./dom-fixture.js";

const GAMES: PortalGame[] = [
  {
    id: "fuse-riders",
    path: "",
    name: "Fuse Riders",
    tagline: "Neon arena",
    mark: "FR",
    accent: "#16e7ff",
    order: 1,
  },
  {
    id: "hook-havok",
    path: "hook-havok/",
    name: HOSTILE,
    tagline: "Hooks",
    mark: "HH",
    accent: "#ff2e9d",
    order: 100,
  },
];

const links = (element: HTMLElement) => [
  ...element.querySelectorAll<HTMLAnchorElement>(".fui-portal-game"),
];

test("portal: one tile per game, linked under the base, the current game marked", () => {
  const { document } = page();
  const portal = createAppPortal({
    document,
    current: "hook-havok",
    base: "/fuse-riders/",
    games: GAMES,
  });
  const tiles = links(portal.element);
  assert.deepEqual(
    tiles.map((tile) => tile.getAttribute("href")),
    ["/fuse-riders/", "/fuse-riders/hook-havok/"],
  );
  assert.equal(tiles[0]!.getAttribute("aria-current"), null);
  assert.equal(tiles[1]!.getAttribute("aria-current"), "page");
  // A name renders as text, never markup.
  assert.equal(
    tiles[1]!.querySelector(".fui-portal-name")!.textContent,
    HOSTILE,
  );
  assert.equal(tiles[1]!.querySelector("img"), null);
  assert.equal(
    tiles[0]!.querySelector(".fui-portal-tagline")!.textContent,
    "Neon arena",
  );
  assert.equal(
    tiles[0]!.getAttribute("aria-labelledby"),
    tiles[0]!.querySelector(".fui-portal-name")!.id,
  );
  assert.equal(
    tiles[0]!.getAttribute("aria-describedby"),
    tiles[0]!.querySelector(".fui-portal-tagline")!.id,
  );
});

test("portal: a muted page keeps the other games muted", () => {
  const { document } = page();
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "/",
    search: "?room=ABC&mute",
    games: GAMES,
  });
  assert.deepEqual(
    links(portal.element).map((tile) => tile.getAttribute("href")),
    ["/?mute", "/hook-havok/?mute"],
  );
  assert.equal(
    portal.element.querySelector(".fui-portal-heading")!.getAttribute("href"),
    "/?mute#games",
  );
});

test("portal: inside a desktop window every link targets the top page and a game asks the desktop to open it", () => {
  const { document } = page();
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "/fuse-riders/",
    search: "?room=ABC&mute",
    games: GAMES,
    embedded: true,
  });
  const heading = portal.element.querySelector<HTMLAnchorElement>(
    ".fui-portal-heading",
  )!;
  assert.equal(heading.getAttribute("href"), "/fuse-riders/desktop/?mute");
  assert.equal(heading.getAttribute("target"), "_top");
  const tiles = links(portal.element);
  assert.deepEqual(
    tiles.map((tile) => tile.getAttribute("href")),
    [
      "/fuse-riders/desktop/?open=fuse-riders&mute",
      "/fuse-riders/desktop/?open=hook-havok&mute",
    ],
  );
  assert.deepEqual(
    tiles.map((tile) => tile.getAttribute("target")),
    ["_top", "_top"],
  );
  // The room code stays in this frame's address; the desktop link never carries it.
  assert.equal(JSON.stringify(portal.element.outerHTML).includes("ABC"), false);
});

test("portal: a static build's game pages reach the desktop one level up, unmuted", () => {
  const { document } = page();
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "./",
    games: GAMES,
    embedded: true,
  });
  assert.deepEqual(
    links(portal.element).map((tile) => tile.getAttribute("href")),
    ["../desktop/?open=fuse-riders", "../desktop/?open=hook-havok"],
  );
  assert.equal(desktopOpenQuery("a b", false), "?open=a%20b");
  assert.equal(OPEN_PARAM, "open");
});

test("party portal leaves the Cup running and never forwards a child invite", () => {
  const { document } = page();
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "./",
    games: GAMES,
    embedded: true,
    search: "?party=1&room=CHILD1&display=1&mute",
  });
  const anchors = [...portal.element.querySelectorAll<HTMLAnchorElement>("a")];
  assert.deepEqual(
    anchors.map((a) => a.getAttribute("href")),
    ["../party/?mute", "../?mute", "../hook-havok/?mute"],
  );
  for (const link of anchors) {
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener noreferrer");
  }
  assert.doesNotMatch(portal.element.outerHTML, /CHILD1/);
});

test("portal: a page that is its own tab (a bare document, a top window) is not embedded", () => {
  const { document } = page();
  // linkedom's window is both `self` and `top`, so it is not embedded, and the links stay plain.
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "/",
    games: GAMES,
  });
  assert.equal(links(portal.element)[1]!.getAttribute("target"), null);
  assert.equal(links(portal.element)[1]!.getAttribute("href"), "/hook-havok/");
  const top = {};
  assert.equal(isEmbeddedPage({ self: top, top }), false);
  assert.equal(isEmbeddedPage({ self: {}, top }), true);
  assert.equal(isEmbeddedPage({ self: top, top: undefined }), false);
  assert.equal(isEmbeddedPage({ self: top, top: null }), false);
  assert.equal(isEmbeddedPage(null), false);
  assert.equal(isEmbeddedPage(undefined), false);
  const throwing: EmbeddingView = {
    self: top,
    get top(): unknown {
      throw new Error("sandboxed");
    },
  };
  assert.equal(isEmbeddedPage(throwing), false);
});

test("portal: the button opens the grid; Escape, an outside press or a pick closes it", () => {
  const { document, window } = page();
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "/",
    games: GAMES,
  });
  document.body.append(portal.element);
  const toggle = portal.element.querySelector("button")!;
  const panel = portal.element.querySelector(".fui-portal-panel")!;
  assert.equal(panel.hasAttribute("hidden"), true);

  toggle.dispatchEvent(event(window, "click"));
  assert.equal(portal.isOpen, true);
  assert.equal(panel.hasAttribute("hidden"), false);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  // A press inside the panel keeps it open.
  panel.dispatchEvent(event(window, "pointerdown"));
  assert.equal(portal.isOpen, true);

  document.dispatchEvent(event(window, "keydown", { key: "Escape" }));
  assert.equal(portal.isOpen, false);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");

  // In a top bar the key stops at the bar: the portal hears Escape on its own button, and marks it used.
  toggle.dispatchEvent(event(window, "click"));
  portal.element.addEventListener("keydown", (key) => key.stopPropagation());
  const pressed = event(window, "keydown", { key: "Escape" });
  toggle.dispatchEvent(pressed);
  assert.equal(portal.isOpen, false);
  assert.equal(pressed.defaultPrevented, true);

  toggle.dispatchEvent(event(window, "click"));
  document.body.dispatchEvent(event(window, "pointerdown"));
  assert.equal(portal.isOpen, false);

  toggle.dispatchEvent(event(window, "click"));
  links(portal.element)[0]!.dispatchEvent(event(window, "click"));
  assert.equal(portal.isOpen, false);

  // Closed, it no longer listens: a stray Escape changes nothing.
  document.dispatchEvent(event(window, "keydown", { key: "Escape" }));
  assert.equal(panel.hasAttribute("hidden"), true);
});

test("portal: with no games it renders hidden and never opens", () => {
  const { document } = page();
  const portal = createAppPortal({
    document,
    current: "fuse-riders",
    base: "/",
    games: [],
  });
  assert.equal(portal.element.hasAttribute("hidden"), true);
  portal.open();
  assert.equal(portal.isOpen, false);
  // Outside a Vite build the list the build fills in is empty.
  assert.deepEqual(PORTAL_GAMES, []);
});

test("portal entry: required fields, a #rrggbb accent and a default order", () => {
  const good = {
    name: "Fuse Freight",
    tagline: "Collect, steal, deliver.",
    mark: "FF",
    accent: "#ffe46b",
  };
  assert.deepEqual(parsePortalEntry(good), { ...good, order: 100 });
  assert.equal(parsePortalEntry({ ...good, order: 2 })?.order, 2);
  assert.equal(
    parsePortalEntry({ ...good, releaseDate: "2024-02-29" })?.releaseDate,
    "2024-02-29",
  );
  for (const bad of [
    null,
    "Fuse Freight",
    { ...good, name: "" },
    { ...good, tagline: undefined },
    { ...good, mark: "FFFF" },
    { ...good, accent: "red" },
    { ...good, accent: "#fff" },
    { ...good, order: "1" },
    { ...good, releaseDate: "2026-02-29" },
    { ...good, releaseDate: "2026-13-01" },
    { ...good, releaseDate: "2026-1-01" },
    { ...good, releaseDate: "2026-09-14T00:00:00Z" },
  ])
    assert.equal(parsePortalEntry(bad), null, JSON.stringify(bad));
});

test("portal entry: every game's portal.json is valid, and the dice demo has none", () => {
  const root = new URL("../../../games/", import.meta.url);
  const listed = readdirSync(root).filter((id) =>
    existsSync(new URL(`${id}/portal.json`, root)),
  );
  for (const id of listed)
    assert.notEqual(
      parsePortalEntry(
        JSON.parse(readFileSync(new URL(`${id}/portal.json`, root), "utf8")),
      ),
      null,
      `games/${id}/portal.json`,
    );
  assert.ok(listed.includes("fuse-riders"));
  assert.ok(!listed.includes("dice"));
});
