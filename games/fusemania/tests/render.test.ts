import test from "node:test";
import assert from "node:assert/strict";
import {
  BATTLE_MODE,
  COLUMNS,
  DRUNK,
  HOLD,
  MINE,
  MINES,
  NO_ITEM,
  ROLL,
  SCORE_MODE,
  STAR,
  TAP,
  itemNotes,
  turnedMine,
  type Effect,
} from "../src/engine/view-kit.js";
import { type Call, rig, images, texts } from "./fixtures/canvas.js";
import {
  chart,
  stream,
  each,
  rider,
  hitting,
  world,
  shot,
} from "./fixtures/frame.js";
import { on, placer, near } from "./fixtures/geometry.js";

// ---- the notes ----

test("notes ahead of the cursor are drawn where the song time puts them, in their beat's colour; hit notes are not", () => {
  const steps = chart([
    [1000, 0, TAP, 1000, 0],
    [1250, 1, TAP, 1250, 0.5],
    [1500, 2, TAP, 1500, 1.25],
    [9000, 3],
  ]);
  const r = rig(),
    where = placer();
  const calls = r.frame(world([rider(0)]), shot(steps, 500));
  for (const [name, column, ahead] of [
    ["arrow:0:0", 0, 500],
    ["arrow:1:1", 1, 750],
    ["arrow:3:2", 2, 1000],
  ] as const) {
    const drawn = images(calls, name);
    assert.equal(drawn.length, 1, name);
    const at = where.note(column, ahead);
    assert.ok(near(drawn[0]!.x, at.x) && near(drawn[0]!.y, at.y), name);
    assert.equal(drawn[0]!.alpha, 1);
    assert.equal(drawn[0]!.scale, 1, "blitted, not resampled");
    assert.ok(
      Number.isInteger(drawn[0]!.y - drawn[0]!.height / 2),
      "on whole pixels",
    );
  }
  assert.equal(images(calls, "arrow").length, 3, "the far note is not in view");
  // Classic: the targets are at the top and the notes below them, rising.
  const targets = images(calls, "receptor");
  assert.equal(targets.length, COLUMNS);
  for (const [column, target] of targets.entries()) {
    assert.ok(near(target.x, where.target(column).x));
    assert.ok(near(target.y, where.target(column).y));
    assert.ok(target.y < images(calls, "arrow")[0]!.y);
  }

  // The same moment with the first note hit: it is gone. The second, missed, scrolls on dimmed.
  const later = r.frame(
    world([rider(0, { next: [1, 1, 0, 0], hits: hitting([0]) })]),
    shot(steps, 1290),
  );
  assert.equal(images(later, "arrow:0:0").length, 0);
  const missed = images(later, "arrow:1:1")[0]!;
  assert.ok(missed.alpha > 0 && missed.alpha < 0.4, "dimmed");
  assert.ok(missed.y < where.lane.targetY, "past the target");
  assert.equal(images(later, "arrow:3:2")[0]!.alpha, 1);
  // Further on it has scrolled off.
  assert.equal(
    images(
      r.frame(
        world([rider(0, { next: [1, 1, 0, 0], hits: hitting([0]) })]),
        shot(steps, 1480),
      ),
      "arrow:1:1",
    ).length,
    0,
  );
});

test("the picture is a function of the song time: any frame, in any order, puts a note in the same place", () => {
  const steps = stream(40);
  const view = world([rider(0)]);
  const straight = rig().frame(view, shot(steps, 2345.6));
  const wandering = rig();
  for (const ms of [0, 5000, 1200, 2345.5, 9000])
    wandering.frame(view, shot(steps, ms));
  assert.deepEqual(wandering.frame(view, shot(steps, 2345.6)), straight);
  // Scrolling down mirrors it; twice the speed shows half as much.
  const where = placer(1366, 768, 1, 0, true, 2);
  const down = rig().frame(view, shot(steps, 900, { down: true, speed: 2 }));
  const first = images(down, "arrow:0:0")[0]!;
  assert.ok(near(first.y, where.note(0, 100).y));
  assert.ok(first.y < where.lane.targetY, "falling to targets at the bottom");
  assert.ok(images(down, "arrow").length < images(straight, "arrow").length);
});

