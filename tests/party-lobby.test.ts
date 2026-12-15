import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPick,
  defaultPlaylist,
  validPartyConfig,
  type PartyCommand,
  type PartySnapshot,
} from "fuse-network-protocol";
import { createMemoryStorage } from "fuse-ui/safe-storage";
import { event, HOSTILE, page } from "../packages/fuse-ui/tests/dom-fixture.js";
import { createPartyLobby } from "../site/party/lobby.js";

const players = ["Ari", HOSTILE, "Ben", "Cas", "Dee"].map((name, slot) => ({
  id: String(slot),
  slot,
  name,
  online: true,
  ready: true,
}));

function room(self: number, count = 2, storage = createMemoryStorage()) {
  const { document, window } = page();
  const root = document.createElement("main");
  document.body.append(root);
  const sent: PartyCommand[] = [];
  const screens: string[] = [];
  const invites: string[] = [];
  const state: PartySnapshot = {
    selfId: String(self),
    display: self < 0,
    hostId: "0",
    revision: 4,
    lobbyGeneration: 2,
    code: "A3BCD",
    players: players.slice(0, count),
    config: {
      picks: defaultPlaylist(count),
      shared: false,
      homePicks: false,
      trailingPicks: false,
    },
    tvOnline: false,
    phase: "lobby",
    results: [],
    scores: [],
    remaining: [],
    roundScores: [],
    elapsedMs: 0,
  };
  const lobby = createPartyLobby(root, (command) => sent.push(command), {
    href: "https://play.test/base/party/?mute&room=OLD&display=1&secret=test",
    storage,
    qr: async (link) => {
      invites.push(link);
      return "data:image/png;base64,AA==";
    },
    openDisplay: (link) => screens.push(link),
  });
  lobby.update(state);
  const dialog = root.querySelector<HTMLDialogElement>(".party-editor")!;
  // linkedom supplies the element and events, but no native modal methods.
  Object.assign(dialog, {
    showModal() {
      dialog.open = true;
      dialog.setAttribute("open", "");
    },
    close() {
      dialog.open = false;
      dialog.removeAttribute("open");
      dialog.dispatchEvent(event(window, "close"));
    },
  });
  const button = (selector: string) => {
    const action = root.querySelector<HTMLButtonElement>(selector);
    assert.ok(action, selector);
    return action;
  };
  const action = (text: string) => {
    const result = [...root.querySelectorAll("button")].find(
      (b) => b.textContent === text,
    );
    assert.ok(result, text);
    return result;
  };
  const select = (label: string, value: string) => {
    const field = [...dialog.querySelectorAll("label")].find(
      (l) => l.firstChild?.textContent === label,
    );
    assert.ok(field, label);
    const option = field.querySelector<HTMLOptionElement>(
      `option[value="${value}"]`,
    );
    assert.ok(option, value);
    option.selected = true;
    field.querySelector("select")!.dispatchEvent(event(window, "change"));
  };
  const primary = button(".fui-room-head .fui-room-primary-action button");
  return {
    root,
    state,
    sent,
    screens,
    invites,
    storage,
    dialog,
    lobby,
    window,
    document,
    button,
    action,
    select,
    primary,
  };
}

test("a lone host invites with one clean link, enables TV and starts against the current revision", () => {
  const {
    root,
    state,
    sent,
    invites,
    screens,
    lobby,
    primary,
    window,
    button,
  } = room(0, 1);
  assert.equal(root.querySelectorAll(".fui-room-code").length, 1);
  assert.equal(root.querySelector(".fui-room-code")?.textContent, state.code);
  assert.deepEqual(invites, ["https://play.test/base/party/?room=A3BCD&mute="]);
  assert.match(
    root.querySelector(".fui-slot-occupant")!.textContent!,
    /Ari \(you\)/,
  );
  assert.equal(primary.disabled, true);
  const box = root.querySelector<HTMLInputElement>(".fui-room-extra input")!;
  box.checked = true;
  box.dispatchEvent(event(window, "change"));
  const config = { ...state.config, shared: true };
  assert.deepEqual(sent.pop(), { type: "config", config, revision: 4 });
  const joined = {
    ...state,
    config,
    players: players.slice(0, 2),
    revision: 7,
  };
  lobby.update(joined);
  assert.equal(primary.disabled, true);
  button(".fui-room-tv-screen").click();
  assert.deepEqual(screens, [
    "https://play.test/base/party/?room=A3BCD&display=1&mute=",
  ]);
  lobby.update({ ...joined, revision: 8, tvOnline: true });
  assert.equal(primary.disabled, false);
  primary.click();
  assert.deepEqual(sent.pop(), { type: "start", revision: 8 });
  button(".fui-room-main-menu").click();
  assert.deepEqual(sent.pop(), { type: "leave" });
  lobby.destroy();
  assert.equal(root.childElementCount, 0);
});

