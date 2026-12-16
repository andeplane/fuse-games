import test from "node:test";
import assert from "node:assert/strict";
import type { PlayerView } from "../src/engine/view.js";
import {
  BLACKOUT,
  BOO,
  COLUMNS,
  DOUBLE,
  DRUNK,
  FLIP,
  GREAT,
  LAG,
  MARVELOUS,
  MINE,
  MINED,
  MISS,
  PERFECT,
  STAR,
} from "../src/engine/view-kit.js";
import { layoutFor } from "../src/render/layout.js";
import { LAG_MS } from "../src/render/mods.js";
import {
  COMBO_BLINK_DIM,
  COMBO_BLINK_MS,
  CYAN,
  GREEN,
  JUDGMENT_COLORS,
  MUTED,
  PINK,
  RED,
  WHITE,
} from "../src/render/palette.js";
import { type SceneOptions } from "../src/render/scene.js";
import { type Call, rig, images, textAt, texts } from "./fixtures/canvas.js";
import {
  chart,
  stream,
  each,
  rider,
  hitting,
  world,
  shot,
  CHORD,
  struck,
} from "./fixtures/frame.js";
import { on, placer, near } from "./fixtures/geometry.js";

// ---- hitting things ----

function checkBurst(judgment: number, where: ReturnType<typeof placer>) {
  const r = rig();
  const before = r.frame(world([rider(0)]), shot(CHORD, 990));
  assert.equal(images(before, "burst").length, 0);
  assert.equal(images(before, "core").length, 0);

  const calls = r.frame(world([struck(judgment)]), shot(CHORD, 1000));
  const bursts = images(calls, `burst:${judgment}`);
  assert.equal(bursts.length, 2, `judgment ${judgment}`);
  for (const [column, burst] of bursts.entries()) {
    assert.ok(burst.lighter, "added light");
    assert.ok(near(burst.x, where.target(column).x, 1e-6));
    assert.ok(near(burst.y, where.target(column).y, 1e-6));
    assert.ok(near(burst.scale, 1, 1e-6) && near(burst.alpha, 1, 1e-6));
  }
  assert.equal(images(calls, "core").length, 2, "a white-hot core");
  assert.equal(
    images(calls, `glow:${judgment}`).filter((g) => g.lighter).length >= 2,
    true,
  );
  // Sparks and a shimmer of other colours for a Marvelous, and for nothing else.
  assert.equal(images(calls, "spark").length, judgment === MARVELOUS ? 12 : 0);
  assert.equal(images(calls, "burst").length, judgment === MARVELOUS ? 4 : 2);

  // The same view again, later: the same burst further on, not a new one.
  const growing = r.frame(world([struck(judgment)]), shot(CHORD, 1120));
  const grown = images(growing, `burst:${judgment}`)[0]!;
  assert.ok(grown.scale > 1.4 && grown.scale < 1.6, "it grows towards 1.6x");
  assert.ok(grown.alpha > 0.1 && grown.alpha < 0.5, "and fades");
  assert.equal(images(growing, "core").length, 0, "the core is quick");
  const over = r.frame(world([struck(judgment)]), shot(CHORD, 1260));
  assert.equal(
    images(over, "burst").length,
    0,
    "gone in a quarter of a second",
  );

  // A rollback to before the hit and the same outcome again shows nothing twice.
  r.frame(world([rider(0)]), shot(CHORD, 1270));
  const again = r.frame(world([struck(judgment)]), shot(CHORD, 1280));
  assert.equal(images(again, "burst").length, 0);
}
test("a hit bursts on its target in the judgment's colour: both columns of a chord, once, growing and fading", () => {
  const where = placer();
  for (const judgment of [MARVELOUS, PERFECT, GREAT, BOO]) {
    checkBurst(judgment, where);
  }
});

