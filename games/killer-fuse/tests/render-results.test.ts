import test from "node:test";
import assert from "node:assert/strict";
import { textWidth } from "../src/render/font.js";
import {
  hexHalfWidth,
  IRIS_RADIUS,
  irisRadius,
  victoryFocus,
  victoryLines,
} from "../src/render/round-ending.js";
import {
  HIGHLIGHT_COLOR,
  HIGHLIGHT_RIM,
  outlineOf,
  RIM,
  IRIS_SECONDS,
} from "../src/render/hud-model.js";
import { teamName } from "../src/render/manifest.js";
import { openingView, SIZES, withUnit } from "./render-kit.js";

test("the ending closes on what decided the round", () => {
  const base = openingView();
  const middle = { x: 240, y: 135 };
  assert.deepEqual(victoryFocus(base, SIZES), middle, "nobody has won");
  const won = (
    team: number,
    kind: "military" | "economy" | "snail",
    timeUp = false,
  ) => ({ ...base, winner: { team, kind }, timeUp });
  const loser = base.units.find(
    (unit) => unit.kind === "queen" && unit.team === 0,
  );
  assert.ok(loser);
  const fallen = withUnit(won(1, "military"), loser.slot, { x: 77, y: 99 });
  assert.deepEqual(victoryFocus(fallen, SIZES), {
    x: 77,
    y: 99 - SIZES.queen / 2,
  });
  assert.deepEqual(
    victoryFocus(fallen, SIZES, { x: 300, y: 40 }),
    { x: 300, y: 40 },
    "where she died, not where the engine has put her since",
  );
  assert.deepEqual(
    victoryFocus(won(0, "snail"), SIZES, { x: 300, y: 40 }),
    { x: base.snail.x, y: base.snail.y - SIZES.snail / 2 },
    "an old death does not move a snail win",
  );
  const queenless = { ...won(1, "military"), units: [] };
  assert.deepEqual(victoryFocus(queenless, SIZES), middle);
  assert.deepEqual(victoryFocus(won(0, "snail"), SIZES), {
    x: base.snail.x,
    y: base.snail.y - SIZES.snail / 2,
  });
  const holes = base.hives[1] ?? [];
  assert.ok(holes.length > 0);
  const hive = victoryFocus(won(1, "economy"), SIZES);
  assert.ok(hive.x >= Math.min(...holes.map((hole) => hole.x)));
  assert.ok(hive.x <= Math.max(...holes.map((hole) => hole.x)));
  assert.ok(hive.y >= Math.min(...holes.map((hole) => hole.y)));
  assert.ok(hive.y <= Math.max(...holes.map((hole) => hole.y)));
  assert.deepEqual(
    victoryFocus({ ...won(1, "economy"), hives: [] }, SIZES),
    middle,
  );
  const clock = withUnit(won(0, "economy", true), loser.slot, { x: 50, y: 60 });
  assert.deepEqual(
    victoryFocus(clock, SIZES),
    { x: 50, y: 60 - SIZES.queen / 2 },
    "the clock's winner is shown by her Queen",
  );
});

test("the iris is a hexagon that closes and stays on screen with its words", () => {
  assert.ok(irisRadius(0) > 600, "open: the whole picture shows");
  assert.equal(irisRadius(IRIS_SECONDS), IRIS_RADIUS);
  assert.equal(irisRadius(99), IRIS_RADIUS);
  assert.equal(irisRadius(-1), irisRadius(0));
  assert.ok(irisRadius(0.2) > irisRadius(0.5));
  assert.equal(hexHalfWidth(40, 0), 40);
  const reach = (40 * Math.sqrt(3)) / 2;
  assert.ok(Math.abs(hexHalfWidth(40, reach) - 20) < 1e-9, "the flat top");
  assert.equal(hexHalfWidth(40, -reach - 0.01), 0);
  assert.equal(hexHalfWidth(40, 10), hexHalfWidth(40, -10));
});

test("the ending says who won and how", () => {
  assert.deepEqual(victoryLines({ team: 0, kind: "military" }, false), {
    title: `${teamName(0).toUpperCase()} WINS!`,
    kind: "MILITARY VICTORY",
  });
  assert.equal(
    victoryLines({ team: 1, kind: "snail" }, false).kind,
    "SNAIL VICTORY",
  );
  assert.equal(
    victoryLines({ team: 1, kind: "economy" }, true).kind,
    "TIME UP",
  );
  for (const line of Object.values(
    victoryLines({ team: 1, kind: "economy" }, false),
  ))
    assert.ok(textWidth(line, "big") > line.length * 5, `${line} can be drawn`);
});

test("only the local player's living unit is outlined, and only while asked", () => {
  const view = openingView();
  const mine = view.units[2];
  const other = view.units[3];
  assert.ok(mine && other);
  assert.deepEqual(outlineOf(mine, 2, true), {
    color: HIGHLIGHT_COLOR,
    offsets: HIGHLIGHT_RIM,
  });
  assert.equal(outlineOf(mine, 2, false), null);
  assert.equal(outlineOf(other, 2, true), null);
  assert.equal(outlineOf(mine, -1, true), null, "a spectator has no unit");
  assert.equal(outlineOf({ ...mine, dead: true }, 2, true), null);
  assert.equal(outlineOf({ ...mine, eaten: true }, 2, true), null);
  assert.equal(RIM.length, 4);
  assert.equal(HIGHLIGHT_RIM.length, 20, "two pixels out, corners rounded");
  assert.ok(HIGHLIGHT_RIM.every(([dx, dy]) => dx !== 0 || dy !== 0));
  assert.ok(
    RIM.every((step) => HIGHLIGHT_RIM.some((o) => `${o}` === `${step}`)),
  );
});