test("only the notes in view are drawn, however long the chart", () => {
  const steps = stream(20_000, 1000, 100);
  const r = rig();
  for (const ms of [0, 500_000, 1_999_000]) {
    const calls = r.frame(world([rider(0)]), shot(steps, ms));
    const drawn = images(calls, "arrow").length;
    // 2.2 s ahead at a note every 100 ms, and the few just past the targets.
    assert.ok(drawn > 5 && drawn <= 27, `${drawn} arrows at ${ms}`);
    assert.ok(calls.length < 400, "a frame is a few hundred calls");
  }
});

test("sprites are drawn once: frames make no canvases and use no blur", () => {
  const steps = stream(60);
  const r = rig();
  r.frame(world([rider(0)]), shot(steps, 0));
  const made = r.made();
  assert.ok(made > 20, "an arrow per colour and direction, and the rest");
  for (let ms = 0; ms < 3000; ms += 16)
    r.frame(world([rider(0)]), shot(steps, ms));
  assert.equal(r.made(), made);
});

test("a tap a mine attack turned is drawn as a mine, and a star keeps it an arrow", () => {
  const steps = stream(16, 1000, 100);
  const effects: Effect[] = [[MINES, 0, 9000, 1]];
  const view = world([rider(0, { effects }), rider(1)], { seed: 12345 });
  const turned = steps.notes.map((note, id) =>
    turnedMine(effects, view.seed, id, note),
  );
  assert.ok(
    turned.includes(true) && turned.includes(false),
    "the fixture has both",
  );
  const where = placer(1366, 768, 2, 0);
  const calls = rig().frame(view, shot(steps, 800));
  for (const [id, note] of steps.notes.entries()) {
    const at = where.note(note.column, note.ms - 800);
    const here = (call: Call) => near(call.x, at.x) && near(call.y, at.y);
    assert.equal(
      images(calls, "mine").some(here),
      turned[id],
      `note ${id} a mine`,
    );
    assert.equal(
      images(calls, "arrow").some(here),
      !turned[id],
      `note ${id} an arrow`,
    );
  }
  // Starred, every note is the rider's to hit.
  const starred = world(
    [rider(0, { effects: [...effects, [STAR, 0, 9000, 0]] }), rider(1)],
    { seed: 12345 },
  );
  const calm = rig().frame(starred, shot(steps, 800)).filter(on(where.field));
  assert.equal(images(calm, "mine").length, 0);
  assert.equal(
    images(calm, "receptor").length,
    0,
    "the targets are every colour",
  );
  // A chart's own mines are drawn until they go off.
  const mined = chart([
    [1000, 0],
    [1200, 1, MINE],
    [1400, 2, MINE],
  ]);
  const own = rig().frame(
    world([rider(0, { hits: hitting([2]) })]),
    shot(mined, 800),
  );
  assert.equal(images(own, "mine").length, 1);
  assert.ok(near(images(own, "mine")[0]!.x, placer().note(1, 400).x));
});

test("in a battle the item notes are capsules while the hand is empty, and the prompt is only on the local field", () => {
  const steps = stream(60, 1000, 250);
  const carriers = [...itemNotes(steps)];
  assert.ok(carriers.length > 1);
  const first = steps.notes[carriers[0]!]!;
  const songMs = first.ms - 600;
  const battle = (item: number, mode = BATTLE_MODE) =>
    world([rider(0, { item }), rider(1)], { mode });
  const where = placer(1366, 768, 2, 0);
  const at = where.note(first.column, 600);
  const here = (call: Call) => near(call.x, at.x) && near(call.y, at.y);

  const empty = rig().frame(battle(NO_ITEM), shot(steps, songMs));
  assert.ok(
    images(empty, "capsule").some(here),
    "a capsule where the item note is",
  );
  assert.ok(!images(empty, "arrow").some(here));
  assert.ok(!texts(empty).some((text) => text.startsWith("PRESS")));

  const holding = rig().frame(battle(DRUNK), shot(steps, songMs));
  assert.equal(
    images(holding.filter(on(where.field)), "capsule").length,
    0,
    "hand full: plain notes",
  );
  assert.ok(images(holding, "arrow").some(here));
  assert.ok(texts(holding).includes("PRESS SPACE"));
  assert.ok(texts(holding).includes("DRUNK"));
  assert.ok(images(holding, "icon:1").length >= 1, "the item's icon");

  assert.equal(
    images(
      rig().frame(battle(NO_ITEM, SCORE_MODE), shot(steps, songMs)),
      "capsule",
    ).length,
    0,
    "no items outside a battle",
  );
  // The other rider's device, and the shared screen: the item shows, the prompt does not.
  for (const local of [1, -1]) {
    const calls = rig().frame(battle(DRUNK), shot(steps, songMs, { local }));
    assert.ok(
      !texts(calls).some((text) => text.startsWith("PRESS")),
      `local ${local}`,
    );
    assert.ok(images(calls, "icon:1").length >= 1, `local ${local}`);
  }
});