test("a miss has no burst: the word is red and the field's border flickers", () => {
  const r = rig();
  r.frame(world([rider(0)]), shot(CHORD, 1100));
  const missed = rider(0, {
    next: [1, 1, 0, 0],
    judged: MISS,
    judgedAt: 1180,
    counts: [0, 0, 0, 0, 0, 2, 0, 0, 0],
  });
  const calls = r.frame(world([missed]), shot(CHORD, 1180));
  assert.equal(images(calls, "burst").length, 0);
  assert.equal(images(calls, "core").length, 0);
  assert.equal(textAt(calls, "MISS")?.fill, JUDGMENT_COLORS[MISS]);
  const border = (frame: readonly Call[]) =>
    frame.filter((call) => call.op === "fillRect" && call.fill === RED).length;
  assert.equal(border(calls), 2, "both edges");
  assert.equal(
    border(r.frame(world([missed]), shot(CHORD, 1180 + 60))),
    0,
    "flickering",
  );
  assert.equal(border(r.frame(world([missed]), shot(CHORD, 1180 + 100))), 2);
  assert.equal(border(r.frame(world([missed]), shot(CHORD, 1180 + 400))), 0);
});

test("the judgment word pops in, holds and fades, with EARLY or LATE for anything short of Marvelous", () => {
  const where = placer();
  const word = ({
    judged,
    off,
    songMs,
  }: {
    judged: number;
    off: number;
    songMs: number;
  }) =>
    rig().frame(
      world([struck(judged, { judgedOff: off })]),
      shot(CHORD, songMs),
    );

  const popping = word({ judged: GREAT, off: 40, songMs: 1000 });
  const great = textAt(popping, "GREAT")!;
  assert.equal(great.fill, JUDGMENT_COLORS[GREAT]);
  assert.ok(near(great.scale, 1.35, 1e-6), "it overshoots");
  assert.ok(
    near(great.x, where.field.x + where.field.col * 2, 1e-6),
    "centred on the field",
  );
  assert.ok(
    great.y > where.lane.targetY + where.field.col,
    "below the targets",
  );
  assert.ok(
    popping.some((call) => call.op === "strokeText" && call.what === "GREAT"),
    "outlined",
  );
  assert.ok(
    texts(popping).includes("LATE") && !texts(popping).includes("EARLY"),
  );

  const settled = textAt(
    word({ judged: GREAT, off: -40, songMs: 1100 }),
    "GREAT",
  )!;
  assert.equal(settled.scale, 1);
  assert.equal(settled.alpha, 1);
  assert.ok(
    texts(word({ judged: GREAT, off: -40, songMs: 1100 })).includes("EARLY"),
  );
  const fading = textAt(
    word({ judged: GREAT, off: 40, songMs: 1470 }),
    "GREAT",
  )!;
  assert.ok(fading.alpha > 0 && fading.alpha < 1);
  assert.equal(
    textAt(word({ judged: GREAT, off: 40, songMs: 1530 }), "GREAT"),
    undefined,
    "gone by half a second",
  );

  const best = word({ judged: MARVELOUS, off: 5, songMs: 1040 });
  assert.ok(texts(best).includes("MARVELOUS"));
  assert.ok(!texts(best).includes("LATE") && !texts(best).includes("EARLY"));
  // Nothing judged yet, nothing said.
  assert.ok(
    !texts(rig().frame(world([rider(0)]), shot(CHORD, 0))).some(
      (t) => t === "MARVELOUS",
    ),
  );
});

