import test from "node:test";
import assert from "node:assert/strict";
import type { WorldView } from "../src/engine/view.js";
import {
  BATTLE_MODE,
  BLACKOUT,
  COLUMNS,
  DOUBLE,
  DRUNK,
  FLIP,
  GREAT,
  HOLD,
  MARVELOUS,
  MINE,
  MINES,
  PERFECT,
  ROLL,
  STAR,
  type Steps,
} from "../src/engine/view-kit.js";
import { laneOf, layoutFor, type Field } from "../src/render/layout.js";
import {
  noMods,
  notePlacement,
  targetX,
  type LaneGeometry,
} from "../src/render/mods.js";
import { CYAN } from "../src/render/palette.js";
import { createScene } from "../src/render/scene.js";
import { PLAIN, SCRAMBLES, scrambleFor } from "../src/render/scramble.js";
import {
  type Call,
  FakeCanvas,
  rig,
  images,
  textAt,
  texts,
} from "./fixtures/canvas.js";
import {
  chart,
  stream,
  rider,
  hitting,
  world,
  shot,
  CHORD,
  struck,
  NAMES,
} from "./fixtures/frame.js";
import { fieldOf, on, placer, near } from "./fixtures/geometry.js";

// ---- the frame around it ----

test("the title, the song's progress, and GET READY with three, two, one before it starts", () => {
  const steps = stream(8);
  const r = rig();
  const view = world([rider(0)], { endMs: 100_000 });
  const ready = r.frame(view, shot(steps, -3500));
  assert.ok(texts(ready).includes("GET READY"));
  assert.ok(!["3", "2", "1"].some((count) => texts(ready).includes(count)));
  assert.ok(texts(ready).includes("NEON RUN") && texts(ready).includes("HARD"));
  for (const [ms, count] of [
    [-2500, "3"],
    [-1999, "2"],
    [-1, "1"],
  ] as const) {
    const calls = r.frame(view, shot(steps, ms));
    assert.ok(texts(calls).includes(count), count);
    assert.ok(texts(calls).includes("GET READY"));
  }
  const playing = r.frame(view, shot(steps, 25_000));
  assert.ok(!texts(playing).includes("GET READY"));
  const bar = (calls: readonly Call[]) =>
    calls
      .filter(
        (call) => call.op === "fillRect" && call.fill === CYAN && call.y < 30,
      )
      .at(-1)!.width;
  assert.equal(bar(ready), 0);
  assert.equal(bar(playing), Math.round(1366 / 4));
  assert.equal(
    bar(r.frame({ ...view, phase: "over" }, shot(steps, 25_000))),
    1366,
  );
});

