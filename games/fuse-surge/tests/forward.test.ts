import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, BOT, LEAVE } from "fuse-netcode";
import {
  DUCK,
  JUMP,
  LOW,
  STEPS_PER_TICK,
  cloneWorld,
  stepWorld,
  toView,
  type World,
} from "../src/engine/index.js";
import {
  MAX_AHEAD,
  blendViews,
  createLeadClock,
  forward,
  forwardInputs,
  memoBot,
  stepsAhead,
} from "../src/app/forward.js";
import { PLAY, type BotInput } from "../src/online/game.js";
import { fresh, playing, steps, surge } from "./fixtures/world.js";
import { fold, seated, started } from "./fixtures/room.js";

const hold = (...bits: number[]) => ({
  held: (_world: World, slot: number) => bits[slot] ?? 0,
});

test("the forward run plays the newest world on a copy, exactly as the fold would", () => {
  const world = fresh();
  steps(world, 30);
  const before = JSON.stringify(world);
  const drawn = forward(world, STEPS_PER_TICK, hold(JUMP, DUCK));
  assert.equal(JSON.stringify(world), before, "the room's world is untouched");
  const expected = cloneWorld(world);
  for (let i = 0; i < STEPS_PER_TICK; i++) stepWorld(expected, [JUMP, DUCK]);
  assert.deepEqual(drawn, toView(expected));
  assert.deepEqual(forward(world, 0, hold()), toView(world));
  assert.deepEqual(
    forward(world, 99, hold()),
    forward(world, MAX_AHEAD, hold()),
    "never further than two log ticks",
  );
});

test("a fraction of a step is drawn between the two steps either side, but never across a new round", () => {
  const world = playing();
  surge(world, LOW, 200);
  const a = toView(world);
  const next = cloneWorld(world);
  stepWorld(next, [JUMP, 0]);
  const b = toView(next);
  const half = forward(world, 0.5, hold(JUMP, 0));
  assert.equal(half.riders[0]!.y, (a.riders[0]!.y + b.riders[0]!.y) / 2);
  assert.equal(half.surges[0]!.x, (a.surges[0]!.x + b.surges[0]!.x) / 2);
  assert.equal(blendViews(a, b, 0), a);
  assert.equal(blendViews(a, b, 1), b);
  // A surge that is gone from the later view stays where the earlier one had it.
  assert.equal(
    blendViews(a, { ...b, surges: [] }, 0.5).surges[0]!.x,
    a.surges[0]!.x,
  );
  // A rider missing from the later view keeps its place too.
  assert.equal(
    blendViews(a, { ...b, riders: [] }, 0.5).riders[0]!.y,
    a.riders[0]!.y,
  );
  assert.equal(blendViews(a, { ...b, round: a.round + 1 }, 0.5), a);
  // A finished match is drawn as it stands.
  const over = cloneWorld(world);
  over.phase = "over";
  assert.deepEqual(forward(over, 3.5, hold(JUMP, JUMP)), toView(over));
});

test("steps ahead come from the runtime's clock, clamped to a log tick", () => {
  assert.equal(stepsAhead({ tick: 60, lead: 0.5 }, 60), 3);
  assert.equal(stepsAhead({ tick: 60, lead: 5 }, 60), STEPS_PER_TICK);
  assert.equal(stepsAhead({ tick: 54, lead: 0 }, 60), 0);
});

test("while the fold is late the wall clock carries the picture on, then hands back without a jump", () => {
  const lead = createLeadClock();
  assert.equal(lead(3, 60, 1000), 3);
  assert.equal(lead(STEPS_PER_TICK, 60, 1025), STEPS_PER_TICK);
  const late = lead(STEPS_PER_TICK, 60, 1025 + 1000 / 60);
  assert.ok(late > STEPS_PER_TICK && late <= MAX_AHEAD, String(late));
  assert.equal(
    lead(STEPS_PER_TICK, 60, 9999),
    MAX_AHEAD,
    "never past two ticks",
  );
  assert.equal(lead(1, 66, 10010), 1, "the next tick takes over");
});

test("the forward run plays a bot as the fold would, a human as last logged, and leads this device when asked", () => {
  const room = started();
  fold(room, { a: [[PLAY, "m1", DUCK]] });
  const bot: BotInput = () => JUMP;
  const world = room.world!;
  const logged = forwardInputs(room, "a", JUMP, false, bot);
  assert.equal(logged.held(world, 0), DUCK, "what a logged");
  assert.equal(logged.held(world, 1), 0, "b holds nothing");
  assert.equal(logged.held(world, 9), 0, "nobody rides that slot");
  const leading = forwardInputs(room, "a", JUMP, true, bot);
  assert.equal(leading.held(world, 0), JUMP, "what a holds right now");
  assert.equal(leading.held(world, 1), 0);
  // A room with a bot seat asks the bot.
  const withBot = seated();
  fold(withBot, { a: [[LEAVE, "b"]] });
  fold(withBot, { a: [[BOT, "add", "bot:1", "Volt", 1, "robot"]] });
  fold(withBot, { a: [[ACTION, "start", "m1"]] });
  assert.equal(withBot.stage, "running");
  assert.equal(
    forwardInputs(withBot, "a", 0, false, bot).held(withBot.world!, 1),
    JUMP,
  );
});

test("the drawn bot plans once per folded step and rider", () => {
  let calls = 0;
  const bot = memoBot(() => {
    calls++;
    return JUMP;
  });
  const world = fresh();
  assert.equal(bot(world, 0, 1), JUMP);
  bot(world, 0, 1);
  bot(world, 1, 1);
  assert.equal(calls, 2);
  stepWorld(world, []);
  bot(world, 0, 1);
  assert.equal(calls, 3);
});
