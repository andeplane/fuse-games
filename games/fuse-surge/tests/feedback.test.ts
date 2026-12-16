import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/engine/tuning.js";
import { createGameAudio } from "fuse-ui/game-audio";
import { createAudioRig } from "fuse-ui/game-audio-fake";
import {
  DUCK,
  HIGH,
  JUMP,
  LOW,
  toView,
  type World,
} from "../src/engine/index.js";
import type { WorldView } from "../src/engine/view.js";
import { createSfx } from "../src/app/audio.js";
import { LAST_SECONDS, cuesBetween, type Cue } from "../src/render/cues.js";
import {
  LANE,
  hexA,
  laneColor,
  laneDeep,
  laneLight,
  laneName,
} from "../src/render/palette.js";
import { DECAY_MS, TELEPORT, createSmoother } from "../src/render/smooth.js";
import { fresh, playing, steps, surge, until } from "./fixtures/world.js";
import { run } from "./fixtures/room.js";

/** Two views a few steps apart, played with `bits`. */
function pair(
  world: World,
  count: number,
  ...bits: number[]
): [WorldView, WorldView] {
  const before = toView(world);
  steps(world, count, ...bits);
  return [before, toView(world)];
}
const kinds = (cues: readonly Cue[]) => cues.map((cue) => cue.kind);

test("cues come from the view moving forward, once each", () => {
  const world = fresh({ seconds: 10 });
  assert.deepEqual(cuesBetween(undefined, toView(world)), []);
  // The countdown calls each second, then GO.
  let [a, b] = pair(world, 1);
  assert.deepEqual(cuesBetween(a, b), []);
  steps(world, T.STEPS_PER_SECOND - 2);
  [a, b] = pair(world, 1);
  assert.deepEqual(cuesBetween(a, b), [{ kind: "count", seconds: 2 }]);
  assert.deepEqual(cuesBetween(b, a), [], "a view from the past says nothing");
  steps(world, T.READY_STEPS - T.STEPS_PER_SECOND - 1);
  [a, b] = pair(world, 1);
  assert.deepEqual(cuesBetween(a, b), [{ kind: "go", round: 1 }]);
  // Jump, land and duck are the rider's own.
  world.nextSpawn = 1_000_000;
  [a, b] = pair(world, 1, JUMP, DUCK);
  assert.deepEqual(cuesBetween(a, b), [
    { kind: "jump", slot: 0 },
    { kind: "duck", slot: 1 },
  ]);
  until(
    world,
    (w) => w.riders[0]!.vy < 0 && w.riders[0]!.y < 3000,
    200,
    JUMP,
    DUCK,
  );
  [a, b] = pair(world, 3, 0, DUCK);
  assert.deepEqual(cuesBetween(a, b), [{ kind: "land", slot: 0 }]);
  // A surge: struck for one, dodged for the other.
  surge(world, HIGH, 30);
  const before = toView(world);
  until(
    world,
    (w) => w.surges.length === 0 || w.surges[0]!.done === 3,
    400,
    0,
    DUCK,
  );
  const after = toView(world);
  const struck = cuesBetween(before, after);
  assert.deepEqual(kinds(struck).sort(), ["dodge", "hit"]);
  const hit = struck.find((cue) => cue.kind === "hit");
  assert.ok(hit?.kind === "hit" && hit.slot === 0 && !hit.out);
  const dodge = struck.find((cue) => cue.kind === "dodge");
  assert.ok(dodge?.kind === "dodge" && dodge.slot === 1 && dodge.streak === 1);
  assert.deepEqual(cuesBetween(after, after), []);
  // A flip at the gate.
  surge(world, LOW, 0, { x: T.GATE_X + 100, flip: true });
  [a, b] = pair(world, 2, 0, 0);
  assert.deepEqual(kinds(cuesBetween(a, b)), ["flip"]);
  // A foothold won back.
  until(world, (w) => w.surges.length === 0, 2000, JUMP, JUMP);
  until(
    world,
    (w) =>
      w.riders[0]!.reel === 0 &&
      w.riders[0]!.grace === 0 &&
      w.riders[0]!.y === 0,
    400,
  );
  world.riders[0]!.streak = T.STREAK_FOR_STEP - 1;
  surge(world, HIGH, 0, { x: world.riders[0]!.x + T.REACH + 10 });
  const behind = toView(world);
  until(world, (w) => w.riders[0]!.hits === 0, 400, DUCK, DUCK);
  assert.ok(kinds(cuesBetween(behind, toView(world))).includes("recover"));
  // The clock's last seconds tick; then time is called.
  world.surges.length = 0;
  world.clock = 10 * T.STEPS_PER_SECOND - LAST_SECONDS * T.STEPS_PER_SECOND - 1;
  [a, b] = pair(world, 1);
  assert.deepEqual(cuesBetween(a, b), [
    { kind: "tick", seconds: LAST_SECONDS },
  ]);
  world.clock = 10 * T.STEPS_PER_SECOND - 1;
  [a, b] = pair(world, 1);
  assert.deepEqual(cuesBetween(a, b), [
    { kind: "round", reason: "time", winners: [0, 1] },
  ]);
  // The next round's countdown opens with its first call, and says nothing about riders being put back.
  steps(world, T.BREAK_STEPS - 1);
  [a, b] = pair(world, 1);
  assert.deepEqual(cuesBetween(a, b), [{ kind: "count", seconds: 3 }]);
  // The match ends.
  const done = fresh({ target: 1, hits: 1 });
  steps(done, T.READY_STEPS);
  until(done, (w) => w.phase === "break");
  steps(done, T.BREAK_STEPS - 1);
  [a, b] = pair(done, 1);
  assert.deepEqual(cuesBetween(a, b), [{ kind: "over", winners: [0, 1] }]);
  // The last hit of a round is a hit that knocks out, and ends the round.
  const last = playing({ hits: 1 });
  surge(last, HIGH, 30);
  const upright = toView(last);
  until(last, (w) => w.phase === "break", 400, DUCK, 0);
  const fell = cuesBetween(upright, toView(last));
  assert.ok(
    fell.some((cue) => cue.kind === "hit" && cue.out && cue.slot === 1),
  );
  assert.ok(fell.some((cue) => cue.kind === "round" && cue.reason === "last"));
});