test("a hold shortens from its head at the target while kept, dims when let go, and a roll's core zigzags", () => {
  const steps = chart([
    [1000, 2, HOLD, 2000],
    [1000, 0, ROLL, 2000],
  ]);
  const where = placer();
  const r = rig();
  const before = r.frame(world([rider(0)]), shot(steps, 600));
  const bodyOf = (calls: readonly Call[], column: number) => {
    const x = where.target(column).x;
    return calls.filter(
      (call) =>
        (call.op === "moveTo" || call.op === "lineTo") && near(call.x, x, 12),
    );
  };
  // Coming: the body runs from the head to the tail, and the head is an arrow.
  const coming = bodyOf(before, 2);
  assert.ok(near(coming[0]!.y, where.note(2, 400).y));
  assert.ok(near(coming[1]!.y, where.note(2, 1400).y));
  assert.equal(images(before, "arrow").length, 2);
  assert.ok(bodyOf(before, 0).length > coming.length, "the roll zigzags");

  // Held: from the target to the tail, bright, with a glow on the target and no head.
  const held = rider(0, {
    next: [1, 0, 1, 0],
    hits: hitting([0, 1]),
    hold: [0, -1, 1, -1],
    let: [1000, -1, -1, -1],
    down: [true, false, true, false],
  });
  const running = r.frame(world([held]), shot(steps, 1400));
  const kept = bodyOf(running, 2);
  assert.ok(near(kept[0]!.y, where.lane.targetY), "from the target");
  assert.ok(near(kept[1]!.y, where.note(2, 600).y), "to the tail");
  assert.equal(images(running, "arrow").length, 0);
  const glows = images(running, "glow:6");
  assert.equal(glows.length, 2);
  assert.ok(glows.every((glow) => glow.lighter));
  const pressed = images(running, "lit").filter((lit) => lit.alpha === 1);
  assert.equal(pressed.length, 2, "the held targets are lit");
  assert.ok(
    pressed.every((lit) => near(lit.scale, 0.9, 0.001)),
    "and pressed in",
  );
  const bright = running
    .filter((call) => call.op === "stroke")
    .map((call) => call.alpha);
  assert.ok(bright.every((alpha) => alpha === 1));

  // Let go: still running, dimmed, no glow.
  const loose = r.frame(
    world([{ ...held, let: [1000, -1, 1500, -1], down: each(false) }]),
    shot(steps, 1600),
  );
  assert.equal(images(loose, "glow:6").length, 1, "the roll still glows");
  assert.ok(
    loose.some((call) => call.op === "stroke" && near(call.alpha, 0.45, 0.01)),
  );

  // Kept to the end: a burst of its own. Dropped: no burst, and the rest scrolls on dimmed.
  const done = r.frame(
    world([{ ...held, hold: [0, -1, -1, -1], let: [1000, -1, -1, -1] }]),
    shot(steps, 2005),
  );
  const burst = images(done, "burst:5");
  assert.equal(burst.length, 1);
  assert.ok(burst[0]!.lighter && near(burst[0]!.x, where.target(2).x, 1));
  const other = rig();
  other.frame(world([held]), shot(steps, 1400));
  const dropped = other.frame(
    world([{ ...held, hold: [0, -1, -1, -1], hits: hitting([0]) }]),
    shot(steps, 1800),
  );
  assert.equal(images(dropped, "burst:5").length, 0);
  assert.ok(
    dropped.some((call) => call.op === "stroke" && near(call.alpha, 0.3, 0.01)),
  );
});