test("the combo shows from four, bumps on every step and flashes at each hundred", () => {
  const r = rig();
  const at = (combo: number) =>
    world([struck(PERFECT, { combo, worst: PERFECT, judgedAt: 0 })]);
  const three = r.frame(at(3), shot(CHORD, 3000));
  assert.ok(!texts(three).includes("COMBO"));
  const four = r.frame(at(4), shot(CHORD, 3010));
  assert.ok(texts(four).includes("COMBO"));
  const size = (calls: readonly Call[], text: string) =>
    calls.findIndex((call) => call.op === "fillText" && call.what === text);
  assert.ok(size(four, "4") >= 0);
  // The number is drawn bigger the moment it changes: the stroke under it is wider.
  const width = (calls: readonly Call[], text: string) =>
    calls.find((call) => call.op === "strokeText" && call.what === text)!
      .lineWidth;
  const bumped = width(four, "4"),
    rested = width(r.frame(at(4), shot(CHORD, 3200)), "4");
  assert.ok(bumped > rested);
  // A hundred.
  r.frame(at(99), shot(CHORD, 4000));
  const hundred = r.frame(at(100), shot(CHORD, 4016));
  assert.equal(textAt(hundred, "100")?.fill, JUDGMENT_COLORS[PERFECT]);
  assert.ok(images(hundred, "glow:1").some((glow) => glow.lighter));
  // It blinks faster for that moment.
  assert.equal(textAt(hundred, "100")?.alpha, 1);
  assert.equal(
    textAt(r.frame(at(100), shot(CHORD, 4080)), "100")?.alpha,
    COMBO_BLINK_DIM,
  );
  // Lost: the old number falls away in red.
  const broken = r.frame(at(0), shot(CHORD, 5000));
  assert.equal(textAt(broken, "100")?.fill, RED);
  assert.ok(!texts(broken).includes("COMBO"));
});

test("the combo blinks in the colour of the worst judgment in it: white, yellow, green", () => {
  const on = Math.ceil(3000 / COMBO_BLINK_MS) * COMBO_BLINK_MS,
    off = on + COMBO_BLINK_MS / 2;
  const combo = (
    { worst, songMs }: { worst: number; songMs: number },
    options = {},
  ) =>
    textAt(
      rig(1366, 768, 1, options).frame(
        world([struck(worst, { combo: 12, worst, judgedAt: 0 })]),
        shot(CHORD, songMs),
      ),
      "12",
    )!;
  for (const [worst, color] of [
    [MARVELOUS, WHITE],
    [PERFECT, JUDGMENT_COLORS[PERFECT]],
    [GREAT, JUDGMENT_COLORS[GREAT]],
  ] as const) {
    // Full for half a blink, dimmed for the other half, in the same colour.
    assert.equal(combo({ worst, songMs: on }).fill, color);
    assert.equal(combo({ worst, songMs: on }).alpha, 1);
    assert.equal(combo({ worst, songMs: off }).fill, color);
    assert.equal(combo({ worst, songMs: off }).alpha, COMBO_BLINK_DIM);
    // With reduced motion it holds the colour.
    assert.equal(
      combo({ worst, songMs: off }, { reducedMotion: true }).fill,
      color,
    );
    assert.equal(
      combo({ worst, songMs: off }, { reducedMotion: true }).alpha,
      1,
    );
  }
  assert.equal(JUDGMENT_COLORS[GREAT], GREEN);
  // The label under it does not blink.
  const frame = rig().frame(
    world([struck(GREAT, { combo: 12, worst: GREAT, judgedAt: 0 })]),
    shot(CHORD, off),
  );
  assert.equal(textAt(frame, "COMBO")?.alpha, 1);
  // The others' boxes show their combos in the same colours.
  const boxes = rig().frame(
    world([
      rider(0, { place: 1, combo: 12, worst: GREAT }),
      rider(1, { place: 2, combo: 30, worst: MARVELOUS }),
      rider(2, { place: 3, combo: 2, worst: PERFECT }),
    ]),
    shot(CHORD, on),
  );
  assert.equal(textAt(boxes, "x12")?.fill, JUDGMENT_COLORS[GREAT]);
  assert.equal(textAt(boxes, "x30")?.fill, WHITE);
  assert.equal(textAt(boxes, "x2")?.fill, MUTED);
});