test("a guest sees their own seat and controls, claims a distinct home pick, then readies up", () => {
  const { root, state, primary, lobby, sent, button, action, select, dialog } =
    room(1);
  assert.equal(root.querySelectorAll(".fui-roster-row img").length, 0);
  assert.ok(
    root
      .querySelector(".fui-room-seats")
      ?.textContent?.includes(HOSTILE + " (you)"),
  );
  assert.equal(root.querySelector(".party-add"), null);
  assert.equal(
    root.querySelector<HTMLElement>(".fui-room-extra")?.hidden,
    true,
  );
  const host = { ...players[0]!, home: state.config.picks[0]! };
  const guest = { ...players[1]!, ready: false };
  const choosing = {
    ...state,
    players: [host, guest],
    config: { ...state.config, homePicks: true },
    revision: 5,
  };
  lobby.update(choosing);
  assert.equal(primary.disabled, true);
  button('[data-game="fuse-freight"]').click();
  assert.match(dialog.textContent!, /Ari is defending/);
  assert.equal(dialog.querySelector("select"), null);
  button(".party-editor .fui-back").click();
  button('[data-game="fuse-surge"]').click();
  // A saved Cup can restore the very same playlist but start a new draft.
  const restored = { ...choosing, revision: 6, lobbyGeneration: 3 };
  lobby.update(restored);
  assert.equal(dialog.open, false);
  button('[data-game="fuse-surge"]').click();
  select("Rules", "chill");
  action("Claim").click();
  const pick = { ...state.config.picks[1]!, preset: "chill" };
  assert.deepEqual(sent.pop(), { type: "home", pick, lobbyGeneration: 3 });
  lobby.update({
    ...restored,
    players: [host, { ...guest, home: pick }],
    revision: 7,
  });
  assert.equal(primary.disabled, false);
  assert.match(button('[data-game="fuse-surge"]').textContent!, /Your pick/);
  primary.click();
  assert.deepEqual(sent.pop(), {
    type: "ready",
    ready: true,
    lobbyGeneration: 3,
  });
  lobby.destroy();
});

test("the shared TV shows the players and their games without taking a seat or offering host actions", () => {
  const { root, button, primary, lobby, dialog, sent } = room(-1, 5);
  assert.equal(primary.hidden, true);
  assert.equal(root.querySelectorAll(".fui-slot-occupied").length, 5);
  assert.doesNotMatch(root.textContent!, /\(you\)/);
  assert.equal(root.querySelector(".party-add"), null);
  button('[data-game="ball-bros"]').click();
  assert.match(dialog.textContent!, /A \/ D to orbit/);
  assert.equal(dialog.querySelector("select"), null);
  assert.deepEqual(sent, []);
  lobby.destroy();
});

test("host edits only the selected game, switches to minutes, and can undo a confirmed edit", () => {
  const { state, lobby, sent, document, window, button, select, action } =
    room(0);
  const card = button('[data-game="fuse-freight"]');
  assert.match(card.textContent!, /8 rounds/);
  assert.ok(
    card.querySelector("img")?.src.endsWith("/base/gallery/fuse-freight.jpg"),
  );
  card.click();
  select("Play by", "time");
  select("Minutes", "7");
  select("Rules", "short");
  action("Apply").click();
  const picks = [...state.config.picks];
  picks[0] = { ...picks[0]!, minutes: 7, preset: "short" };
  const config = { ...state.config, picks };
  assert.deepEqual(sent.pop(), { type: "config", config, revision: 4 });
  lobby.update({ ...state, config, revision: 5 });
  assert.match(button('[data-game="fuse-freight"]').textContent!, /7 min/);
  document.dispatchEvent(event(window, "keydown", { key: "z", metaKey: true }));
  assert.deepEqual(sent.pop(), {
    type: "config",
    config: state.config,
    revision: 5,
  });
  lobby.update({ ...state, revision: 6 });
  assert.equal(action("Undo").disabled, true);
  lobby.destroy();
});

test("the picker excludes incompatible team sizes, never duplicates a game and explains AI in Killer Fuse", () => {
  const { lobby, state, button, dialog, sent } = room(0, 3);
  button(".party-add").click();
  assert.equal(dialog.querySelector('[data-game="fuseball"]'), null);
  assert.equal(dialog.querySelector('[data-game="fuse-volley"]'), null);
  assert.equal(dialog.querySelector('[data-game="ball-bros"]'), null);
  const killer = button('.party-editor [data-game="killer-fuse"]');
  assert.match(killer.textContent!, /AI fills teams/);
  killer.click();
  const config = {
    ...state.config,
    picks: [...state.config.picks, defaultPick("killer-fuse", 3)],
  };
  assert.deepEqual(sent.pop(), { type: "config", config, revision: 4 });
  lobby.destroy();
});

test("incompatible doubles picks remain visible until the host fixes the lineup", () => {
  const { lobby, state, primary, root, action, sent } = room(0);
  const config = {
    ...state.config,
    picks: [
      defaultPick("fuse-volley", 2),
      defaultPick("fuseball", 2),
      state.config.picks[2]!,
    ],
  };
  lobby.update({ ...state, config, players: players.slice(0, 3), revision: 5 });
  assert.equal(primary.disabled, true);
  assert.equal(root.querySelectorAll(".party-mismatch").length, 2);
  assert.equal(sent.length, 0);
  action("Fit to group").click();
  const cmd = sent.pop();
  assert.ok(cmd?.type === "config" && validPartyConfig(cmd.config, 3));
  assert.ok(cmd.config.picks.some((p) => p.gameId === "fuse-riders"));
  lobby.destroy();
});