test("a rider's device shows the other riders' fields with their arrows in other columns, and its own marked out", () => {
  // No column is drawn in its own place, the mirror is not among the shuffles, and a match keeps its shuffle.
  for (const scramble of SCRAMBLES) {
    assert.deepEqual([...scramble].sort(), [...PLAIN]);
    assert.ok(scramble.every((place, column) => place !== column));
    assert.ok(scramble.some((place, column) => place !== COLUMNS - 1 - column));
  }
  assert.equal(scrambleFor(12345), scrambleFor(12345));
  assert.ok(
    new Set([0, 1, 2, 3, 4, 5, 6, 7].map((seed) => scrambleFor(seed))).size > 4,
  );
  for (const seed of [Number.NaN, -1, 2 ** 40, 0.5])
    assert.ok(SCRAMBLES.includes(scrambleFor(seed)));

  // One tap in the left column for everyone; ADA holds the left key down and BEA has just hit it.
  const steps = chart([
    [1000, 0],
    [3000, 3],
  ]);
  const seed = 5;
  const columns = scrambleFor(seed);
  const view = world(
    [
      rider(0, { down: [true, false, false, false] }),
      rider(1, {
        next: [1, 0, 0, 0],
        hits: hitting([0]),
        judged: PERFECT,
        judgedAt: 1000,
        combo: 9,
        down: [true, false, false, false],
        effects: [[DRUNK, 0, 60_000, 0]],
      }),
      rider(2),
    ],
    { seed },
  );
  const r = rig();
  r.frame(world([rider(0), rider(1), rider(2)], { seed }), shot(steps, 400));
  const calls = r.frame(view, shot(steps, 1010));
  const layout = layoutFor(1366, 768, 3, 0);
  const [own, bea, cy] = [0, 1, 2].map((slot) => fieldOf(layout, slot));
  assert.deepEqual(
    layout.fields.map((field) => field.slot),
    [1, 0, 2],
    "the rider's own in the middle",
  );
  const lane = (field: Field): LaneGeometry =>
    laneOf(field, 1, false, {
      columnWidth: 0,
      targetY: 0,
      length: 0,
      runout: 0,
      windowMs: 0,
      down: false,
    });
  const column = (field: Field, call: Call): number =>
    Math.floor((call.x - field.x) / field.col);

  // The rider's own field: the note and the held key in the left column, as they are.
  const mine = calls.filter(on(own!));
  assert.deepEqual(
    images(mine, "arrow").map((call) => column(own!, call)),
    [0, 3],
  );
  assert.deepEqual(
    images(mine, "lit")
      .filter((call) => call.alpha === 1)
      .map((call) => column(own!, call)),
    [0],
  );
  // CY's: the same chart, the left column's note drawn in another column, on that column's own arrow.
  const theirs = calls.filter(on(cy!));
  const shown = images(theirs, "arrow");
  assert.deepEqual(
    shown.map((call) => column(cy!, call)),
    [columns[0], columns[3]],
  );
  assert.notEqual(column(cy!, shown[0]!), 0, "not where it is played");
  const at = notePlacement(noMods(), columns[0]!, -10, 1010, lane(cy!));
  assert.ok(near(shown[0]!.x, cy!.x + at.x) && near(shown[0]!.y, at.y));
  assert.equal(
    shown[0]!.what,
    images(mine, "arrow")[0]!.what.replace(/:0$/, `:${columns[0]}`),
    "the arrow of the column it is drawn in",
  );
  // BEA's: what happened is all there, in the shuffled column: the burst, the word, the combo, the attack.
  const hers = calls.filter(on(bea!));
  const burst = images(hers, "burst");
  assert.ok(burst.length >= 1);
  const target = bea!.x + targetX(0, columns[0]!, lane(bea!));
  assert.ok(burst.every((call) => near(call.x, target, 1)));
  assert.deepEqual(
    images(hers, "lit")
      .filter((call) => call.alpha === 1)
      .map((call) => column(bea!, call)),
    [columns[0]],
  );
  assert.ok(texts(hers).includes("PERFECT"));
  assert.ok(texts(hers).includes("9") && texts(hers).includes("COMBO"));
  assert.ok(texts(hers).includes("DRUNK"));
  // Every opponent is drawn with the one shuffle.
  assert.deepEqual(
    images(theirs, "receptor")
      .map((call) => column(cy!, call))
      .sort(),
    [0, 1, 2, 3],
  );

  // The rider's own lanes are lit and framed in the rider's colour; the others' are not.
  const lanes = (field: Field) =>
    calls.filter(
      (call) =>
        call.op === "fillRect" &&
        call.width === field.col * COLUMNS &&
        call.height === field.laneBottom - field.laneTop,
    );
  assert.notEqual(lanes(own!)[0]!.fill, lanes(cy!)[0]!.fill);
  assert.equal(lanes(bea!)[0]!.fill, lanes(cy!)[0]!.fill);
  const framed = (field: Field) =>
    calls.filter(
      (call) =>
        call.op === "fillRect" &&
        call.fill === CYAN &&
        call.width > field.col * COLUMNS &&
        call.height < field.col,
    ).length;
  assert.equal(framed(own!), 2, "a line over and under the rider's lanes");

  // A watcher and the shared screen see every field as it is.
  const watched = r.frame(view, shot(steps, 1010, { local: -1 }));
  const row = layoutFor(1366, 768, 3, -1);
  for (const field of row.fields)
    assert.deepEqual(
      images(watched.filter(on(field)), "arrow").map((call) =>
        column(field, call),
      ),
      field.slot === 1 ? [3] : [0, 3],
    );
  // Alone, a rider's field is as it always was.
  const solo = rig().frame(world([rider(0)], { seed }), shot(steps, 400));
  assert.equal(
    solo.find(
      (call) => call.op === "fillRect" && call.fill === lanes(own!)[0]!.fill,
    ),
    undefined,
  );
});

