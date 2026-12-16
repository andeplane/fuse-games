import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  PHONE_PLAY_GAME_IDS,
  PHONE_PLAY_RECIPES,
  PHONE_PLAY_SURFACES,
} from "../scripts/lib/phone-play-cases.js";
import {
  measurePlay,
  type PlayGeometry,
} from "../scripts/lib/phone-play-geometry.js";

const viewport = { width: 390, height: 844 };
const expected = { viewport, groups: [".pad", ".action"], phone: true };
const field = {
  field: true,
  board: false,
  visible: true,
  isIntersecting: true,
  bounds: { x: 0, y: 0, ...viewport },
  intersection: viewport,
  label: "",
  groups: [],
};
const button = {
  ...field,
  field: false,
  label: "Jump",
  groups: [".action"],
  bounds: { x: 20, y: 40, width: 44, height: 44 },
  intersection: { width: 44, height: 44 },
};

function scene(...elements: PlayGeometry["elements"]): PlayGeometry {
  return { viewport, scroll: { x: 0, y: 0, ...viewport }, elements };
}

test("phone coverage uses signed edges, actual clipping, and a one-pixel tolerance", () => {
  const geometry = scene(field, button);
  assert.equal(measurePlay(geometry, expected).cover, 1);
  fieldFitAt(-1, true);
  fieldFitAt(2, false);
  fieldFitAt(-2, false);
  function fieldFitAt(x: number, fits: boolean) {
    const shifted = { ...field, bounds: { ...field.bounds, x } };
    assert.equal(measurePlay(scene(shifted), expected).fieldFits, fits);
  }
  const clipped = { ...button, intersection: { width: 42, height: 44 } };
  const measure = measurePlay(scene(field, clipped), expected);
  assert.deepEqual(measure.clippedControls, ["Jump"]);
  assert.deepEqual(measure.missingControls, [".pad"]);
  assert.equal(measure.smallTouchTargets, undefined);
});

test("boards must be visible and distinct from primary controls", () => {
  const board = {
    ...button,
    board: true,
    label: "Board",
    isIntersecting: false,
  };
  const withBoard = { ...expected, boardSelector: ".board" };
  assert.equal(measurePlay(scene(field), withBoard).boardFits, false);
  const measure = measurePlay(scene(field, board), withBoard);
  assert.equal(measure.boardFits, false);
  assert.equal(measure.controlsObserved, 0);
  assert.deepEqual(measure.missingControls, expected.groups);
  assert.ok(
    measurePlay(scene(field, { ...board, isIntersecting: true }), withBoard)
      .boardFits,
  );
});

test("ignore zero-sized controls and report undersized touch targets only on phones", () => {
  const small = { ...button, bounds: { ...button.bounds, width: 43.8 } };
  const empty = {
    ...button,
    bounds: { ...button.bounds, width: 0 },
    groups: [".pad"],
  };
  const geometry = scene(field, small, empty);
  geometry.scroll.height += 2;
  const measure = measurePlay(geometry, expected);
  assert.equal(measure.scrolls, true);
  assert.equal(measure.controlsObserved, 1);
  assert.deepEqual(measure.missingControls, [".pad"]);
  assert.deepEqual(measure.smallTouchTargets, ["Jump (43×44)"]);
  assert.equal(
    measurePlay(geometry, { ...expected, phone: false }).smallTouchTargets,
    undefined,
  );
});

test("each registered browser game has a phone gameplay recipe and real field selector", () => {
  const registered = [...PHONE_PLAY_GAME_IDS].sort();
  assert.deepEqual(Object.keys(PHONE_PLAY_RECIPES).sort(), registered);
  assert.deepEqual(Object.keys(PHONE_PLAY_SURFACES).sort(), registered);

  for (const id of registered) {
    assert.equal(typeof PHONE_PLAY_RECIPES[id], "function", id);
    assert.ok(PHONE_PLAY_SURFACES[id]?.field.trim(), id);
  }
});

test("registered browser games opt into viewport coverage and safe-area insets", async () => {
  const missing: string[] = [];
  for (const id of PHONE_PLAY_GAME_IDS) {
    const markup = await readFile(
      new URL(`../games/${id}/index.html`, import.meta.url),
      "utf8",
    );
    const viewport = markup
      .match(/<meta\s+[^>]+>/gi)
      ?.find((tag) => /\bname\s*=\s*["']viewport["']/i.test(tag));
    const content = viewport?.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
    if (
      !content
        ?.split(",")
        .some((part) => /^\s*viewport-fit\s*=\s*cover\s*$/i.test(part))
    )
      missing.push(id);
  }
  assert.deepEqual(missing, []);
});
