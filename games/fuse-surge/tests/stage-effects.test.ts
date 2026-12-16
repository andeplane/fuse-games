import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { toView } from "../src/engine/index.js";
import { lookOf } from "../src/render/looks.js";
import { laneColor, laneLight } from "../src/render/palette.js";
import { laneZ, UNIT } from "../src/render/stage-kit.js";
import { buildRider } from "../src/render/three/actors.js";
import { release } from "../src/render/three/kit.js";
import { createSparks } from "../src/render/three/sparks.js";
import { createCamera } from "../src/render/three/stage-camera.js";
import { react } from "../src/render/three/stage-effects.js";
import { buildWarden } from "../src/render/three/warden.js";
import { playing } from "./fixtures/world.js";

const theme = lookOf("reactor").theme!;
type Burst = Parameters<ReturnType<typeof createSparks>["burst"]>[0];

// Build the real actors. The reactions can be checked in scene coordinates
// before rendering to a WebGL context.
function cast(t: TestContext) {
  const view = toView(playing({ boss: true }, ["a", "b", "c"]));
  const riders = view.riders.map(({ slot }) => buildRider(slot, theme));
  const warden = buildWarden(theme);
  const bursts: Burst[] = [];
  const bumps: number[] = [];
  t.after(() => {
    for (const rider of riders) release(rider.root);
    release(warden.group);
  });
  const effects = {
    riders,
    theme,
    warden,
    burst: (burst: Burst) => bursts.push(burst),
    bump: (force: number) => bumps.push(force),
  };
  return { view, effects, bursts, bumps };
}

test("a second jump puffs at the airborne rider's feet and a landing returns to the deck", (t) => {
  const { view, effects, bursts, bumps } = cast(t);
  const rider = effects.riders[2]!;
  const airborne = view.riders[2]!;
  airborne.y = 103;
  airborne.air = true;
  react([{ kind: "jump", slot: 2 }], view, effects);
  assert.ok(rider.squash < 0);
  assert.equal(bursts.length, 0);
  react([{ kind: "double", slot: 2 }], view, effects);
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0]!.x, airborne.x * UNIT);
  assert.equal(bursts[0]!.y, airborne.y * UNIT);
  assert.equal(bursts[0]!.z, laneZ(2, 3));
  assert.ok(bursts[0]!.lift! < 0);
  airborne.y = 0;
  airborne.air = false;
  react([{ kind: "land", slot: 2 }], view, effects);
  assert.ok(rider.squash > 0);
  assert.equal(effects.riders[0]!.squash, 0);
  assert.equal(bursts.length, 2);
  assert.ok(bursts[1]!.y < 0.1 && bursts[1]!.lift! > 0);
  assert.deepEqual(bumps, []);
});

test("knockout hits shake harder and light only the struck rider", (t) => {
  const { view, effects, bursts, bumps } = cast(t);
  const { x, y } = view.riders[1]!;
  for (const out of [false, true]) {
    react([{ kind: "hit", slot: 1, x, y, out }], view, effects);
  }
  assert.deepEqual(
    effects.riders.map((r) => r.flash),
    [0, 1, 0],
  );
  assert.equal(bumps.length, 2);
  assert.ok(bumps[1]! > bumps[0]! && bumps[0]! > 0);
  assert.equal(bursts.length, 4);
  assert.ok(bursts.every((b) => b.z === laneZ(1, 3)));
  assert.equal(bursts[1]!.color, laneColor(1));
  react([{ kind: "recover", slot: 0 }], view, effects);
  assert.equal(bursts.at(-1)?.color, theme.flip);
  assert.equal(bursts.at(-1)?.z, laneZ(0, 3));
  assert.equal(bumps.length, 2);
});

test("a volley advances both hands, strikes only targeted lanes and settles", (t) => {
  const { view, effects, bursts } = cast(t);
  const { warden } = effects;
  warden.show(true, 0, 0);
  const hands = warden.group.children.filter((obj) => obj.position.z !== 0);
  assert.equal(hands.length, 2);
  const idle = hands.map((hand) => hand.position.x);
  react([{ kind: "volley", lanes: [2, 0] }], view, effects);
  warden.show(true, 0, 0);
  assert.ok(hands.every((hand, index) => hand.position.x < idle[index]!));
  assert.deepEqual(
    bursts.map((b) => b.z),
    [laneZ(2, 3), laneZ(0, 3)],
  );
  assert.ok(bursts.every((b) => b.color === theme.danger));
  warden.show(true, 500, 500);
  assert.deepEqual(
    hands.map((hand) => hand.position.x),
    idle,
  );
  warden.show(false, 501, 1);
  assert.equal(warden.group.visible, false);
});

test("a tied round cheers both winners but only the match end launches fireworks", (t) => {
  const { view, effects, bursts } = cast(t);
  const winners = [2, 0];
  react([{ kind: "round", reason: "time", winners }], view, effects);
  assert.deepEqual(
    effects.riders.map((r) => r.cheer),
    [1, 0, 1],
  );
  assert.equal(bursts.length, 0);
  react([{ kind: "over", winners }], view, effects);
  assert.deepEqual(
    bursts.map((b) => b.color),
    winners.flatMap((slot) => [laneColor(slot), laneLight(slot)]),
  );
  assert.deepEqual(
    bursts.map((b) => b.z),
    winners.flatMap((slot) => [laneZ(slot, 3), laneZ(slot, 3)]),
  );
});

test("a spark advances under gravity, sends its final zero scale once and stops updating", (t) => {
  const scene = new THREE.Scene();
  t.after(() => release(scene));
  const sparks = createSparks(() => 0.5);
  sparks.build(scene, theme);
  const cloud = scene.children.find(
    (child) => child instanceof THREE.InstancedMesh,
  );
  assert.ok(cloud instanceof THREE.InstancedMesh);
  const matrix = new THREE.Matrix4();
  sparks.burst({
    x: 1,
    y: 2,
    z: 3,
    speed: 0,
    count: 1,
    color: "#ffffff",
    gravity: 5,
  });
  sparks.update(100);
  cloud.getMatrixAt(0, matrix);
  const position = new THREE.Vector3().setFromMatrixPosition(matrix);
  assert.equal(position.x, 1);
  assert.equal(position.z, 3);
  assert.ok(Math.abs(position.y - 1.95) < 1e-6);
  assert.ok(matrix.getMaxScaleOnAxis() > 0);
  const moving = cloud.instanceMatrix.version;
  sparks.update(600);
  cloud.getMatrixAt(0, matrix);
  assert.equal(matrix.getMaxScaleOnAxis(), 0);
  const settled = cloud.instanceMatrix.version;
  assert.ok(settled > moving);
  sparks.update(100);
  assert.equal(cloud.instanceMatrix.version, settled);
});

test("a hit shakes a moving camera briefly, never the reduced motion camera", () => {
  for (const calm of [true, false]) {
    const rig = createCamera(true, { calm, random: () => 0.75 });
    rig.fitCamera({ w: 1280, h: 720 });
    rig.aimCamera({ nowMs: 0, dtMs: 0 });
    const settled = rig.camera.position.clone();
    rig.bump(0.2);
    rig.aimCamera({ nowMs: 0, dtMs: 0 });
    assert.equal(rig.camera.position.equals(settled), calm);
    rig.aimCamera({ nowMs: 0, dtMs: 500 });
    assert.ok(rig.camera.position.equals(settled));
  }
});
