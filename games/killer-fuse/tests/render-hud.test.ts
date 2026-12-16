import test from "node:test";
import assert from "node:assert/strict";
import { MAPS, MAP_IDS } from "../src/engine/index.js";
import { FONTS, layoutText, textWidth } from "../src/render/font.js";
import {
  BOT_TAG_FADE,
  BOT_TAG_STEPS,
  SNAIL_NEAR,
  botTagAlpha,
  dangerOf,
  eggStates,
  hiveAnchor,
  hiveSheet,
  respawnCount,
  snailThreat,
  tagOf,
} from "../src/render/hud-model.js";
import { manifest, openingView } from "./render-kit.js";

test("the snail's progress and each team's danger come from the view", () => {
  const view = openingView();
  const { start, goals } = view.map.snail;
  const at = (x: number, rider = 2) => ({
    ...view,
    snail: { ...view.snail, x, rider },
  });
  assert.equal(snailThreat(view, 0), 0);
  assert.equal(snailThreat(at(goals[1]), 1), 1);
  assert.equal(
    snailThreat(at(goals[1]), 0),
    0,
    "going the other way is no threat",
  );
  assert.equal(snailThreat(at((start + goals[0]) / 2), 0), 0.5);
  assert.equal(
    snailThreat(
      {
        ...view,
        map: {
          ...view.map,
          snail: { ...view.map.snail, goals: [start, start] },
        },
      },
      0,
    ),
    0,
  );

  assert.equal(dangerOf(view).any, false);
  const lastEgg = dangerOf({ ...view, eggs: [1, 3] });
  assert.deepEqual(lastEgg.lastEgg, [true, false]);
  assert.equal(lastEgg.any, true);
  const holes = view.hives[1]?.length ?? 0;
  assert.deepEqual(dangerOf({ ...view, berries: [0, holes - 1] }).lastBerry, [
    false,
    true,
  ]);
  const near = goals[1] - (goals[1] - start) * (1 - SNAIL_NEAR) + 1;
  assert.deepEqual(dangerOf(at(near)).snailNear, [false, true]);
  assert.deepEqual(
    dangerOf(at(near, -1)).snailNear,
    [false, false],
    "nobody riding",
  );
  assert.deepEqual(
    dangerOf(at(near, -1)).snailClose,
    [false, true],
    "the strip warns whether or not it is ridden",
  );
  assert.deepEqual(dangerOf(at(near - 2)).snailClose, [false, false]);
  assert.deepEqual(dangerOf(at(goals[0])).snailClose, [true, false]);
  const over = dangerOf({
    ...at(near),
    eggs: [0, 3],
    winner: { team: 1, kind: "military" },
  });
  assert.equal(over.any, false, "nothing pulses once the round is won");
  assert.deepEqual(dangerOf({ ...view, hives: [[], []] }).lastBerry, [
    false,
    false,
  ]);
});

test("a hive wall is fitted to the engine's holes only when its layout is the map's", () => {
  const holes = MAPS[1].holes[0];
  const first = holes[0];
  assert.ok(first);
  const offsets = holes.map((hole): [number, number] => [
    hole.x - first.x + 3,
    hole.y - first.y - 4,
  ]);
  assert.deepEqual(hiveAnchor(holes, { holes: offsets }), {
    x: first.x - 3,
    y: first.y + 4,
  });
  const moved = offsets.map(([x, y], index): [number, number] => [
    x,
    index === 5 ? y + 1 : y,
  ]);
  assert.equal(hiveAnchor(holes, { holes: moved }), null, "one hole elsewhere");
  assert.equal(hiveAnchor(holes, { holes: offsets.slice(1) }), null);
  assert.equal(hiveAnchor([], { holes: offsets }), null, "a map with no holes");
  assert.equal(hiveAnchor(holes, { holes: [] }), null, "art with no holes");
  // Whatever the art's layout, each map has a wall to stand on its wall rectangle.
  const art = manifest();
  for (const id of MAP_IDS)
    for (const team of [0, 1])
      assert.ok(hiveSheet(MAPS[id].name, team, (name) => name in art.assets));
});

test("a map's hive wall is found by the map's name, else the one wall for all", () => {
  const has = (ids: string[]) => (id: string) => ids.includes(id);
  assert.equal(
    hiveSheet("Day", 0, has(["hive-day-cyan", "hive-cyan"])),
    "hive-day-cyan",
  );
  assert.equal(hiveSheet("Dusk", 1, has(["hive-pink"])), "hive-pink");
  assert.equal(hiveSheet("Night", 1, has([])), undefined);
});

test("spare eggs are whole until used, and the next one hatches the Queen", () => {
  const spares = (...present: boolean[]) =>
    present.map((value) => ({ present: value }));
  assert.deepEqual(eggStates(spares(true, true), false), ["full", "full"]);
  assert.deepEqual(
    eggStates(spares(true, true), true),
    ["cracked", "full"],
    "she is in it",
  );
  assert.deepEqual(eggStates(spares(false, true), false), ["broken", "full"]);
  assert.deepEqual(eggStates(spares(false, true), true), ["broken", "cracked"]);
  assert.deepEqual(eggStates(spares(false, false), true), ["broken", "broken"]);
  assert.deepEqual(eggStates([], true), []);
});

test("a bot's tag shows for the opening seconds and fades away", () => {
  assert.equal(botTagAlpha(0), 0.5);
  assert.equal(botTagAlpha(-5), 0.5);
  assert.equal(botTagAlpha(BOT_TAG_STEPS - BOT_TAG_FADE), 0.5);
  assert.equal(botTagAlpha(BOT_TAG_STEPS - BOT_TAG_FADE / 2), 0.25);
  assert.equal(botTagAlpha(BOT_TAG_STEPS), 0);
  assert.equal(botTagAlpha(BOT_TAG_STEPS + 100), 0);
});

test("a tag is the name in capitals, cut to fit, or BOT", () => {
  assert.equal(tagOf("Anders", false), "ANDERS");
  assert.equal(tagOf("  the long name  ", false), "THE LONG");
  assert.equal(tagOf("søren ☃", true), "SREN");
  assert.equal(tagOf("", true), "BOT");
  assert.equal(tagOf(undefined, true), "BOT");
  assert.equal(tagOf("☃☃", false), "");
  assert.equal(respawnCount(0, 3), 3);
  assert.equal(respawnCount(0.5, 3), 2);
  assert.equal(respawnCount(1, 3), 1, "never zero");
  assert.equal(respawnCount(-2, 3), 3);
});

test("text is laid out as lit pixels a glyph apart", () => {
  assert.equal(textWidth(""), 0);
  assert.equal(textWidth("BOT"), 11);
  assert.equal(textWidth("12", "big"), 11);
  const one = layoutText("I");
  assert.equal(one.length, 9);
  assert.ok(
    one.every(
      (pixel) => pixel.x < FONTS.small.width && pixel.y < FONTS.small.height,
    ),
  );
  const two = layoutText("I I");
  assert.equal(two.length, 18);
  assert.equal(Math.max(...two.map((pixel) => pixel.x)), 10);
  assert.deepEqual(layoutText("~"), [], "a character the font lacks is a gap");
  const big = layoutText("8", "big");
  assert.equal(Math.max(...big.map((pixel) => pixel.y)), FONTS.big.height - 1);
  for (const font of [FONTS.small, FONTS.big])
    for (const [char, rows] of Object.entries(font.glyphs)) {
      assert.equal(rows.length, font.height, char);
      assert.ok(
        rows.every((row) => row.length === font.width),
        char,
      );
    }
});
