import type { WorldView } from "../engine/classic/codec.js";
import { WIDTH, HEIGHT } from "../engine/index.js";
import { cameraFor, type Camera } from "./camera.js";

import { createGround } from "./arena-ground.js";
import {
  COLORS,
  drawBonuses,
  drawShots,
  drawEffects,
  drawWorms,
} from "./arena-sprites.js";
export { NATIVE_DRAW_SCALE, COLORS } from "./arena-sprites.js";

export interface ArenaDisplay {
  readonly wideScreen: boolean;
  viewport(): { width: number; height: number };
  touchControls(): boolean;
}

/** Fractional presentation between runtime snapshots; this copy is never fed back into the engine. */
export function interpolateArena(
  world: WorldView,
  older: WorldView | undefined,
  fraction: number,
): WorldView {
  if (!older || older.seed !== world.seed || fraction >= 1 || fraction < 0)
    return world;
  const mix = (before: number, after: number) =>
    before + (after - before) * fraction;
  const previousProjectiles = new Map<
    number,
    WorldView["projectiles"][number]
  >();
  for (const shot of older.projectiles)
    if (shot.used) previousProjectiles.set(shot.id, shot);
  return {
    ...world,
    worms: world.worms.map((worm) => {
      const before = older.worms.find((old) => old.id === worm.id);
      if (
        !before ||
        before.alive !== worm.alive ||
        before.spawnedOnce !== worm.spawnedOnce ||
        Math.abs(before.x - worm.x) + Math.abs(before.y - worm.y) > 300
      )
        return worm;
      const rope =
        worm.rope &&
        before.rope &&
        worm.rope.state === before.rope.state &&
        worm.rope.attachedId === before.rope.attachedId
          ? {
              ...worm.rope,
              x: mix(before.rope.x, worm.rope.x),
              y: mix(before.rope.y, worm.rope.y),
            }
          : worm.rope;
      return {
        ...worm,
        x: mix(before.x, worm.x),
        y: mix(before.y, worm.y),
        rope,
      };
    }),
    projectiles: world.projectiles.map((shot) => {
      const before = previousProjectiles.get(shot.id);
      return !shot.used || !before
        ? shot
        : { ...shot, x: mix(before.x, shot.x), y: mix(before.y, shot.y) };
    }),
  };
}

interface MapFrame {
  ctx: CanvasRenderingContext2D;
  world: WorldView;
  camera: Camera;
  self: string;
  terrain: HTMLCanvasElement;
  display: ArenaDisplay;
  minimapTop: number;
}
function drawMinimap({
  ctx,
  world,
  camera,
  self,
  terrain,
  display,
  minimapTop,
}: MapFrame) {
  const { width, height } = world.terrain;
  const mapWidth = Math.min(60, camera.width * 0.2),
    mapHeight = (mapWidth * height) / width,
    own = world.worms.find((w) => w.id === self);
  const viewport = display.viewport();
  const scaleToScreen = Math.min(
    viewport.width / camera.width,
    viewport.height / camera.height,
  );
  const y = minimapTop > 0 ? Math.ceil(minimapTop / scaleToScreen) + 3 : 5;
  const right = camera.width - mapWidth - 5,
    x =
      own &&
      own.x - camera.x > right - 8 &&
      Math.abs(own.y - camera.y - y - mapHeight / 2) < mapHeight / 2 + 15
        ? 5
        : right,
    scale = mapWidth / width;
  ctx.fillStyle = "#050812";
  ctx.fillRect(x - 3, y - 3, mapWidth + 6, mapHeight + 6);
  ctx.drawImage(terrain, x, y, mapWidth, mapHeight);
  ctx.strokeStyle = "#90acbc";
  ctx.lineWidth = 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, mapWidth, mapHeight);
  ctx.clip();
  ctx.strokeRect(
    x + camera.x * scale,
    y + camera.y * scale,
    camera.width * scale,
    camera.height * scale,
  );
  ctx.restore();
  for (const worm of world.worms)
    if (worm.alive) {
      const px = Math.round(x + worm.x * scale),
        py = Math.round(y + worm.y * scale);
      ctx.fillStyle = COLORS[worm.slot % COLORS.length]!;
      ctx.fillRect(px - 1, py - 1, 2, 2);
      if (worm.id === self) {
        ctx.strokeStyle = "#ffffff";
        ctx.strokeRect(px - 2, py - 2, 4, 4);
      }
    }
}
/** Canvas reads source-derived state. Art never supplies collision geometry or advances the world. */
export function createArena(canvas: HTMLCanvasElement, display: ArenaDisplay) {
  const ctx = canvas.getContext("2d")!;
  const updateTerrain = createGround();
  let camera: Camera = {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
    overview: true,
  };
  return {
    camera: () => ({ ...camera }),
    draw(
      world: WorldView,
      names: ReadonlyMap<string, string>,
      self: string,
      minimapTop = 0,
    ) {
      const { width, height } = world.terrain;
      const terrain = updateTerrain(world);
      camera = cameraFor(world, self, display.viewport(), {
        wideScreen: display.wideScreen,
        touchControls: display.touchControls(),
      });
      if (
        canvas.width !== camera.width * 2 ||
        canvas.height !== camera.height * 2
      ) {
        canvas.width = camera.width * 2;
        canvas.height = camera.height * 2;
      }
      canvas.dataset.camera = camera.overview ? "overview" : "follow";
      canvas.dataset.cameraX = String(camera.x);
      canvas.dataset.cameraY = String(camera.y);
      ctx.imageSmoothingEnabled = false;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.fillStyle = "#080917";
      ctx.fillRect(0, 0, camera.width, camera.height);
      ctx.save();
      ctx.translate(-camera.x, -camera.y);
      for (let i = 0; i < 300; i++) {
        ctx.fillStyle = i % 3 ? "#172238" : "#233b46";
        ctx.fillRect(
          (i * 163 + 37) % width,
          (i * 79 + 29) % height,
          2,
          i % 3 ? 2 : 5,
        );
      }
      ctx.drawImage(terrain, 0, 0);

      drawBonuses(ctx, world);
      drawShots(ctx, world);
      drawEffects(ctx, world);
      drawWorms(ctx, world, names, self);
      ctx.restore();
      if (!camera.overview)
        drawMinimap({ ctx, world, camera, self, terrain, display, minimapTop });
    },
  };
}
