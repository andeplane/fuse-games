import type { WorldView } from "../engine/view.js";
import { DOCKS_PX, VIEW_W, VIEW_H } from "../engine/view-kit.js";
import { createBackdrop, drawDocks } from "./backdrop.js";
import {
  createSprites,
  type MakeSurface,
  type Paint,
  type Surface,
} from "./sprites.js";
import { createTrainPainter } from "./train-painter.js";
import { createYardEffects } from "./yard-effects.js";
export { effectKey } from "./yard-effects.js";
/**
 * Draws one frame of a round onto a 960×540 logical canvas. Everything here is cosmetic: steam, sparks, pop-ups and
 * the wagons that fly into a dock live in this closure and are rebuilt from the frames; nothing feeds back into the
 * simulation. Effects are spawned once per effect, keyed by what happened, so a rollback that replays or renumbers
 * one does not draw it twice.
 */
export interface SceneInput {
  gutterX?: number;
  gutterY?: number;
  world: WorldView;
  /** This device's train id, if it drives one. */
  me: string;
  /** What to write over each locomotive, by id. */
  labels: ReadonlyMap<string, string>;
  /** Wall time in milliseconds, for animation. */
  now: number;
  reducedMotion?: boolean;
}

function yardBackdrop(g: Paint, make: MakeSurface) {
  let backdrop: Surface | undefined;
  let backdropX = -1,
    backdropY = -1;

  return (input: SceneInput) => {
    const gutterX = Math.ceil(input.gutterX ?? 0) + (input.gutterX ? 4 : 0),
      gutterY = Math.ceil(input.gutterY ?? 0) + (input.gutterY ? 4 : 0);
    if (!backdrop || gutterX !== backdropX || gutterY !== backdropY) {
      backdrop = createBackdrop(make, gutterX, gutterY);
      backdropX = gutterX;
      backdropY = gutterY;
    }
    g.drawImage(
      backdrop,
      -gutterX,
      -gutterY,
      VIEW_W + 2 * gutterX,
      VIEW_H + 2 * gutterY,
    );
  };
}
function busyDocks(world: WorldView) {
  const busy = DOCKS_PX.map((dock) =>
    world.trains.some(
      (t) =>
        t.wagons.length > 0 &&
        t.x > dock.left - 90 &&
        t.x < dock.right + 90 &&
        t.y > dock.top - 60 &&
        t.y < dock.bottom + 60,
    ),
  );

  return busy;
}

export function createScene(g: Paint, make: MakeSurface) {
  const drawBackdrop = yardBackdrop(g, make);
  const sprites = createSprites(make);
  const effects = createYardEffects(g, sprites);
  const { drawCart, drawWagons, drawLoco, headlight, label } =
    createTrainPainter(g, sprites);
  const { advance, cartSeen } = animationClock(effects);
  return {
    draw(input: SceneInput): void {
      const { world, now: time, me } = input;
      advance(input, input.reducedMotion === true);
      g.save();
      effects.shakeCamera();
      drawBackdrop(input);
      drawDocks(g, time, world.final ? 1 : 0, busyDocks(world));
      g.save();
      g.globalCompositeOperation = "lighter";
      for (const train of world.trains) headlight(train);
      g.restore();
      for (const cart of world.carts)
        drawCart(cart, time, cartSeen.get(cart.id) ?? time);
      for (const train of world.trains) drawWagons(train, time);
      for (const train of world.trains) drawLoco(train, me);
      effects.draw();
      for (const train of world.trains)
        label(train, input.labels.get(train.id) ?? "", me, time);
      g.restore();

      effects.remember(world);
    },
  };
}
export { VIEW_W, VIEW_H };

function animationClock(effects: ReturnType<typeof createYardEffects>) {
  const cartSeen = new Map<number, number>();
  let last = 0,
    seed = -1;
  function advance({ world, now }: SceneInput, reduced: boolean) {
    const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    // A new round starts clean, and effects from before this page's first frame are history, not news.
    if (world.seed !== seed) {
      seed = world.seed;

      effects.reset(world);
      cartSeen.clear();
      for (const cart of world.carts) cartSeen.set(cart.id, now - 1000);
    }
    effects.emit(world, reduced);
    for (const cart of world.carts)
      if (!cartSeen.has(cart.id)) cartSeen.set(cart.id, now);
    if (cartSeen.size > 400)
      for (const id of [...cartSeen.keys()])
        if (!world.carts.some((c) => c.id === id)) cartSeen.delete(id);

    effects.tick(dt);
    for (const train of world.trains)
      effects.steam(train, now, reduced, world.phase === "play");
  }

  return { advance, cartSeen };
}
