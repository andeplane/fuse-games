import test from "node:test";
import assert from "node:assert/strict";
import type { PlayerView, WorldView } from "../src/engine/view.js";
import {
  COLUMNS,
  DRUNK,
  FLIP,
  GREAT,
  MISS,
  type Effect,
} from "../src/engine/view-kit.js";
import { SLIDE_MS, createFeedback, rowOf } from "../src/render/feedback.js";
import { boxX, boxY, layoutFor } from "../src/render/layout.js";
import { GOLD, JUDGMENT_COLORS, PINK, RED } from "../src/render/palette.js";
import { type Call, rig, images, textAt, texts } from "./fixtures/canvas.js";
import { chart, stream, rider, world, shot } from "./fixtures/frame.js";
import { fieldOf, on, near } from "./fixtures/geometry.js";

// ---- the leaderboard ----

/** Two riders on a laptop, the first local, at these ratings. */
function duel(
  [first, second]: readonly [number, number],
  over: Partial<PlayerView> = {},
): WorldView {
  const lead = first >= second;
  return world([
    rider(0, { rating: first, place: lead ? 1 : 2, ...over }),
    rider(1, { rating: second, place: lead ? 2 : 1 }),
  ]);
}

test("more than one rider: a box each on the right, ranked, with place, name, score, combos, chart and the local rider marked", () => {
  const steps = stream(8, 30_000);
  const calls = rig().frame(
    world([
      rider(0, { rating: 412_345, place: 2, combo: 12, best: 40 }),
      rider(1, { rating: 600_000, place: 1, combo: 3, best: 57, item: DRUNK }),
      rider(2, {
        rating: 1000,
        place: 3,
        effects: [[FLIP, 0, 60_000, 0]],
        shield: 9e9,
      }),
    ]),
    shot(steps, 1000),
  );
  const panel = layoutFor(1366, 768, 3, 0).panel!;
  const inRow = (call: Call, row: number) =>
    call.y > boxY(panel, row) &&
    call.y < boxY(panel, row) + panel.boxHeight &&
    call.x >= panel.x;
  const row = (index: number) =>
    calls
      .filter((call) => call.op === "fillText" && inRow(call, index))
      .map((call) => call.what);
  // Place, name and chart; the score; the combo and the best one.
  assert.deepEqual(row(0), ["1ST", "BEA", "EASY", "60.00%", "x3", "MAX 57"]);
  assert.deepEqual(row(1), [
    "2ND",
    "ADA",
    "HARD",
    "YOU",
    "41.23%",
    "x12",
    "MAX 40",
  ]);
  assert.deepEqual(row(2), ["3RD", "CY", "HARD", "0.10%", "x0", "MAX 0"]);
  // In a session the box's last line ends in the rider's total: what it had before plus this song's score.
  const session = rig().frame(
    world([
      rider(0, { rating: 412_345, place: 2, combo: 12, best: 40 }),
      rider(1, { rating: 600_000, place: 1, combo: 3, best: 57 }),
    ]),
    shot(steps, 1000, { totals: [1_000_000, 0], totalSongs: 3 }),
  );
  const duo = layoutFor(1366, 768, 2, 0).panel!;
  const last = (index: number) =>
    session
      .filter(
        (call) =>
          call.op === "fillText" &&
          call.x >= duo.x &&
          call.y > boxY(duo, index) + duo.boxHeight * 0.7 &&
          call.y < boxY(duo, index) + duo.boxHeight,
      )
      .map((call) => call.what);
  assert.deepEqual(last(0), ["x3", "SESSION 20.00%"]);
  // A total too long to sit beside the best combo takes its place.
  assert.deepEqual(last(1), ["x12", "SESSION 47.07%"]);
  // The item in hand and the effects a rider is under, as icons in its box.
  const icons = (index: number) =>
    calls
      .filter(
        (call) =>
          call.op === "drawImage" &&
          call.what.startsWith("icon:") &&
          inRow(call, index),
      )
      .map((call) => call.what);
  assert.deepEqual(icons(0), ["icon:1"]);
  assert.deepEqual(icons(2).sort(), ["icon:13", "icon:6"]);
  assert.deepEqual(icons(1), []);
  // Every rider's field is drawn; the local rider's has its place and how far behind the leader it is.
  assert.equal(images(calls, "receptor").length, 3 * COLUMNS);
  const layout = layoutFor(1366, 768, 3, 0);
  const header = (slot: number) =>
    calls
      .filter(
        (call) =>
          call.op === "fillText" &&
          on(fieldOf(layout, slot))(call) &&
          call.y < fieldOf(layout, slot).laneTop,
      )
      .map((call) => call.what);
  assert.deepEqual(header(0), ["2ND", "ADA", "HARD", "41.23%", "-18.76%"]);
  assert.deepEqual(header(1), ["1ST", "BEA", "EASY", "60.00%"]);
  assert.deepEqual(header(2), ["3RD", "CY", "HARD", "0.10%"]);

  // Alone there is no board and no place.
  const solo = rig().frame(world([rider(0, { rating: 5 })]), shot(steps, 1000));
  assert.ok(!texts(solo).includes("1ST") && !texts(solo).includes("YOU"));
  assert.ok(texts(solo).includes("0.00%"));
});

