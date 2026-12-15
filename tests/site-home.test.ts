import assert from "node:assert/strict";
import test from "node:test";
import type { PortalGame } from "fuse-ui";
import { event, page } from "../packages/fuse-ui/tests/dom-fixture.js";
import { createHome } from "../site/home.js";
import { homeRedirect } from "../site/routes.js";

test("root redirects preserve old invites, deep links, mute, and fragments under a base", () => {
  for (const base of ["/", "/arcade/", "./"]) {
    for (const search of [
      "?room=AB12XY&mute",
      "?display=1",
      "?solo=1&open=paint",
    ]) {
      assert.equal(
        homeRedirect(base, search, "#top", true),
        `${base}fuseriders/${search}#top`,
      );
    }
    for (const search of [
      "?open=paint,fuseball&mute",
      "?fold=now",
      "?y2k=now",
    ]) {
      assert.equal(
        homeRedirect(base, search, "#top", true),
        `${base}desktop/${search}#top`,
      );
    }
    assert.equal(homeRedirect(base, "?mute", "#games", true), undefined);
  }
});

const games: PortalGame[] = [
  {
    id: "fuse-freight",
    path: "fusefreight/",
    name: "Fuse Freight",
    mark: "FF",
    accent: "#ffe46b",
    tagline: "Collect, steal, deliver.",
    screenshot: "gallery/fuse-freight.jpg",
    order: 1,
  },
  {
    id: "ball-bros",
    path: "ballbros/",
    name: "Ball Bros",
    mark: "BB",
    accent: "#77d8ff",
    tagline: "Protect your core.",
    order: 2,
  },
];

test("Play opens peer party and game actions and Back unwinds the full picker", () => {
  const { document, window } = page();
  const visited: string[] = [];
  const launched: string[] = [];
  const home = createHome({
    document,
    games,
    base: "/arcade/",
    muted: true,
    navigate: (url) => visited.push(url),
    gameLaunched: (id) => launched.push(id),
    openGames: () => home.showGames(true),
    closeGames: () => home.showGames(false),
  });
  document.body.append(home.front, home.catalogue);
  const menu = home.front.querySelector<HTMLElement>("nav")!;
  const play = menu.querySelector<HTMLButtonElement>("button")!;
  assert.equal(play.textContent, "Play");
  play.click();
  const choices = home.front.querySelector<HTMLElement>(".fui-play-menu")!;
  const actions = [...choices.querySelectorAll("button")];
  assert.equal(choices.hidden, false);
  assert.deepEqual(
    actions.map((element) => element.textContent),
    ["Host Party", "Join Party", "Single Game"],
  );
  for (const action of actions) action.click();
  assert.deepEqual(visited, [
    "/arcade/party/?host=1&mute",
    "/arcade/party/?join=1&mute",
  ]);
  assert.equal(home.front.hidden, true);
  assert.equal(home.catalogue.hidden, false);
  assert.deepEqual(
    [...home.catalogue.querySelectorAll("a")].map((link) => link.href),
    ["/arcade/fusefreight/?mute", "/arcade/ballbros/?mute"],
  );
  home.catalogue.querySelector("a")!.click();
  assert.deepEqual(launched, ["fuse-freight"]);
  document.dispatchEvent(event(window, "keydown", { key: "Escape" }));
  assert.equal(home.catalogue.hidden, true);
  assert.equal(home.front.hidden, false);
  assert.equal(choices.hidden, false);
  document.dispatchEvent(event(window, "keydown", { key: "Escape" }));
  assert.equal(choices.hidden, true);
  const desktop = [...menu.querySelectorAll("button")].find(
    (item) => item.textContent === "FuseOS",
  );
  assert.ok(desktop);
  desktop.click();
  assert.equal(visited.at(-1), "/arcade/desktop/?mute");
});

test("unmuted static previews keep the gallery, games and Cup under the site base", () => {
  const { document } = page();
  const visited: string[] = [];
  const home = createHome({
    document,
    games,
    base: "./",
    muted: false,
    navigate: (url) => visited.push(url),
    gameLaunched() {},
    openGames: () => home.showGames(true),
    closeGames: () => home.showGames(false),
  });
  document.body.append(home.front, home.catalogue);
  const click = (label: string) => {
    const button = [...home.front.querySelectorAll("button")].find(
      (element) => element.textContent === label,
    );
    assert.ok(button);
    button.click();
  };
  click("All Games");
  assert.equal(home.catalogue.hidden, false);
  assert.equal(
    home.catalogue.querySelector("img")!.getAttribute("src"),
    "./gallery/fuse-freight.jpg",
  );
  assert.equal(
    home.catalogue.querySelector("a")!.getAttribute("href"),
    "./fusefreight/",
  );
  home.catalogue.querySelector("button")!.click();
  click("Play");
  click("Join Party");
  assert.deepEqual(visited, ["./party/?join=1"]);
});