test("saved Cups contain only the name and settings, and are rechecked against the next group", () => {
  const { lobby, state, dialog, storage, action, window } = room(0);
  const config = {
    ...state.config,
    picks: [defaultPick("fuseball", 2), state.config.picks[0]!],
  };
  lobby.update({ ...state, config, revision: 5 });
  action("Saved Cups").click();
  const field = dialog.querySelector("input")!;
  field.value = "A doubles night";
  field.dispatchEvent(event(window, "input"));
  action("Save").click();
  action("Delete").click();
  assert.equal(dialog.querySelector(".party-saves button"), null);
  action("Undo saved changes").click();
  assert.deepEqual(JSON.parse(storage.getItem("fuse.party.cups.v1")!), [
    { name: field.value, config },
  ]);
  lobby.destroy();
  const next = room(0, 3, storage);
  next.action("Saved Cups").click();
  assert.equal(next.button(".party-saves button").disabled, true);
  next.lobby.destroy();
});

test("home picks and the order policy are independent settings and a competing claim only affects its game", () => {
  const { state, lobby, sent, button, action, select, dialog, primary } =
    room(0);
  button(".fui-room-configure").click();
  select("Game picks", "home");
  action("Apply").click();
  const config = { ...state.config, homePicks: true };
  assert.deepEqual(sent.pop(), { type: "config", revision: 4, config });
  lobby.update({ ...state, revision: 5, config });
  assert.equal(primary.disabled, true);
  button('[data-game="fuse-surge"]').click();
  select("rounds", "6");
  lobby.update({
    ...state,
    revision: 6,
    config,
    players: [players[0]!, { ...players[1]!, home: config.picks[0]! }],
  });
  assert.equal(dialog.open, true);
  assert.equal(
    dialog.querySelector<HTMLSelectElement>(
      ".party-length-fields label:nth-child(2) select",
    )!.value,
    "6",
  );
  lobby.update({
    ...state,
    revision: 7,
    config,
    players: [players[0]!, { ...players[1]!, home: config.picks[1]! }],
  });
  assert.ok(dialog.textContent?.includes("is defending"));
  assert.equal(dialog.querySelector(".fui-dialog-actions button"), null);
  assert.equal(sent.length, 0);
  lobby.destroy();
});

test("loading identical saved settings clears any home overrides for those titles", () => {
  const { lobby, state, storage, button, action, sent, primary } = room(0);
  const config = { ...state.config, homePicks: true };
  storage.setItem(
    "fuse.party.cups.v1",
    JSON.stringify([{ name: "Standard", config }]),
  );
  const current = {
    ...state,
    config,
    players: state.players.map((p, index) => ({
      ...p,
      home: { ...config.picks[index]!, rounds: 2 },
    })),
    revision: 8,
  };
  lobby.update(current);
  assert.match(button('[data-game="fuse-freight"]').textContent!, /2 rounds/);
  action("Saved Cups").click();
  button(".party-saves button").click();
  assert.deepEqual(sent, [
    { type: "config", config, revision: 8, clearHomes: true },
  ]);
  lobby.update({ ...state, config, revision: 9 });
  assert.match(button('[data-game="fuse-freight"]').textContent!, /8 rounds/);
  assert.equal(primary.disabled, true);
  lobby.destroy();
});

test("four players can only select complete doubles rotations and counted matches", () => {
  const { lobby, state, button, dialog, action, sent, select } = room(0, 4);
  const config = {
    ...state.config,
    picks: [defaultPick("fuseball", 4), state.config.picks[0]!],
  };
  lobby.update({ ...state, config, revision: 9 });
  button('[data-game="fuseball"]').click();
  assert.doesNotMatch(dialog.textContent!, /Play by/);
  const options = dialog.querySelectorAll<HTMLOptionElement>(
    ".party-length-fields label:not([hidden]) option",
  );
  assert.deepEqual(
    [...options].map((o) => o.value),
    ["3", "6", "9", "12", "15", "18", "21", "24", "27", "30"],
  );
  select("matches", "6");
  action("Apply").click();
  const cmd = sent.pop();
  assert.ok(cmd?.type === "config");
  assert.equal(cmd.config.picks[0]?.rounds, 6);
  assert.equal(cmd.config.picks[0]?.minutes, 0);
  lobby.destroy();
});

test("fitting doubles keeps a playable title, preset and order when the partner rotation changes", () => {
  const { state, lobby, sent, action } = room(0, 4);
  const duel = {
    ...defaultPick("fuseball", 2),
    rounds: 2,
    preset: "alternate",
  };
  const config = { ...state.config, picks: [duel, state.config.picks[0]!] };
  lobby.update({ ...state, config, revision: 11 });
  action("Fit to group").click();
  assert.deepEqual(sent.pop(), {
    type: "config",
    revision: 11,
    config: { ...config, picks: [{ ...duel, rounds: 3 }, config.picks[1]] },
  });
  lobby.destroy();
});