test("an overtake slides the boxes to their new rows over several frames, the riser on top, and tells the local rider", () => {
  const steps = stream(8, 90_000);
  const r = rig();
  const panel = layoutFor(1366, 768, 2, 0).panel!;
  const nameY = (calls: readonly Call[], name: string) =>
    textAt(calls, name)!.y;
  const still = r.frame(duel([300_000, 200_000]), shot(steps, 5000));
  const top = nameY(still, "ADA"),
    bottom = nameY(still, "BEA");
  assert.ok(near(bottom - top, panel.boxHeight + panel.gap));
  assert.ok(!texts(still).includes("OVERTAKEN"));

  // BEA passes ADA.
  const seen: number[] = [];
  let last: Call[] = [];
  for (let ms = 5016; ms <= 5016 + SLIDE_MS + 32; ms += 16) {
    last = r.frame(duel([300_000, 320_000]), shot(steps, ms));
    seen.push(nameY(last, "BEA"));
    assert.ok(
      near(nameY(last, "ADA") + nameY(last, "BEA"), top + bottom, 1.01),
      "they swap",
    );
  }
  assert.ok(near(seen[0]!, bottom, 1.01), "it starts from where it was");
  assert.ok(near(seen[seen.length - 1]!, top), "and ends on top");
  for (const [i, y] of seen.entries())
    if (i > 0) {
      assert.ok(y <= seen[i - 1]!, "always upwards");
      assert.ok(seen[i - 1]! - y < (bottom - top) * 0.2, "never a jump");
    }
  assert.ok(new Set(seen).size > 12, "over many frames");
  // Ease-out: most of the way in the first half of the time.
  assert.ok(seen[Math.floor(seen.length / 2)]! - top < (bottom - top) * 0.2);

  // While it slides, the riser's box is drawn after the one it passes, and glows.
  const sliding = rig();
  sliding.frame(duel([300_000, 200_000]), shot(steps, 5000));
  const during = sliding.frame(duel([300_000, 320_000]), shot(steps, 5100));
  const order = during
    .filter(
      (call) =>
        call.op === "fillText" &&
        (call.what === "ADA" || call.what === "BEA") &&
        call.x >= panel.x,
    )
    .map((call) => call.what);
  assert.deepEqual(order, ["ADA", "BEA"]);
  assert.ok(
    during.some(
      (call) =>
        call.op === "strokeRect" && call.lighter && call.stroke === GOLD,
    ),
  );
  assert.ok(
    during.some(
      (call) =>
        call.op === "fillRect" &&
        call.x >= panel.x &&
        call.alpha < 0.8 &&
        call.alpha > 0.5,
    ),
    "the one passed dims",
  );
  assert.equal(textAt(during, "OVERTAKEN")?.fill, PINK);

  // Taking it back straight away says nothing (one banner in two seconds); later it does.
  const back = sliding.frame(duel([340_000, 320_000]), shot(steps, 5600));
  assert.ok(!texts(back).includes("YOU LEAD!"));
  sliding.frame(duel([300_000, 320_000]), shot(steps, 6000));
  const lead = sliding.frame(duel([340_000, 320_000]), shot(steps, 7200));
  assert.equal(textAt(lead, "YOU LEAD!")?.fill, GOLD);
  assert.ok(
    !texts(sliding.frame(duel([340_000, 320_000]), shot(steps, 8600))).includes(
      "YOU LEAD!",
    ),
  );
});

