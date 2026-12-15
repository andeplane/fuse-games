import assert from "node:assert/strict";
import test from "node:test";
import {
  createPartyGame,
  type PartyAssignment,
  type PartyGameMessage,
} from "fuse-ui/party-game";
import { partySongResult, partySongSettings } from "../src/app/party.js";
import {
  BATTLE_MODE,
  LEAD_IN_MS,
  NO_ITEM,
  SCORE_MODE,
  TICK_MS,
  UP,
  USE,
  itemNotes,
} from "../src/engine/index.js";
import { LIBRARY } from "../src/songs.js";
import { Mesh } from "./fixtures/mesh.js";
import { library } from "./fixtures/room.js";

const assignment: PartyAssignment = {
  attempt: "song",
  code: "ROOM",
  token: "test",
  host: true,
  display: false,
  shared: false,
  pick: { gameId: "fusemania", preset: "standard", rounds: 3, minutes: 0 },
  seats: [
    { id: "p1", peerId: "guest", name: "Bo", slot: 0 },
    { id: "p2", peerId: "host", name: "Ada", slot: 1 },
  ],
  round: 1,
};

test("Party advances through easy bundled charts with a single song per room", () => {
  const songs = new Set<string>();
  for (const round of [1, 2, 3]) {
    const settings = partySongSettings(LIBRARY, { ...assignment, round });
    const song = LIBRARY.song(settings.song)!;
    assert.equal(song.charts[settings.chart]?.name, "Easy");
    assert.match(song.audio, /^music\//);
    assert.equal(settings.mode, SCORE_MODE);
    assert.equal(settings.display, false);
    assert.equal(settings.songs, 1);
    assert.equal(settings.random, false);
    songs.add(song.id);
  }
  assert.equal(songs.size, 3);
  const battle = partySongSettings(LIBRARY, {
    ...assignment,
    shared: true,
    pick: { ...assignment.pick, preset: "battle" },
  });
  assert.equal(battle.mode, BATTLE_MODE);
  assert.equal(battle.display, true);
  assert.equal(battle.song, partySongSettings(LIBRARY, assignment).song);
});

test("Party seats and readies the roster, waits for TV audio, then reports one confirmed song", () => {
  const shared = { ...assignment, shared: true, displayPeerId: "screen" };
  const mesh = new Mesh("host", partySongSettings(library, shared));
  const join = (id: string) => {
    const sent: PartyGameMessage[] = [];
    const display = id === "screen";
    const driver = createPartyGame(
      { ...shared, host: id === "host", display },
      (message) => sent.push(message),
    )!;
    return { runtime: mesh.join(id), display, driver, sent };
  };
  const host = join("host"),
    guest = join("guest"),
    screen = join("screen");
  const devices = [host, guest, screen];
  let tvReady = false;
  const tick = () => {
    for (const { runtime, display, driver } of devices) {
      if (display && !tvReady) continue;
      runtime.acceptPartySong(display);
      driver.tick(runtime, partySongResult(runtime));
    }
  };
  // A transport link alone is insufficient. The TV must be in the song's audio wait.
  mesh.run(3000, tick);
  assert.deepEqual(host.runtime.roomState()?.lobbyReady.ids, ["guest"]);
  assert.equal(host.runtime.roomState()?.stage, "lobby");
  tvReady = true;
  mesh.run(4000, tick);
  assert.deepEqual(
    host.runtime.roomState()?.roster.map((p) => p.name),
    ["Bo", "Ada"],
  );
  assert.equal(host.runtime.held(), true);
  mesh.run(500, () => {
    host.runtime.ready();
    guest.runtime.ready();
    tick();
  });
  assert.equal(host.runtime.held(), true);
  screen.runtime.ready();
  let played = false;
  let awaitingConfirmation = false;
  const duration = library.song("grid")!.endMs;
  mesh.run(LEAD_IN_MS + duration + 6000, () => {
    const now = host.runtime.songMs();
    if (!played && now !== undefined && now >= 2000)
      played = host.runtime.key(0, true, 2000);
    tick();
    if (
      host.runtime.roomState()?.stage === "over" &&
      !partySongResult(host.runtime)
    ) {
      awaitingConfirmation = true;
      assert.equal(host.sent.length, 1);
    }
  });
  assert.equal(played, true);
  assert.equal(awaitingConfirmation, true);
  for (const { display, sent } of devices) {
    assert.deepEqual(sent[0], { type: "fuse-party-running", attempt: "song" });
    assert.equal(sent.length, display ? 1 : 2);
    if (display) continue;
    assert.deepEqual(sent[1], {
      type: "fuse-party-result",
      receipt: {
        attempt: "song",
        elapsedMs: Math.ceil(duration / TICK_MS) * TICK_MS,
        places: [
          { id: "p1", place: 2 },
          { id: "p2", place: 1 },
        ],
      },
    });
  }
});

test("a Cup Battle logs a power-up only after the song starts and both devices see it spent", () => {
  const settings = partySongSettings(library, {
    ...assignment,
    pick: { ...assignment.pick, preset: "battle" },
  });
  const mesh = new Mesh("host", settings);
  const host = mesh.join("host"),
    guest = mesh.join("guest");
  mesh.run(300);
  host.command({ type: "join", name: "Host" });
  guest.command({ type: "join", name: "Guest" });
  mesh.run(3_000, () => guest.acceptPartySong(false));
  assert.ok(host.command({ type: "action", action: "start" }));
  mesh.run(300);
  assert.ok(guest.held());
  assert.deepEqual(guest.scoreInputs(), []);
  assert.equal(guest.useItem(0), false);
  mesh.run(600, () => {
    host.ready();
    guest.ready();
  });
  const steps = library.steps(settings.song, settings.chart)!;
  const note = steps.notes[[...itemNotes(steps)][0]!]!;
  mesh.run(note.ms - guest.songMs()!);
  assert.ok(guest.key(note.column, true, note.ms));
  mesh.run(200);
  const player = (device: typeof guest) =>
    device.roomState()!.world!.players.find((p) => p.id === guest.self)!;
  assert.notEqual(player(guest).item, NO_ITEM);
  assert.equal(player(host).item, player(guest).item);
  const now = guest.songMs()!;
  assert.equal(guest.useItem(Number.NaN), false);
  assert.ok(guest.useItem(now));
  guest.letGo(now);
  mesh.run(300);
  assert.equal(
    guest.scoreInputs()?.filter(({ code }) => code === USE).length,
    1,
  );
  for (const device of [host, guest]) {
    assert.equal(player(device).item, NO_ITEM);
    assert.equal(player(device).down[note.column], UP);
  }
});