test("the shared screen shows every field in a row with its place, and the board beside them", () => {
  const steps = stream(30);
  const players = [0, 1, 2, 3, 4].map((slot) =>
    rider(slot, { rating: 1000 * (5 - slot) }),
  );
  const calls = rig(1920, 1080).frame(
    world(players),
    shot(steps, 1500, { local: -1 }),
  );
  assert.equal(images(calls, "receptor").length, 5 * COLUMNS);
  const layout = layoutFor(1920, 1080, 5, -1);
  assert.equal(layout.fields.length, 5);
  for (const [slot, name] of NAMES.entries()) {
    const shown = calls.filter(
      (call) => call.op === "fillText" && call.what === name,
    );
    assert.equal(shown.length, 2, `${name}: over its field and in its box`);
    const field = layout.fields[slot]!;
    assert.ok(
      shown.some(
        (call) => call.x >= field.x && call.x < field.x + field.col * COLUMNS,
      ),
    );
  }
  assert.ok(!texts(calls).includes("YOU"));
  assert.ok(
    !texts(calls).some((text) => text.startsWith("+") || text.startsWith("-")),
    "no gap for a watcher",
  );
});

test("the canvas follows its CSS size and the screen's pixel ratio on resize", () => {
  let ratio = 2;
  const canvas = new FakeCanvas(400, 300);
  const scene = createScene(canvas, {
    createCanvas: () => new FakeCanvas(),
    pixelRatio: () => ratio,
  });
  assert.deepEqual([canvas.width, canvas.height], [800, 600]);
  canvas.clientWidth = 1000;
  canvas.clientHeight = 500;
  assert.deepEqual([canvas.width, canvas.height], [800, 600], "not until told");
  scene.resize();
  assert.deepEqual([canvas.width, canvas.height], [2000, 1000]);
  ratio = 8;
  scene.resize();
  assert.deepEqual(
    [canvas.width, canvas.height],
    [3000, 1500],
    "a sane ceiling",
  );
  const steps = stream(8);
  scene.draw(world([rider(0)]), shot(steps, 500));
  const targets = images(canvas.calls, "receptor");
  assert.ok(targets.every((target) => target.x > 0 && target.x < 3000));
  scene.destroy();
  canvas.calls.length = 0;
  scene.draw(world([rider(0)]), shot(steps, 600));
  scene.resize();
  assert.equal(canvas.calls.length, 0, "nothing after destroy");
});

function checkDraw(calls: readonly Call[], width: number) {
  if (width === 0) assert.equal(calls.length, 0, "nothing to draw on");
  for (const call of calls)
    assert.ok(
      Number.isFinite(call.x) &&
        Number.isFinite(call.y) &&
        Number.isFinite(call.alpha),
      `${call.op} ${call.what}`,
    );
}
function checkView(
  r: ReturnType<typeof rig>,
  view: WorldView,
  steps: Steps,
  width: number,
) {
  for (const local of [-1, 0, 4, 9])
    for (const songMs of [-4000, 0, 1500, 1516, 70_000])
      for (const down of [false, true]) {
        const calls = r.frame(
          view,
          shot(steps, songMs, { local, down, inset: 100, speed: 4 }),
        );
        checkDraw(calls, width);
      }
}
test("drawing never throws: no riders, a finished match, a watcher, five riders, missing charts, no canvas at all", () => {
  const steps = stream(30);
  const five = [0, 1, 2, 3, 4].map((slot) =>
    rider(slot, {
      effects: [
        [1 + slot, 500, 9000, (slot + 1) % 5],
        [9 + slot, 0, 9000, slot],
      ],
      item: 1 + slot * 3,
      shield: slot === 2 ? 5000 : 0,
      judged: slot,
      judgedAt: 1400,
      combo: 100 * slot,
      hold: [slot, -1, -1, -1],
      down: [true, false, true, false],
    }),
  );
  const views: WorldView[] = [
    world([]),
    world([rider(0)], { phase: "over", ms: 60_000 }),
    world(five, { mode: BATTLE_MODE }),
    world(five, { mode: BATTLE_MODE, phase: "over" }),
    world([
      rider(0, {
        judged: 99,
        hold: [999, -1, -1, -1],
        item: 99,
        effects: [[99, 0, 9e9, 9]],
      }),
    ]),
  ];
  const sizes: [number, number, number][] = [
    [0, 0, 1],
    [1, 1, 1],
    [360, 640, 3],
    [1366, 768, 1],
    [3840, 2160, 1],
  ];
  for (const [width, height, ratio] of sizes)
    for (const reducedMotion of [false, true]) {
      const r = rig(width, height, ratio, { reducedMotion });
      for (const view of views) checkView(r, view, steps, width);
      // Charts that are missing, short or empty, and odd numbers.
      r.frame(world(five), shot([], 1500, { names: [], chartNames: [] }));
      r.frame(
        world(five),
        shot(chart([]), 1500, { speed: 0, beat: Number.NaN }),
      );
      r.scene.resize();
    }
  // A canvas with no 2D context.
  const blind = createScene(new FakeCanvas(300, 300, false), {
    createCanvas: () => new FakeCanvas(0, 0, false),
    pixelRatio: () => 1,
  });
  blind.draw(world(five), shot(steps, 1500));
  blind.resize();
  blind.destroy();
});