test("the slide is from wherever the box is, and survives the clock standing still", () => {
  const feedback = createFeedback();
  const steps = [stream(4), stream(4), stream(4)];
  const places = ([a, b, c]: readonly [number, number, number]) =>
    world([
      rider(0, { place: a }),
      rider(1, { place: b }),
      rider(2, { place: c }),
    ]);
  feedback.observe(places([1, 2, 3]), steps, 1000, 0);
  const third = feedback.riders[2]!;
  assert.equal(rowOf(third, 1000), 2);
  feedback.observe(places([2, 3, 1]), steps, 1100, 0);
  assert.equal(rowOf(third, 1100), 2, "not yet moved");
  const part = rowOf(third, 1100 + SLIDE_MS / 4);
  assert.ok(part > 0 && part < 2);
  // Passed again half way: it turns round from where it is.
  feedback.observe(places([1, 3, 2]), steps, 1100 + SLIDE_MS / 4, 0);
  assert.equal(rowOf(third, 1100 + SLIDE_MS / 4), part);
  assert.ok(rowOf(third, 1100 + SLIDE_MS / 2) > part);
  assert.equal(rowOf(third, 1100 + SLIDE_MS * 2), 1);
  // The same view again changes nothing.
  feedback.observe(places([1, 3, 2]), steps, 1100 + SLIDE_MS / 4, 0);
  assert.equal(rowOf(third, 1100 + SLIDE_MS / 4), part);
});

test("a box flashes in the colour of each judgment, its score rolls up, a miss nudges it and a broken combo drops", () => {
  const steps = stream(8, 90_000);
  const r = rig();
  const panel = layoutFor(1366, 768, 2, 0).panel!;
  const them = (over: Partial<PlayerView>) =>
    world([rider(0, { rating: 500_000 }), rider(1, { place: 2, ...over })]);
  r.frame(them({ rating: 100_000, combo: 9 }), shot(steps, 3000));
  const flashes = (calls: readonly Call[], color: string) =>
    calls.filter(
      (call) =>
        call.op === "fillRect" &&
        call.fill === color &&
        call.width === panel.boxWidth,
    );
  // A Great for the other rider: their box (the second row) flashes green and fades.
  const judged = { rating: 160_000, combo: 10, judged: GREAT, judgedAt: 3010 };
  const flash = flashes(
    r.frame(them(judged), shot(steps, 3016)),
    JUDGMENT_COLORS[GREAT],
  );
  assert.equal(flash.length, 1);
  assert.ok(near(flash[0]!.y, boxY(panel, 1) + panel.boxHeight / 2, 1));
  const fading = flashes(
    r.frame(them(judged), shot(steps, 3116)),
    JUDGMENT_COLORS[GREAT],
  );
  assert.ok(fading[0]!.alpha < flash[0]!.alpha);
  assert.equal(
    flashes(r.frame(them(judged), shot(steps, 3230)), JUDGMENT_COLORS[GREAT])
      .length,
    0,
  );

  // The score rolls rather than jumps.
  const scores = new Set<string>();
  const fresh = rig();
  fresh.frame(them({ rating: 100_000 }), shot(steps, 3000));
  for (let ms = 3016; ms < 4200; ms += 16) {
    const shown = texts(
      fresh.frame(them({ rating: 160_000 }), shot(steps, ms)),
    ).filter((text) => /^\d+\.\d{2}%$/.test(text) && text !== "50.00%");
    for (const text of shown) scores.add(text);
    assert.ok(
      shown.every((text) => parseFloat(text) >= 10 && parseFloat(text) <= 16),
    );
  }
  assert.ok(scores.size > 10 && scores.has("16.00%"));

  // A miss: red flash, the box nudged sideways, the lost combo falling in red.
  const calm = r.frame(them(judged), shot(steps, 4000));
  const missed = {
    rating: 160_000,
    combo: 0,
    judged: MISS,
    judgedAt: 4010,
    counts: [0, 0, 0, 0, 0, 1, 0, 0, 0],
  };
  const hurt = r.frame(them(missed), shot(steps, 4040));
  assert.equal(flashes(hurt, JUDGMENT_COLORS[MISS]).length, 1);
  const nudged = r.frame(them(missed), shot(steps, 4080));
  assert.notEqual(textAt(nudged, "BEA")!.x, textAt(calm, "BEA")!.x);
  assert.equal(textAt(nudged, "ADA")!.x, textAt(calm, "ADA")!.x);
  assert.equal(
    textAt(r.frame(them(missed), shot(steps, 4400)), "BEA")!.x,
    textAt(calm, "BEA")!.x,
    "and back",
  );
  assert.equal(textAt(hurt, "x10")?.fill, RED);
  assert.ok(texts(hurt).includes("x0"));
});

