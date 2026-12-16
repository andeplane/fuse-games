import assert from "node:assert/strict";
import test from "node:test";
import { toView } from "../src/engine/view.js";
import { createWorld } from "../src/engine/world.js";
import { Effects } from "../src/render/effects.js";
import { createJelly } from "../src/render/jelly.js";

function feedback(calm = false) {
  const random = () => 0.5;
  return new Effects(random, createJelly(random), calm);
}

function draw(effects: Effects) {
  const circles: number[] = [];
  const particles: number[] = [];
  const canvas = {
    globalCompositeOperation: "source-over",
    beginPath() {},
    stroke() {},
    arc(x: number) {
      circles.push(x);
    },
    fillRect(x: number) {
      particles.push(x);
    },
  };
  effects.draw(canvas as unknown as CanvasRenderingContext2D);
  assert.equal(canvas.globalCompositeOperation, "source-over");
  return { circles, particles };
}

const sides = ["Ada", "Bo"];
test("a hard return flashes the hitting side and the ring fades before its particles", () => {
  const view = toView(createWorld(sides, "rally", 7));
  const effects = feedback();
  effects.react(
    [{ kind: "hit", slot: 1, side: 1, x: 660, y: 212, speed: 9, touches: 1 }],
    view,
    10,
    sides,
    800,
  );
  assert.deepEqual(effects.flashes, [0, 1]);
  assert.deepEqual(draw(effects).circles, [660]);
  assert.equal(effects.shake, 5);
  effects.advance(0.3);
  const { circles, particles } = draw(effects);
  assert.equal(circles.length, 0);
  assert.equal(particles.length, 10);
  assert.ok(effects.flashes[1] > 0 && effects.flashes[1] < 1);
  effects.advance(0.5);
  assert.deepEqual(draw(effects), { circles: [], particles: [] });
});

test("a classic side out and a match point remain distinct with screen shake disabled", () => {
  const effects = feedback(true);
  const view = toView(createWorld(sides, "classic", 91));
  effects.react(
    [{ kind: "point", loser: 1, scored: false, matchPoint: -1 }],
    view,
    100,
    sides,
    800,
  );
  assert.equal(effects.banner?.text, "SIDE OUT");
  assert.equal(effects.banner?.sub, "ADA SERVES");
  effects.react(
    [{ kind: "point", loser: 1, scored: true, matchPoint: 0 }],
    view,
    200,
    sides,
    800,
  );
  assert.equal(effects.banner?.text, "POINT ADA");
  assert.equal(effects.banner?.sub, "MATCH POINT");
  assert.equal(effects.shake, 0);
  assert.equal(draw(effects).circles.length, 2);
  effects.clear();
  assert.deepEqual(draw(effects), { circles: [], particles: [] });
});

test("king-of-the-court rotation and the final banner use all three team names and scores", () => {
  const view = toView(
    createWorld(["a", "b", "c", "d", "e", "f"], "rally", 123, "2v2v2"),
  );
  const effects = feedback();
  const names = ["Cyan", "Pink", "Lime"];
  effects.react(
    [{ kind: "point", loser: 0, scored: false, matchPoint: -1 }],
    view,
    10,
    names,
    1400,
  );
  assert.equal(effects.banner?.text, "PINK TAKE THE CROWN");
  assert.equal(effects.banner?.sub, "CYAN OUT · LIME IN");
  view.points = [5, 11, 9];
  view.winner = 1;
  effects.react([{ kind: "over", winner: 1 }], view, 20, names, 1400);
  assert.equal(effects.banner?.text, "PINK WINS!");
  assert.equal(effects.banner?.sub, "5 – 11 – 9");
  assert.equal(effects.banner?.at, 20);
});
