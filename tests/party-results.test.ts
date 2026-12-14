import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPlaylist,
  type PartyCommand,
  type PartySnapshot,
} from "fuse-network-protocol";
import { page } from "../packages/fuse-ui/tests/dom-fixture.js";
import { createPartyResults } from "../site/party/results.js";

function results(selfId: string, trailingPicks = false, clockSkew?: number) {
  const { document } = page();
  const root = document.createElement("div");
  document.body.append(root);
  const sent: PartyCommand[] = [];
  const picks = defaultPlaylist(2).slice(0, 3);
  const players = [
    {
      name: "Ari",
      id: "a",
      slot: 0,
      ready: true,
      online: true,
      home: picks[1]!,
    },
    {
      name: "Bea",
      id: "b",
      slot: 1,
      ready: true,
      online: true,
      home: picks[0]!,
    },
  ];
  const state: PartySnapshot = {
    revision: 10,
    lobbyGeneration: 2,
    code: "ABCD",
    selfId,
    hostId: "a",
    display: selfId === "tv",
    tvOnline: true,
    phase: "results",
    players,
    config: { picks, shared: true, homePicks: true, trailingPicks },
    results: [
      {
        gameId: picks[0]!.gameId,
        rounds: 8,
        standings: [
          { id: "a", points: 12, place: 1 },
          { id: "b", points: 4, place: 2 },
        ],
      },
    ],
    scores: [
      { id: "a", points: 2, place: 1 },
      { id: "b", points: 0, place: 2 },
    ],
    remaining: picks.slice(1),
    elapsedMs: 0,
    roundScores: [],
    ...(trailingPicks ? { chooserId: "b", chooserUntil: 11000 } : {}),
    ...(clockSkew === undefined ? {} : { serverNow: 1000 }),
  };
  let now = 1000 + (clockSkew ?? 0);
  let tick: (() => void) | undefined;
  const view = createPartyResults(root, (cmd) => sent.push(cmd), {
    now: () => now,
    everySecond(callback) {
      tick = callback;
      return () => {
        tick = undefined;
      };
    },
  });
  view.update(state);
  const button = (selector: string) => {
    const node = root.querySelector<HTMLButtonElement>(selector);
    assert.ok(node, selector);
    return node;
  };
  return {
    state,
    sent,
    root,
    view,
    button,
    ticking: () => !!tick,
    advance(time: number, notify = true) {
      now += time;
      if (notify) tick?.();
    },
  };
}

test("the result separates game points from Cup points, tracks the home badge and advances the fixed order", () => {
  const { root, view, state, button, sent } = results("a");
  assert.match(
    root.querySelector(".fui-results-victory")!.textContent!,
    /Ari wins Fuse Freight/,
  );
  const winner = root.querySelector(".fui-results-standings .is-you")!;
  assert.deepEqual(
    [...winner.querySelectorAll("td")].map((cell) => cell.textContent),
    ["01", "12", "+2", "2"],
  );
  assert.match(
    root.querySelector(".fui-results-feature")!.textContent!,
    /Took Bea’s badge/,
  );
  const full = root.querySelector<HTMLElement>(".fui-results-details")!;
  assert.equal(full.hidden, true);
  button(".fui-results-stats-toggle").click();
  assert.equal(full.hidden, false);
  assert.match(full.textContent!, /Fuse Freight · 8 rounds/);
  assert.equal(button('[data-party-choice="fuse-riders"]').disabled, true);
  view.update({ ...state, revision: 11 });
  assert.equal(root.querySelector(".fui-results-details"), full);
  button("[data-party-next]").click();
  assert.deepEqual(sent.pop(), {
    type: "next",
    gameId: "fuse-surge",
    revision: 11,
  });
  view.destroy();
  assert.equal(root.childElementCount, 0);
});

test("last place can choose until the deadline, then control passes to the host without another snapshot", () => {
  const guest = results("b", true);
  const host = results("a", true);
  assert.equal(host.root.querySelector("[data-party-next]"), null);
  assert.match(
    host.root.querySelector(".fui-results-status")!.textContent!,
    /Bea chooses next · 10s/,
  );
  guest.button('[data-party-choice="fuse-riders"]').click();
  guest.button("[data-party-next]").click();
  assert.deepEqual(guest.sent.pop(), {
    type: "next",
    gameId: "fuse-riders",
    revision: 10,
  });
  guest.advance(10000, false);
  guest.button("[data-party-next]").click();
  assert.equal(guest.sent.length, 0);
  host.advance(10000);
  assert.equal(host.ticking(), false);
  host.button('[data-party-choice="fuse-riders"]').click();
  host.button("[data-party-next]").click();
  assert.deepEqual(host.sent.pop(), {
    type: "next",
    gameId: "fuse-riders",
    revision: 10,
  });
  assert.equal(guest.ticking(), true);
  guest.view.destroy();
  assert.equal(guest.ticking(), false);
  host.view.destroy();
});