test("the targets pulse on the beat, and press in and light up under a held key", () => {
  const steps = stream(4, 60_000);
  const lit = (
    beat: number,
    down = each(false),
    options: Partial<SceneOptions> = {},
  ) =>
    images(
      rig(1366, 768, 1, options).frame(
        world([rider(0, { down })]),
        shot(steps, 1000, { beat }),
      ),
      "lit",
    );
  const on = lit(8),
    off = lit(8.9);
  assert.equal(on.length, COLUMNS);
  assert.ok(on[0]!.alpha > 0.5, "bright on the beat");
  assert.ok(off.length === 0 || off[0]!.alpha < 0.02, "faded before the next");
  assert.ok(lit(8.3)[0]!.alpha < on[0]!.alpha);
  const held = lit(8.9, [true, false, false, true]);
  assert.equal(held.filter((sprite) => sprite.alpha === 1).length, 2);
  assert.ok(
    held
      .filter((sprite) => sprite.alpha === 1)
      .every((s) => near(s.scale, 0.9, 1e-6)),
  );
  // Reduced motion: no pulse, no press, the lit target still shows the key.
  const calm = lit(8, [true, false, false, false], { reducedMotion: true });
  assert.equal(calm.length, 1);
  assert.equal(calm[0]!.scale, 1);
});

test("a mine going off is an explosion on its column and a shake of that field only", () => {
  const steps = chart([
    [1000, 0],
    [1200, 1, MINE],
    [3000, 2],
  ]);
  const r = rig(1920, 1080, 1);
  const quiet = [rider(0), rider(1)];
  const before = r.frame(world(quiet), shot(steps, 1190, { local: -1 }));
  const boom = rider(0, {
    hits: hitting([1]),
    judged: MINED,
    judgedAt: 1200,
    counts: [0, 0, 0, 0, 0, 0, 0, 0, 1],
  });
  const calls = r.frame(
    world([boom, rider(1)]),
    shot(steps, 1230, { local: -1 }),
  );
  const blast = images(calls, "blast");
  assert.equal(blast.length, 1);
  assert.ok(blast[0]!.lighter);
  const fields = layoutFor(1920, 1080, 2, -1).fields;
  assert.ok(
    blast[0]!.x > fields[0]!.x &&
      blast[0]!.x < fields[0]!.x + fields[0]!.col * 2,
  );
  assert.ok(texts(calls).includes("MINE"));
  assert.ok(texts(calls).includes("MINE!"), "and on the rider's box");
  // The lanes of the first field are knocked off their place; the second's are where they were.
  const lanes = (frame: readonly Call[]) =>
    frame.filter(
      (call) =>
        call.op === "fillRect" &&
        call.height > 500 &&
        call.width > 300 &&
        call.width < 1000,
    );
  const [a0, b0] = lanes(before),
    [a1, b1] = lanes(calls);
  assert.ok(a0!.x !== a1!.x || a0!.y !== a1!.y, "shaken");
  assert.deepEqual([b0!.x, b0!.y], [b1!.x, b1!.y], "not the neighbour");
  const after = r.frame(
    world([boom, rider(1)]),
    shot(steps, 1700, { local: -1 }),
  );
  assert.equal(images(after, "blast").length, 0);
  assert.deepEqual(
    [lanes(after)[0]!.x, lanes(after)[0]!.y],
    [a0!.x, a0!.y],
    "settled",
  );
});

// ---- attacks ----

test("the attacks move the notes: flip mirrors the targets, lag draws the past, a blackout shows the notes only on the beat", () => {
  const steps = stream(12);
  const where = placer();
  const under = (
    kind: number,
    { songMs, beat = songMs / 500 }: { songMs: number; beat?: number },
  ) =>
    rig().frame(
      world([rider(0, { effects: [[kind, 0, 60_000, 1]] })]),
      shot(steps, songMs, { beat }),
    );

  const flipped = under(FLIP, { songMs: 1000 });
  for (const [column, target] of images(flipped, "receptor").entries())
    assert.ok(
      near(target.x, where.target(COLUMNS - 1 - column).x),
      "targets move with it",
    );
  // The nearest note is drawn last.
  const note = images(flipped, "arrow:1:1").at(-1)!;
  assert.ok(near(note.x, where.target(2).x), "the down arrow, where up was");

  const lagged = images(under(LAG, { songMs: 1000 }), "arrow:1:1").at(-1)!;
  assert.ok(
    near(lagged.y, where.note(1, 250 + LAG_MS).y),
    "as if it were earlier",
  );

  const flash = images(under(BLACKOUT, { songMs: 1000, beat: 2 }), "arrow"),
    dark = images(under(BLACKOUT, { songMs: 1000, beat: 2.5 }), "arrow");
  assert.ok(flash.length > 3 && flash.some((arrow) => arrow.alpha === 1));
  assert.ok(dark.every((arrow) => arrow.alpha < 0.05));
  assert.equal(
    images(under(BLACKOUT, { songMs: 1000, beat: 2.5 }), "receptor").length,
    COLUMNS,
    "the targets stay",
  );

  // Drunk: the same note is off its column, and somewhere else a moment later.
  const swayed = (ms: number) =>
    images(under(DRUNK, { songMs: ms }), "arrow").map(
      (arrow) => arrow.x % where.field.col,
    );
  assert.notDeepEqual(
    swayed(1000),
    swayed(1000.5).map((x) => x),
  );
  assert.ok(
    images(under(DRUNK, { songMs: 1000 }), "arrow").some(
      (arrow) => arrow.scale !== 1 || !Number.isInteger(arrow.x * 2),
    ),
  );
});

