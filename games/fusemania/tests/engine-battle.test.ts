import test from "node:test";
import assert from "node:assert/strict";
import {
  ATTACK_LEAD_MS,
  BATTLE_MODE,
  DOUBLE,
  DRUNK,
  ITEM_MS,
  MARVELOUS,
  MINED,
  MINES,
  MISS,
  NO_ITEM,
  PERFECT,
  POINTS,
  SHIELD,
  STAR,
  USE,
  itemNotes,
  stepWorld,
  turnedMine,
} from "../src/engine/index.js";
import { beatMs } from "./fixtures/songs.js";
import { library, EASY, world, run, tapAt } from "./fixtures/engine.js";

test("a battle hands out items on its item notes, and a bot plays and throws them", () => {
  const steps = library.steps("grid", EASY)!;
  const items = [...itemNotes(steps)];
  assert.ok(items.length >= 4);
  assert.equal(steps.notes[items[0]!]!.ms, beatMs(4) + 4000);
  const state = world([EASY, EASY], BATTLE_MODE, [false, true]);
  const note = steps.notes[items[0]!]!;
  run(state, note.ms + 300, tapAt({ column: note.column, ms: note.ms }));
  assert.notEqual(state.players[0]!.item, NO_ITEM);
  assert.equal(state.players[0]!.itemAt, note.ms);
  // The bot hit most of what came by, picked its item up and threw it a moment later.
  const bot = state.players[1]!;
  assert.ok(bot.counts[MARVELOUS]! + bot.counts[PERFECT]! >= 5);
  run(state, note.ms + 2500);
  assert.equal(state.players[1]!.item, NO_ITEM);
  assert.equal(state.players[1]!.used, 1);
  // Score mode has no items at all.
  const plain = world([EASY]);
  run(plain, note.ms + 300, tapAt({ column: note.column, ms: note.ms }));
  assert.equal(plain.players[0]!.item, NO_ITEM);
});

test("an attack lands on the others after its warning; a shield swallows it", () => {
  const state = world([EASY, EASY, EASY], BATTLE_MODE);
  run(state, 1000);
  state.players[0]!.item = DRUNK;
  state.players[2]!.item = SHIELD;
  stepWorld(library, state, [{ slot: 2, code: USE, ms: state.ms }]);
  assert.equal(state.players[2]!.shield, state.ms + ITEM_MS[SHIELD]!);
  stepWorld(library, state, [{ slot: 0, code: USE, ms: state.ms }]);
  const thrown = state.ms;
  assert.equal(state.players[0]!.item, NO_ITEM);
  assert.deepEqual(state.players[0]!.effects, []);
  assert.deepEqual(state.players[1]!.effects, [
    [
      DRUNK,
      thrown + ATTACK_LEAD_MS,
      thrown + ATTACK_LEAD_MS + ITEM_MS[DRUNK]!,
      0,
      600,
    ],
  ]);
  assert.deepEqual(state.players[2]!.effects, []);
  assert.equal(state.players[2]!.shield, 0);
  assert.equal(state.players[2]!.blocked, thrown);
  // The button with an empty hand does nothing.
  stepWorld(library, state, [{ slot: 0, code: USE, ms: state.ms }]);
  assert.equal(state.players[0]!.used, 1);
  // Long after it ran out the effect is forgotten.
  run(state, thrown + 30_000);
  assert.deepEqual(state.players[1]!.effects, []);
});

test("double doubles, a star hits everything, and mines replace taps", () => {
  const doubled = world([EASY], BATTLE_MODE);
  run(doubled, 1000);
  doubled.players[0]!.item = DOUBLE;
  stepWorld(library, doubled, [{ slot: 0, code: USE, ms: doubled.ms }]);
  run(doubled, beatMs(4) + 300, tapAt({ column: 0, ms: beatMs(4) }));
  assert.equal(doubled.players[0]!.score, POINTS[MARVELOUS] * 2);

  const starred = world([EASY], BATTLE_MODE);
  run(starred, 1500);
  starred.players[0]!.item = STAR;
  stepWorld(library, starred, [{ slot: 0, code: USE, ms: starred.ms }]);
  run(starred, beatMs(8));
  assert.ok(starred.players[0]!.counts[MARVELOUS]! >= 4);
  assert.equal(starred.players[0]!.counts[MISS], 0);

  const mined = world([EASY, EASY], BATTLE_MODE);
  run(mined, 1000);
  mined.players[1]!.item = MINES;
  stepWorld(library, mined, [{ slot: 1, code: USE, ms: mined.ms }]);
  const victim = mined.players[0]!;
  const steps = library.steps("grid", EASY)!;
  const turned = steps.notes
    .map((note, id) => ({ note, id }))
    .filter(({ note, id }) =>
      turnedMine(victim.effects, mined.seed, id, note, itemNotes(steps)),
    );
  assert.ok(turned.length >= 2, "some taps turned");
  assert.ok(turned.length < 18, "not all of them");
  const first = turned[0]!;
  // Pressing one sets it off; leaving the next alone costs nothing.
  run(
    mined,
    first.note.ms + 600,
    tapAt({ column: first.note.column, ms: first.note.ms }),
  );
  assert.equal(mined.players[0]!.counts[MINED], 1);
  const misses = mined.players[0]!.counts[MISS]!;
  run(mined, turned[1]!.note.ms + 600);
  const between = steps.notes.filter(
    (note, id) =>
      note.ms > first.note.ms &&
      note.ms <= turned[1]!.note.ms &&
      !turned.some((each) => each.id === id),
  ).length;
  assert.equal(mined.players[0]!.counts[MISS]! - misses, between);
});
