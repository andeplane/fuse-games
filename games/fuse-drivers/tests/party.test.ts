import assert from "node:assert/strict";
import test from "node:test";
import { createPartyGame, type PartyGameMessage } from "fuse-ui/party-game";
import { partyResult, partySettings } from "../src/app/party.js";
import { fuseDriversView, parseSettings } from "../src/game/index.js";
import { started } from "./fixtures/fuseDrivers.js";
import { FuseDriversMesh } from "./fixtures/mesh.js";

test("Cup races rotate tracks with equal garages, one race per room", () => {
  const first = partySettings("standard", false, 1);
  assert.deepEqual(first, {
    track: "offroad-4",
    display: false,
    races: 1,
    mode: "classic",
  });
  const next = partySettings("battle", true, 2);
  assert.deepEqual(parseSettings(next), next);
  const mesh = new FuseDriversMesh("a", next);
  const devices = ["a", "b", "tv"].map((id) => {
    const sent: PartyGameMessage[] = [];
    const party = createPartyGame(
      {
        attempt: "cup",
        code: "ROOM",
        token: "test",
        host: id === "a",
        display: id === "tv",
        displayPeerId: "tv",
        shared: true,
        pick: {
          gameId: "fuse-drivers",
          rounds: 3,
          minutes: 0,
          preset: "battle",
        },
        seats: [
          { id: "p1", peerId: "b", name: "Bo", slot: 0 },
          { id: "p2", peerId: "a", name: "Ada", slot: 1 },
        ],
        round: 2,
      },
      (message) => sent.push(message),
    )!;
    return { runtime: mesh.join(id), party, sent };
  });
  mesh.run(3500, () => {
    for (const { runtime, party } of devices)
      party.tick(runtime, partyResult(runtime.confirmedFrame()));
  });
  for (const { runtime, sent } of devices) {
    assert.deepEqual(sent, [{ type: "fuse-party-running", attempt: "cup" }]);
    const room = runtime.roomState()!;
    assert.deepEqual(room.grid, ["b", "a"]);
    assert.equal(room.settings.display, true);
    assert.equal(room.race?.trackName, "offroad-7");
    assert.ok(room.race?.battle);
    assert.equal(room.seriesLength, 1);
    assert.deepEqual(room.garage.a, room.garage.b);
  }
});

test("only the first confirmed finish scores, using frozen places and active race time", () => {
  const view = fuseDriversView(started(partySettings("standard", false, 1)));
  assert.equal(partyResult(undefined), undefined);
  assert.equal(partyResult(view), undefined);
  const race = view.race!;
  const over = {
    ...view,
    phase: "over" as const,
    race: {
      ...race,
      phase: "finished" as const,
      raceEndTick: race.countdownEndTick + 699,
    },
    finishers: [
      { id: "b", name: "Bo", truck: 1, place: 1, bot: false },
      { id: "a", name: "Ada", truck: 0, place: 2, bot: false },
    ],
  };
  assert.deepEqual(partyResult(over), {
    elapsedMs: 30_000,
    places: [
      { id: "b", place: 1 },
      { id: "a", place: 2 },
    ],
  });
  assert.equal(partyResult({ ...over, seriesRace: 2 }), undefined);
});

test("a stalled race draws even if one peer's next confirmed frame is a late finish", () => {
  const view = fuseDriversView(started(partySettings("standard", false, 1)));
  const race = view.race!;
  const deadline = race.countdownEndTick + 6999;
  const at = (tick: number) => ({
    ...view,
    race: { ...race, phase: "racing" as const, tick },
  });
  assert.equal(partyResult(at(deadline - 1)), undefined);
  const draw = {
    elapsedMs: 300_000,
    places: [
      { id: "a", place: 1 },
      { id: "b", place: 1 },
    ],
  };
  assert.deepEqual(partyResult(at(deadline)), draw);
  const finished = (tick: number) => ({
    ...view,
    phase: "over" as const,
    race: { ...race, phase: "finished" as const, tick, raceEndTick: tick },
    finishers: [
      { id: "a", name: "Ada", truck: 0, place: 1, bot: false },
      { id: "b", name: "Bo", truck: 1, place: 2, bot: false },
    ],
  });
  assert.equal(partyResult(finished(deadline))?.places[1]?.place, 2);
  assert.deepEqual(partyResult(finished(deadline + 1)), draw);
});