test("the TV cannot pick or claim a seat, and an offline player blocks the host from advancing", () => {
  const tv = results("tv", true);
  assert.equal(
    tv.root.querySelector(".is-you, [data-party-next], [data-party-rematch]"),
    null,
  );
  assert.equal(tv.button('[data-party-choice="fuse-riders"]').disabled, true);
  tv.button('[data-action="leave"]').click();
  assert.deepEqual(tv.sent, [{ type: "leave" }]);
  tv.view.destroy();
  const host = results("a");
  host.view.update({ ...host.state, revision: 11, tvOnline: false });
  assert.equal(host.root.querySelector("[data-party-next]"), null);
  assert.match(host.root.textContent!, /reconnect/);
  host.view.destroy();
});

test("clocks minutes apart agree on the picker and follow updated server time without rebuilding results", () => {
  const guest = results("b", true, 300_000);
  const host = results("a", true, -300_000);
  guest.button('[data-party-choice="fuse-riders"]').click();
  assert.equal(host.root.querySelector("[data-party-next]"), null);
  for (const device of [guest, host]) {
    device.advance(3000);
    device.view.update({ ...device.state, revision: 11, serverNow: 9000 });
    assert.match(
      device.root.querySelector(".fui-results-status")!.textContent!,
      /2s$/,
    );
    device.advance(1999);
  }
  assert.equal(
    guest
      .button('[data-party-choice="fuse-riders"]')
      .getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(host.root.querySelector("[data-party-next]"), null);
  guest.advance(1);
  host.advance(1);
  assert.equal(guest.root.querySelector("[data-party-next]"), null);
  host.button("[data-party-next]").click();
  assert.deepEqual(host.sent, [
    { type: "next", gameId: "fuse-surge", revision: 11 },
  ]);
  guest.view.destroy();
  host.view.destroy();
});

test("tied champions share the Cup, a tied home game awards no badge, and rematch returns the host to setup", () => {
  const { state, root, view, sent, button } = results("a");
  const tied = [
    { id: "a", points: 3, place: 1 },
    { id: "b", points: 3, place: 1 },
  ];
  view.update({
    ...state,
    phase: "finished",
    revision: 20,
    remaining: [],
    scores: tied,
    results: [
      ...state.results,
      {
        gameId: "fuse-surge",
        rounds: 10,
        standings: [
          { id: "b", points: 16, place: 1 },
          { id: "a", points: 4, place: 2 },
        ],
      },
      {
        gameId: "fuse-riders",
        rounds: 15,
        standings: [
          { id: "a", points: 15, place: 1 },
          { id: "b", points: 15, place: 1 },
        ],
      },
    ],
    players: state.players.map((p) =>
      p.id === "a" ? { ...p, home: state.remaining[1] } : p,
    ),
  });
  assert.match(
    root.querySelector(".fui-results-victory")!.textContent!,
    /Shared Cup.*Ari \+ Bea/,
  );
  assert.equal(root.querySelectorAll(".party-game-report").length, 3);
  assert.equal(root.querySelectorAll(".fui-results-feature").length, 1);
  button("[data-party-rematch]").click();
  assert.deepEqual(sent.pop(), { type: "lobby", revision: 20 });
  view.destroy();
});

test("losing a player cannot turn the next action into an instant Cup reset", () => {
  const { state, view, button, root, sent } = results("a");
  const prompt = root.querySelector<HTMLDialogElement>(".party-end-dialog")!;
  Object.assign(prompt, {
    showModal() {
      prompt.open = true;
    },
    close() {
      prompt.open = false;
    },
  });
  view.update({ ...state, revision: 20, tvOnline: false });
  button('[data-action="end"]').click();
  assert.equal(prompt.open, true);
  assert.equal(sent.length, 0);
  view.update({ ...state, revision: 21 });
  assert.equal(prompt.open, false);
  view.update({ ...state, revision: 22, tvOnline: false });
  button('[data-action="end"]').click();
  button(".party-end-dialog .fui-button-danger").click();
  assert.deepEqual(sent, [{ type: "lobby", revision: 22 }]);
  view.destroy();
});