test("an attack runs as a zap from the thrower's box to the victim's, and the victim's box shakes with its name when it lands", () => {
  const steps = stream(8, 90_000);
  const r = rig();
  const panel = layoutFor(1366, 768, 2, 1).panel!;
  const thrown: Effect[] = [[DRUNK, 6200, 15_200, 1]];
  const at = (effects: Effect[], songMs: number) =>
    r.frame(
      world([rider(0, { effects }), rider(1)]),
      shot(steps, songMs, { local: 1 }),
    );
  const zaps = (calls: readonly Call[]) =>
    calls.filter(
      (call) => call.op === "stroke" && call.lighter && call.stroke === PINK,
    );
  assert.equal(zaps(at([], 4990)).length, 0);
  const calls = at(thrown, 5000);
  assert.equal(zaps(calls).length, 1);
  // The line leaves the thrower's row (the second) and ends at the victim's (the first), in the gutter.
  const index = calls.indexOf(zaps(calls)[0]!);
  const path = calls
    .slice(0, index)
    .filter((call) => call.op === "moveTo" || call.op === "lineTo")
    .slice(-4);
  assert.ok(near(path[0]!.y, boxY(panel, 1) + panel.boxHeight / 2));
  assert.ok(near(path[3]!.y, boxY(panel, 0) + panel.boxHeight / 2));
  assert.ok(
    path.every(
      (point) => point.x <= boxX(panel, 0) && point.x >= boxX(panel, 0) - 20,
    ),
  );
  assert.equal(zaps(at(thrown, 5300)).length, 1, "still running");
  assert.equal(zaps(at(thrown, 5600)).length, 0);
  assert.ok(!texts(at(thrown, 5600)).includes("DRUNK!"), "not landed yet");

  // It takes hold: the victim's box shakes and wears the attack's name; no second zap.
  const still = at(thrown, 6190);
  const landed = at(thrown, 6230);
  assert.equal(textAt(landed, "DRUNK!")?.fill, PINK);
  assert.equal(zaps(landed).length, 0);
  const shaking = at(thrown, 6250);
  assert.notEqual(textAt(shaking, "ADA")!.x, textAt(still, "ADA")!.x);
  assert.equal(textAt(shaking, "BEA")!.x, textAt(still, "BEA")!.x);
  assert.ok(!texts(at(thrown, 7100)).includes("DRUNK!"));
  // A device that joins with the attack already on sees neither.
  const late = rig().frame(
    world([rider(0, { effects: thrown }), rider(1)]),
    shot(steps, 6230, { local: 1 }),
  );
  assert.equal(zaps(late).length, 0);
  assert.ok(!texts(late).includes("DRUNK!"));
});

test("on a portrait phone the board is a strip of compact boxes above the field", () => {
  const steps = stream(8, 30_000);
  const r = rig(360, 640, 3);
  assert.deepEqual(
    [r.canvas.width, r.canvas.height],
    [1080, 1920],
    "device pixels",
  );
  const calls = r.frame(
    world([rider(0, { rating: 9 }), rider(1), rider(2), rider(3), rider(4)]),
    shot(steps, 1000, { inset: 120 }),
  );
  const layout = layoutFor(1080, 1920, 5, 0, 120, 3);
  assert.equal(layout.panel?.strip, true);
  const field = fieldOf(layout, 0);
  for (const place of ["1ST", "2ND", "3RD", "4TH", "5TH"]) {
    const inStrip = calls.filter(
      (call) =>
        call.op === "fillText" && call.what === place && call.y < field.top,
    );
    assert.equal(inStrip.length, 1, place);
  }
  // Nothing is drawn under the touch buttons.
  const floor = 1920 - 120 * 3;
  for (const call of calls)
    if (call.op === "drawImage" && call.what.startsWith("receptor"))
      assert.ok(call.y + call.height / 2 <= floor);
  assert.ok(
    calls
      .filter((call) => call.op === "fillText")
      .every((call) => call.y <= floor),
  );
});
