import {
  DUCK,
  HIGH,
  JUMP,
  LOW,
  DEFAULT_RULES,
  footholdX,
  gapAt,
  limitOf,
  planInput,
  slotsOf,
  speedAt,
  stepWorld,
  toView,
  winnersOf,
  type Pace,
  type Rules,
} from "../src/engine/index.js";
import {
  A,
  B,
  fresh,
  playing,
  steps,
  surge,
  ticks,
  until,
} from "./fixtures/world.js";

import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/engine/tuning.js";

test("surges speed up and close up along one curve: a round of any length ends equally hard, an endless one climbs to the ceilings", () => {
  for (const pace of [0, 1, 2] as Pace[]) {
    const two = { ...DEFAULT_RULES, pace, seconds: 120 },
      one = { ...two, seconds: 60 },
      endless = { ...two, seconds: 0 };
    assert.ok(speedAt(14400, two) > speedAt(0, two) * 2.3);
    assert.ok(gapAt(14400, two) < gapAt(0, two));
    // Half-way through any round is the same place on the curve, and so is its end.
    assert.equal(speedAt(3600, one), speedAt(7200, two));
    assert.equal(speedAt(7200, one), speedAt(14400, two));
    assert.equal(gapAt(7200, one), gapAt(14400, two));
    // An endless round runs the two-minute curve in real steps, and on past its end up to the ceilings.
    assert.equal(speedAt(7200, endless), speedAt(7200, two));
    assert.ok(speedAt(20000, endless) > speedAt(14400, two));
    assert.equal(gapAt(1_000_000, endless), T.GAP_MIN[pace]);
    assert.equal(speedAt(1_000_000, endless), T.SPEED_MAX);
    assert.equal(limitOf(endless), T.ENDLESS_STEPS);
  }
  const at = (pace: Pace) => speedAt(0, { ...DEFAULT_RULES, pace });
  assert.ok(at(2) > at(1) && at(1) > at(0));
  const world = fresh({ pace: 1, hits: 9, boss: false, tall: false });
  steps(world, T.READY_STEPS);
  const early = toView(world);
  assert.equal(early.speed, early.speedStart);
  steps(world, 3000, DUCK | JUMP);
  assert.ok(toView(world).speed > early.speed);
});

test("the round's surges come from the match's seed: the same seed replays, another differs", () => {
  const run = (seed: number) => {
    const world = fresh({}, seed);
    const seen: string[] = [];
    let last = 0;
    for (let i = 0; i < 4000; i++) {
      stepWorld(world, []);
      const newest = world.surges.at(-1);
      if (newest && newest.id !== last) {
        last = newest.id;
        seen.push(`${world.step}:${newest.kind}:${newest.flip}`);
      }
    }
    return seen.join(" ");
  };
  assert.equal(run(7), run(7));
  assert.notEqual(run(7), run(8));
  // Never more than three of one height in a row, counting a flip as what it strikes as.
  const world = fresh({ seconds: 300, boss: false, tall: false }, 99, [A, B]);
  const kinds: number[] = [];
  let last = 0;
  ticks(world, 3000, planInput, (w) => {
    const newest = w.surges.at(-1);
    if (newest && newest.id !== last) {
      last = newest.id;
      kinds.push(newest.flip ? 1 - newest.kind : newest.kind);
    }
    return w.phase !== "ready" && w.phase !== "play";
  });
  assert.ok(kinds.length > 100);
  for (let i = 3; i < kinds.length; i++)
    assert.ok(
      !(
        kinds[i] === kinds[i - 1] &&
        kinds[i] === kinds[i - 2] &&
        kinds[i] === kinds[i - 3]
      ),
      `four ${kinds[i]} in a row at ${i}`,
    );
  assert.ok(kinds.includes(LOW) && kinds.includes(HIGH));
});

test("the last rider standing takes the round, and the next one counts in with everyone back", () => {
  const world = playing({ hits: 1, target: 2 });
  surge(world, HIGH, 30);
  until(world, (w) => w.phase === "break", 400, DUCK, 0);
  assert.equal(world.lastReason, "last");
  assert.deepEqual(toView(world).lastWinners, [0]);
  assert.deepEqual(
    world.riders.map((rider) => rider.wins),
    [1, 0],
  );
  assert.equal(winnersOf(world), 0, "one round is not the match");
  const before = world.clock;
  steps(world, T.BREAK_STEPS - 1);
  assert.equal(world.clock, before, "the clock rests in the break");
  assert.equal(world.phase, "break");
  steps(world, 1);
  assert.equal(world.phase, "ready");
  assert.equal(world.round, 2);
  assert.equal(world.clock, 0);
  assert.equal(world.surges.length, 0);
  assert.deepEqual(
    world.riders.map((rider) => [rider.x, rider.y, rider.hits, rider.out]),
    [
      [T.START_X, 0, 0, false],
      [T.START_X, 0, 0, false],
    ],
  );
  assert.deepEqual(
    world.riders.map((rider) => rider.wins),
    [1, 0],
    "wins carry over",
  );
});

test("riders knocked off by the same surge draw the round and each take a win", () => {
  const world = playing({ hits: 1, target: 3 }, [A, B, "rider-c"]);
  surge(world, HIGH, 30);
  until(world, (w) => w.riders[2]!.out, 400, DUCK, DUCK, 0);
  assert.equal(world.phase, "play");
  until(world, (w) => w.surges.length === 0, 2000, DUCK, DUCK);
  surge(world, LOW, 30);
  until(world, (w) => w.phase === "break", 400);
  assert.equal(world.lastReason, "wipe");
  assert.deepEqual(slotsOf(world.lastWinners, 3), [0, 1]);
  assert.deepEqual(
    world.riders.map((rider) => rider.wins),
    [1, 1, 0],
  );
});

