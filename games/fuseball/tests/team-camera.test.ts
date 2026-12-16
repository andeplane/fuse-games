import test from "node:test";
import assert from "node:assert/strict";
import { MAPS, TEAM_MAPS, createWorld, toView } from "../src/engine/index.js";
import { SUB } from "../src/engine/math.js";
import { MIN_RIDER_CSS, cameraFor } from "../src/render/scene.js";
import { blend } from "../src/render/interpolate.js";
import { cues } from "../src/render/effects.js";
import { ids, playing } from "./fixtures/teams.js";
test("the camera shows a duel as it always was, a team arena whole where it reads, and follows on a phone", () => {
  const duel = toView(createWorld("gridlock", ids(2)));
  assert.deepEqual(cameraFor(MAPS.gridlock, duel, 0, 0.5), {
    x: 320,
    y: 180,
    zoom: 1,
  });
  const map = TEAM_MAPS.mainframe,
    seen = toView(playing(6)),
    whole = { x: 480, y: 270, zoom: 640 / 960 };
  // A desktop or a TV: riders stay big enough at the whole arena.
  assert.deepEqual(cameraFor(map, seen, 0, 2), whole);
  assert.ok(18 * whole.zoom * 2 >= MIN_RIDER_CSS);
  // Nobody to follow: a watcher or the shared screen sees it all, however small.
  assert.deepEqual(cameraFor(map, seen, -1, 0.5), whole);
  // A phone: closer, on this device's rider and the ball, and never past the arena's edge.
  for (const local of [0, 1, 4, 5]) {
    const near = structuredClone(seen),
      me = near.riders[local]!;
    near.ball.x = me.x + (local % 2 === 0 ? 120 : -120);
    near.ball.y = me.y - 90;
    const eye = cameraFor(map, near, local, 1);
    assert.ok(eye.zoom > whole.zoom && eye.zoom <= 1, `rider ${local}: closer`);
    const halfW = 320 / eye.zoom,
      halfH = 180 / eye.zoom;
    assert.ok(eye.x - halfW >= 0 && eye.x + halfW <= map.w, "inside, sideways");
    assert.ok(
      eye.y - halfH >= 0 && eye.y + halfH <= map.h,
      "inside, up and down",
    );
    for (const body of [me, near.ball]) {
      assert.ok(Math.abs(body.x - eye.x) < halfW, `rider ${local}: in frame`);
      assert.ok(Math.abs(body.y - eye.y) < halfH, `rider ${local}: in frame`);
    }
  }
  // Far apart, the view opens up to keep both in frame, as far as the whole arena.
  const apart = structuredClone(seen);
  apart.riders[0].x = 40;
  apart.ball.x = 920;
  assert.equal(cameraFor(map, apart, 0, 1).zoom, whole.zoom);
});

test("views of a team match blend and cue rider by rider", () => {
  const world = playing(4);
  const older = toView(world);
  world.riders[2]!.x += 10 * SUB;
  world.riders[3]!.jumps++;
  world.bubbles[3]!.active = true;
  world.bubbles[3]!.seq++;
  world.step++;
  const newer = toView(world);
  const mid = blend(older, newer, 0.5);
  assert.equal(mid.riders.length, 4);
  assert.equal(mid.riders[2]!.x, older.riders[2]!.x + 5);
  assert.deepEqual(
    cues(older, newer).map((cue) => [
      cue.kind,
      "index" in cue ? cue.index : "slot" in cue ? cue.slot : -1,
    ]),
    [
      ["jump", 1],
      ["bubble", 3],
    ],
  );
  // A view of another size of match is not blended with this one.
  const duel = toView(createWorld("mainframe", ids(2)));
  assert.equal(blend(duel, newer, 0.5), newer);
  assert.deepEqual(cues(duel, newer), []);
});

test("the follow camera stays on the rider when the ball is nearer across a seam", () => {
  const map = TEAM_MAPS.backbone,
    seen = toView(playing(4, "backbone"));
  seen.riders[0]!.x = 20;
  seen.riders[0]!.y = 270;
  seen.ball.x = map.w - 20;
  seen.ball.y = 270;
  seen.ball.live = true;
  assert.equal(cameraFor(map, seen, 0, 0.5).zoom, 1);
});
