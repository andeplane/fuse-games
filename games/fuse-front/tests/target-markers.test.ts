import test from "node:test";
import assert from "node:assert/strict";
import { Matrix4, Vector3 } from "three";
import {
  createWorld,
  TILE,
  viewOf,
  type HeroView,
} from "../src/engine/index.js";
import { TargetPulse } from "../src/render/renderer.js";
import { appendTargetMarkers } from "../src/render3d/field-markers.js";
import { Batch } from "../src/render3d/instances.js";
import { heightField } from "../src/render3d/terrain.js";
import { tiny } from "./fixtures/maps.js";

function marker(batch: Batch, index: number) {
  const matrix = new Matrix4().fromArray(batch.matrices, index * 16);
  const { x, z } = new Vector3().setFromMatrixPosition(matrix);
  return [x, z];
}

const red = [1, 0, 0],
  green = [0, 1, 0],
  white = [1, 1, 1];
const colors = {
  target: white,
  route: { move: green, attackMove: red, attack: red, cast: white },
};

function scene() {
  const map = tiny();
  const world = viewOf(map, createWorld(map, [0, 1], 1));
  const [hero, opponent] = world.heroes;
  const heroNow: HeroView = {
    ...hero!,
    x: 3 * TILE,
    y: 2 * TILE,
    route: [
      { kind: "move", x: 4 * TILE, y: 2 * TILE, current: true, slot: -1 },
      {
        kind: "attackMove",
        x: 4 * TILE,
        y: 4 * TILE,
        current: false,
        slot: -1,
      },
    ],
    target: { of: "hero", id: 1, x: 8 * TILE, y: 4 * TILE, chosen: true },
  };
  const target = { ...opponent!, x: 8 * TILE, y: 4 * TILE };
  return {
    world: { ...world, heroes: [heroNow, target] },
    field: heightField(world),
    now: 0,
    t: 0.5,
    self: 0,
    overlay: {
      range: 2 * TILE,
      area: TILE,
      cursor: { x: 3 * TILE, y: 3 * TILE },
      marks: [{ x: 5 * TILE, y: 4 * TILE }],
    },
    targetPulse: new TargetPulse(),
    unitsBefore: new Map(),
    heroesBefore: new Map([
      [0, { ...heroNow, x: TILE }],
      [1, { ...target, x: 6 * TILE }],
    ]),
  };
}

test("queued legs join the rendered hero, route and interpolated target", () => {
  const frame = scene();
  const batches = {
    ring: new Batch(),
    aimRing: new Batch(),
    aimLine: new Batch(),
  };
  appendTargetMarkers(frame, batches, colors);
  const { ring, aimLine, aimRing } = batches;
  assert.equal(ring.count, 2);
  assert.deepEqual(marker(ring, 0), [4, 2]);
  assert.deepEqual(marker(ring, 1), [4, 4]);
  assert.equal(aimLine.count, 3);
  assert.deepEqual(marker(aimLine, 0), [3, 2], "hero to first waypoint");
  assert.deepEqual(marker(aimLine, 1), [4, 3], "first waypoint to second");
  assert.deepEqual(marker(aimLine, 2), [4.5, 3], "hero to tracked enemy");
  assert.equal(aimRing.count, 6);
  assert.deepEqual(
    Array.from({ length: aimRing.count }, (_, i) => marker(aimRing, i)),
    [
      [4, 4],
      [2, 2],
      [3, 3],
      [5, 4],
      [7, 4],
      [7, 4],
    ],
  );
});

test("a spectator has no route, aim or enemy marks", () => {
  const batches = {
    ring: new Batch(),
    aimRing: new Batch(),
    aimLine: new Batch(),
  };
  appendTargetMarkers({ ...scene(), self: -1 }, batches, colors);
  for (const batch of Object.values(batches)) assert.equal(batch.count, 0);
});