test("drawing the same thing twice issues the same calls", () => {
  const steps = chart([
    ...Array.from(
      { length: 40 },
      (_, i) => [1000 + i * 125, i % COLUMNS] as const,
    ),
    [1300, 3, HOLD, 2400],
    [1700, 1, ROLL, 2600],
    [1900, 2, MINE],
  ]);
  const busy = [
    rider(0, {
      next: [2, 1, 0, 0],
      hits: hitting([0, 4]),
      judged: GREAT,
      judgedAt: 1480,
      judgedOff: 22,
      combo: 14,
      rating: 400_000,
      item: STAR,
      shield: 9000,
      effects: [
        [DRUNK, 500, 9000, 1],
        [BLACKOUT, 700, 9000, 1],
        [MINES, 0, 9000, 1],
        [FLIP, 2600, 9000, 1],
      ],
    }),
    rider(1, { rating: 500_000, place: 1, effects: [[DOUBLE, 0, 9000, 1]] }),
    rider(2, { place: 3 }),
  ];
  for (const local of [0, -1])
    for (const reducedMotion of [false, true]) {
      const r = rig(1920, 1080, 1, { reducedMotion });
      const view = world(busy, { mode: BATTLE_MODE });
      const first = r.frame(view, shot(steps, 1500, { local }));
      const second = r.frame(view, shot(steps, 1500, { local }));
      assert.ok(first.length > 100);
      assert.deepEqual(second, first);
      // And again after other frames have come and gone, on a scene that has seen nothing else.
      assert.deepEqual(
        rig(1920, 1080, 1, { reducedMotion }).frame(
          view,
          shot(steps, 1500, { local }),
        ),
        first,
      );
    }
});

test("reduced motion keeps the game and drops the fireworks", () => {
  const r = rig(1366, 768, 1, { reducedMotion: true });
  r.frame(world([rider(0)]), shot(CHORD, 990));
  const calls = r.frame(world([struck(MARVELOUS)]), shot(CHORD, 1000));
  assert.equal(images(calls, "burst").length, 0);
  assert.equal(images(calls, "spark").length, 0);
  assert.equal(images(calls, "core").length, 0);
  assert.ok(images(calls, "glow:0").length >= 2, "a soft glow says it was hit");
  assert.equal(
    textAt(calls, "MARVELOUS")?.scale,
    1,
    "the word is there, without the pop",
  );
  assert.equal(images(calls, "lit").length, 0, "no beat pulse");
  // The attacks stay.
  const steps = stream(12);
  const flipped = rig(1366, 768, 1, { reducedMotion: true }).frame(
    world([rider(0, { effects: [[FLIP, 0, 60_000, 1]] })]),
    shot(steps, 1000),
  );
  assert.ok(near(images(flipped, "receptor")[0]!.x, placer().target(3).x));
});

test("a new match on the same scene starts clean", () => {
  const r = rig();
  r.frame(world([rider(0)]), shot(CHORD, 990));
  r.frame(world([struck(PERFECT)]), shot(CHORD, 1000));
  // Another match (another seed), the song back at its start: the old cursors must not mute its bursts.
  r.frame(world([rider(0)], { seed: 8 }), shot(CHORD, 990));
  const calls = r.frame(
    world([struck(PERFECT)], { seed: 8 }),
    shot(CHORD, 1000),
  );
  assert.equal(images(calls, "burst:1").length, 2);
  // The same match wound back to the start (a restart) too.
  r.frame(world([rider(0)], { seed: 8 }), shot(CHORD, -3000));
  r.frame(world([rider(0)], { seed: 8 }), shot(CHORD, 990));
  assert.equal(
    images(
      r.frame(world([struck(PERFECT)], { seed: 8 }), shot(CHORD, 1000)),
      "burst:1",
    ).length,
    2,
  );
});