test("an attack on its way warns the victim, then shows as a label with a draining bar; double, star and shield look their part", () => {
  const steps = stream(12, 20_000);
  const attacked = (songMs: number, over: Partial<PlayerView> = {}) =>
    rig().frame(
      world([
        rider(0, { effects: [[DRUNK, 6200, 15_200, 1]], ...over }),
        rider(1),
      ]),
      shot(steps, songMs),
    );
  const warned = attacked(5200, { combo: 12 });
  assert.equal(textAt(warned, "INCOMING: DRUNK")?.fill, PINK);
  assert.ok(
    textAt(warned, "INCOMING: DRUNK")!.y < textAt(warned, "COMBO")!.y,
    "warning stays above the combo",
  );
  assert.ok(!texts(warned).includes("DRUNK"), "not in force yet");
  const under = attacked(8000);
  assert.ok(!texts(under).includes("INCOMING: DRUNK"));
  assert.ok(texts(under).includes("DRUNK"));
  // The bar: its coloured part is what is left of the effect.
  const bars = (calls: readonly Call[]) =>
    calls.filter(
      (call) =>
        call.op === "fillRect" && call.fill === PINK && call.height <= 4,
    );
  const early = bars(under)[0]!.width,
    late = bars(attacked(14_000))[0]!.width;
  assert.ok(early > late && late > 0);
  assert.equal(bars(attacked(15_300)).length, 0, "over");

  const boosted = rig().frame(
    world([
      rider(0, {
        effects: [
          [DOUBLE, 0, 10_000, 0],
          [STAR, 0, 5000, 0],
        ],
        shield: 20_000,
      }),
    ]),
    shot(steps, 1000),
  );
  for (const name of ["DOUBLE", "STAR", "SHIELD", "x2"])
    assert.ok(texts(boosted).includes(name), name);
  assert.ok(
    boosted.some((call) => call.op === "strokeRect" && call.stroke === CYAN),
    "a bubble",
  );
  assert.equal(images(boosted, "receptor").length, 0);
  assert.equal(images(boosted, "arrow").length, COLUMNS, "rainbow targets");
  const plain = rig().frame(world([rider(0)]), shot(steps, 1000));
  assert.ok(!plain.some((call) => call.op === "strokeRect"));
  assert.ok(!texts(plain).includes("x2"));

  // A shield that swallows an attack says so.
  const r = rig();
  r.frame(world([rider(0, { shield: 20_000 }), rider(1)]), shot(steps, 7000));
  const blocked = r.frame(
    world([rider(0, { blocked: 7050 }), rider(1)]),
    shot(steps, 7050),
  );
  assert.equal(textAt(blocked, "BLOCKED!")?.fill, CYAN);
  assert.equal(
    textAt(
      r.frame(
        world([rider(0, { blocked: 7050 }), rider(1)]),
        shot(steps, 8100),
      ),
      "BLOCKED!",
    ),
    undefined,
  );
});