test("when the clock runs out everyone still standing draws the round", () => {
  const world = fresh({ seconds: 10, target: 1 }, 5, [A, B, "rider-c"]);
  // Two sound riders and one who never moves.
  ticks(
    world,
    4000,
    (w, slot) => (slot === 2 ? 0 : planInput(w, slot)),
    (w) => w.phase === "break",
  );
  assert.equal(world.lastReason, "time");
  assert.equal(world.clock, limitOf(world.rules));
  assert.equal(toView(world).clock, 0);
  assert.deepEqual(slotsOf(world.lastWinners, 3), [0, 1]);
  assert.equal(world.riders[2]!.out, true);
  steps(world, T.BREAK_STEPS);
  assert.equal(world.phase, "over");
  assert.deepEqual(
    toView(world).winners,
    [0, 1],
    "a drawn match has two winners",
  );
  assert.equal(winnersOf(world), 3);
  const frozen = JSON.stringify(world);
  steps(world, 50, JUMP, JUMP);
  assert.equal(
    JSON.stringify(world),
    frozen,
    "a finished match no longer moves",
  );
});

test("the match goes to whoever first has the target's wins", () => {
  const world = fresh({ hits: 2, target: 2, seconds: 30 }, 11);
  ticks(
    world,
    20000,
    (w, slot) => (slot === 0 ? planInput(w, slot) : 0),
    (w) => w.phase === "over",
  );
  assert.equal(world.phase, "over");
  assert.equal(world.round, 2);
  assert.deepEqual(
    world.riders.map((rider) => rider.wins),
    [2, 0],
  );
  assert.equal(world.winners, 1);
  assert.ok(world.riders[0]!.dodges > 0);
  assert.equal(world.riders[1]!.taken, 4);
});

test("sound play is never struck: every pattern the deck sends can be cleared, at every pace and with any of the switchable rules", () => {
  const off = { double: false, tall: false, boss: false, glide: false };
  const variants: { name: string; rules: Partial<Rules> }[] = [
    { name: "plain", rules: off },
    {
      name: "everything",
      rules: { double: true, tall: true, boss: true, glide: true },
    },
    { name: "the defaults", rules: {} },
    { name: "tall surges", rules: { ...off, double: true, tall: true } },
    { name: "the Warden", rules: { ...off, boss: true } },
    { name: "glide", rules: { ...off, glide: true } },
    { name: "a short round", rules: { seconds: 30 } },
    { name: "a long round", rules: { seconds: 300 } },
  ];
  for (const pace of [0, 1, 2] as Pace[])
    for (const { name, rules } of variants)
      for (let seed = 1; seed <= 3; seed++) {
        const world = fresh(
          { pace, seconds: 120, hits: 9, target: 1, recover: false, ...rules },
          seed * 7919,
        );
        const label = `${name}, pace ${pace}, seed ${seed}`;
        ticks(world, 7000, planInput, (w) => w.phase === "break");
        assert.equal(world.lastReason, "time", label);
        assert.deepEqual(
          world.riders.map((rider) => rider.taken),
          [0, 0],
          label,
        );
        assert.ok(world.riders[0]!.dodges > 15, label);
      }
  // Riders spread over the footholds win them back and walk forward while surges come, so they meet the surges
  // closer together than the arch sent them, and each at its own moment. Short rounds climb fastest, which is where
  // that bites: a tall surge once came too soon after the surge before it for a walking rider to set up two jumps.
  for (const seconds of [10, 30, 120])
    for (const pace of [0, 1, 2] as Pace[])
      for (const glide of [false, true])
        for (const seed of [314187, 837832, 942561]) {
          const hits = 3;
          const world = fresh(
            { pace, seconds, hits, target: 1, recover: true, glide },
            seed,
            ["a", "b", "c", "d", "e"],
          );
          world.riders.forEach((rider, slot) => {
            rider.hits = slot % hits;
            rider.x = footholdX(rider.hits, hits);
          });
          const label = `walking, ${seconds} s, pace ${pace}, glide ${glide}, seed ${seed}`;
          ticks(world, 3000, planInput, (w) => w.phase === "break");
          assert.equal(world.lastReason, "time", label);
          assert.deepEqual(
            world.riders.map((rider) => rider.taken),
            [0, 0, 0, 0, 0],
            label,
          );
          assert.ok(
            world.riders.some((rider, slot) => rider.hits < slot % hits),
            `${label}: somebody won a foothold back and walked`,
          );
        }
  // An endless round climbs past where a timed one ends, to the ceilings: five minutes of it, with everything on.
  for (const pace of [0, 1, 2] as Pace[]) {
    const world = fresh(
      { pace, seconds: 0, hits: 9, target: 1, recover: false, glide: true },
      pace + 404,
    );
    ticks(world, 6000, planInput, (w) => w.phase === "break");
    assert.equal(world.phase, "play", `endless, pace ${pace}`);
    assert.deepEqual(
      world.riders.map((rider) => rider.taken),
      [0, 0],
      `endless, pace ${pace}`,
    );
    assert.ok(
      speedAt(world.clock, world.rules) > speedAt(T.CURVE_STEPS, world.rules),
    );
  }
});