test("a rollback correction eases in, the local rider never does, and a new round is shown as it is", () => {
  const world = playing();
  const smoother = createSmoother();
  const base = toView(world);
  assert.deepEqual(smoother.apply(base, 1, 0, 0), base);
  const moved: WorldView = {
    ...base,
    riders: base.riders.map((rider) => ({ ...rider, y: rider.y + 40 })),
  };
  // The same revision: nothing to hide.
  assert.deepEqual(smoother.apply(moved, 1, 16, 0), moved);
  // A new revision moves both riders 40 px back down: the other is held where it was and eases over.
  const corrected = smoother.apply(base, 2, 32, 0);
  assert.equal(
    corrected.riders[0]!.y,
    base.riders[0]!.y,
    "the local rider snaps",
  );
  assert.equal(corrected.riders[1]!.y, base.riders[1]!.y + 40);
  const later = smoother.apply(base, 2, 32 + DECAY_MS, 0);
  const left = later.riders[1]!.y - base.riders[1]!.y;
  assert.ok(left > 10 && left < 20, String(left));
  const settled = smoother.apply(base, 2, 32 + DECAY_MS * 20, 0);
  assert.deepEqual(settled, base);
  // A correction that would draw a standing rider under the deck is clamped to it.
  const high: WorldView = {
    ...base,
    riders: base.riders.map((rider) => ({ ...rider, y: 30 })),
  };
  smoother.apply(base, 3, 2000, 0);
  smoother.apply(high, 3, 2016, 0);
  const sunk = smoother.apply(base, 4, 2032, 0);
  assert.equal(sunk.riders[1]!.y, 30);
  const under = smoother.apply(
    { ...base, riders: base.riders.map((rider) => ({ ...rider, y: 0 })) },
    5,
    2033,
    0,
  );
  assert.ok(under.riders[1]!.y >= 0);
  // Too far to be a correction: shown as it is.
  const far: WorldView = {
    ...base,
    riders: base.riders.map((rider) => ({
      ...rider,
      x: rider.x - TELEPORT - 10,
    })),
  };
  smoother.apply(base, 6, 9000, 0);
  assert.deepEqual(smoother.apply(far, 7, 9016, 0), far);
  // A new round drops whatever was easing.
  smoother.apply(base, 8, 12000, 0);
  smoother.apply(moved, 8, 12016, 0);
  smoother.apply(base, 9, 12032, 0);
  const next = { ...base, round: base.round + 1 };
  assert.deepEqual(smoother.apply(next, 9, 12033, 0), next);
});

test("sounds: silent when muted, a voice for each cue once the page may play", async () => {
  const quiet = createAudioRig();
  const muted = createGameAudio(quiet.deps, { forceMute: true });
  const cues: Cue[] = [
    { kind: "jump", slot: 0 },
    { kind: "land", slot: 0 },
    { kind: "duck", slot: 0 },
    { kind: "hit", slot: 0, x: 1, y: 2, out: false },
    { kind: "hit", slot: 1, x: 1, y: 2, out: true },
    { kind: "dodge", slot: 0, streak: 3 },
    { kind: "recover", slot: 0 },
    { kind: "flip", id: 4 },
    { kind: "count", seconds: 3 },
    { kind: "go", round: 1 },
    { kind: "tick", seconds: 4 },
    { kind: "round", reason: "last", winners: [0] },
    { kind: "round", reason: "time", winners: [0, 1] },
    { kind: "over", winners: [0] },
  ];
  for (const cue of cues) createSfx(muted).play(cue, 0);
  assert.equal(quiet.log.opens, 0, "a muted page never opens audio");
  const rig = createAudioRig("suspended");
  const audio = createGameAudio(rig.deps);
  const sfx = createSfx(audio);
  sfx.play(cues[0]!, 0);
  assert.equal(rig.log.oscillators, 0, "nothing before the first input");
  audio.unlock();
  await Promise.resolve();
  for (const cue of cues) sfx.play(cue, 0);
  rig.timers.forEach((run) => run());
  const all = rig.log.oscillators;
  assert.ok(all > 10 && rig.log.noises >= 2);
  // Another rider's jump, duck, landing and dodge are not this device's to sound; a watcher hears everyone's moves.
  for (const cue of cues.slice(0, 3)) sfx.play(cue, 1);
  sfx.play({ kind: "dodge", slot: 0, streak: 3 }, 1);
  sfx.play({ kind: "dodge", slot: 0, streak: 0 }, 0);
  sfx.play({ kind: "count", seconds: 0 }, 0);
  assert.equal(rig.log.oscillators, all);
  for (const cue of cues.slice(0, 3)) sfx.play(cue, -1);
  assert.equal(rig.log.oscillators, all + 3);
});

test("colours: a lane each, and an opacity for any of them", () => {
  assert.equal(laneColor(0), LANE[0]);
  assert.equal(laneColor(5), LANE[0], "they come round again");
  assert.ok(laneLight(1) && laneDeep(2));
  assert.equal(laneName(1), "PINK");
  assert.equal(hexA("#ff0080", 0.5), "rgba(255,0,128,0.5)");
  assert.equal(hexA("#000000", 7), "rgba(0,0,0,1)");
  assert.equal(hexA("#000000", -1), "rgba(0,0,0,0)");
});
