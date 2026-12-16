import type { WorldView } from "../engine/classic/codec.js";
import { CLASSIC_PROJECTILES } from "../engine/classic/catalog.js";
import { faceDirection } from "../engine/classic/physics-types.js";
/** Native art is drawn in logical screen pixels: two of those per world pixel. */
export const NATIVE_DRAW_SCALE = Object.freeze({
  worldPixelsPerNativePixel: 0.5,
  worm: Object.freeze({ width: 10, height: 9 }),
  crosshair: Object.freeze({ distance: 16, width: 3, height: 3 }),
  pixelProjectile: Object.freeze({ width: 1, height: 1 }),
});

export const COLORS = ["#b6ff4d", "#16e7ff", "#ff2e9d", "#ffe46b", "#a78bfa"];

type Paint = CanvasRenderingContext2D;
export function drawBonuses(ctx: Paint, world: WorldView) {
  for (const bonus of world.bonuses) {
    ctx.fillStyle = bonus.type === "health" ? "#b6ff4d" : "#ffe46b";
    ctx.fillRect(Math.round(bonus.x) - 2.5, Math.round(bonus.y) - 2.5, 5, 5);
    ctx.fillStyle = "#101524";
    if (bonus.type === "health") {
      ctx.fillRect(bonus.x - 0.5, bonus.y - 2, 1, 4);
      ctx.fillRect(bonus.x - 2, bonus.y - 0.5, 4, 1);
    } else ctx.fillRect(bonus.x - 1.5, bonus.y - 0.5, 3.5, 1.5);
  }
}
export function drawShots(ctx: Paint, world: WorldView) {
  for (const shot of world.projectiles) {
    if (!shot.used) continue;
    const descriptor = CLASSIC_PROJECTILES[shot.descriptorId];
    const sourceColor =
      descriptor?.type === "pixel" ? descriptor.colors[0] : undefined;
    ctx.fillStyle = sourceColor
      ? `rgb(${sourceColor.join(",")})`
      : COLORS[
          (world.worms.find((w) => w.id === shot.owner)?.slot ?? 0) %
            COLORS.length
        ]!;
    const size =
      descriptor?.type === "image"
        ? (descriptor.bitmap?.height ?? descriptor.width) / 2
        : NATIVE_DRAW_SCALE.pixelProjectile.width;
    ctx.fillRect(
      Math.round(shot.x) - size / 2,
      Math.round(shot.y) - size / 2,
      size,
      size,
    );
    if (descriptor?.type === "image") {
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(shot.x, shot.y);
      ctx.lineTo(shot.x - shot.vx * 0.016, shot.y - shot.vy * 0.016);
      ctx.stroke();
    }
  }
}
export function drawEffects(ctx: Paint, world: WorldView) {
  for (const effect of world.effects) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, effect.lifeMs / 100));
    if (
      effect.kind === "beam" &&
      effect.endX !== undefined &&
      effect.endY !== undefined
    ) {
      ctx.strokeStyle = "#ff76cf";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(effect.x, effect.y);
      ctx.lineTo(effect.endX, effect.endY);
      ctx.stroke();
    } else {
      ctx.strokeStyle = effect.kind.includes("smoke") ? "#99afc9" : "#ffe46b";
      ctx.lineWidth = effect.kind === "explosion" ? 2 : 1;
      ctx.beginPath();
      ctx.arc(effect.x, effect.y, Math.max(1, effect.radius), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
type Worm = WorldView["worms"][number];
interface Pose {
  x: number;
  y: number;
  color: string;
  dir: ReturnType<typeof faceDirection>;
}
function drawHook(ctx: Paint, worm: Worm, { x, y }: Pose) {
  if (!worm.rope) return;
  ctx.strokeStyle = worm.rope.state === "shooting" ? "#16e7ff" : "#c5e3ef";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(worm.rope.x, worm.rope.y);
  ctx.stroke();
  ctx.fillStyle = worm.rope.state === "falling" ? "#ffe46b" : "#ffffff";
  ctx.fillRect(worm.rope.x - 0.5, worm.rope.y - 0.5, 1, 1);
}
function drawLabel(
  ctx: Paint,
  worm: Worm,
  { x, y, color }: Pose,
  names: ReadonlyMap<string, string>,
) {
  const label = names.get(worm.id) ?? "Worm",
    labelY = Math.max(8, y - 8);
  ctx.font = "4px monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#080917";
  ctx.fillRect(
    x - ctx.measureText(label).width / 2 - 3,
    labelY - 6,
    ctx.measureText(label).width + 6,
    7,
  );
  ctx.fillStyle = color;
  ctx.fillText(label, x, labelY);
  ctx.fillStyle = "#111620";
  ctx.fillRect(x - 5, y - 5.5, 10, 0.5);
  ctx.fillStyle = color;
  ctx.fillRect(x - 5, y - 5.5, Math.max(0, worm.health) * 0.1, 0.5);
}
function drawBody(ctx: Paint, worm: Worm, { x, y, color, dir }: Pose) {
  ctx.fillStyle = "#02040a";
  ctx.fillRect(
    x - 4,
    y - NATIVE_DRAW_SCALE.worm.height / 2,
    8,
    NATIVE_DRAW_SCALE.worm.height,
  );
  ctx.fillStyle = color;
  ctx.fillRect(x - 3, y - 3.5, 5, 7);
  ctx.fillRect(x - 4, y + 2.5, 7, 1);
  ctx.fillStyle = "#f5fff5";
  ctx.fillRect(x + (worm.facing === 1 ? 0 : -2), y - 2.5, 2, 1.5);
  ctx.fillStyle = "#111620";
  ctx.fillRect(x + (worm.facing === 1 ? 1 : -2), y - 2.5, 0.5, 1);
  ctx.strokeStyle = "#dee8f7";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(
    x + dir.x * (NATIVE_DRAW_SCALE.worm.width / 2 - 0.5),
    y + dir.y * 4,
  );
  ctx.stroke();
}
function drawCrosshair(ctx: Paint, { x, y, dir, color }: Pose) {
  const ax = x + dir.x * NATIVE_DRAW_SCALE.crosshair.distance,
    ay = y + dir.y * NATIVE_DRAW_SCALE.crosshair.distance;
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(ax - NATIVE_DRAW_SCALE.crosshair.width / 2, ay);
  ctx.lineTo(ax + NATIVE_DRAW_SCALE.crosshair.width / 2, ay);
  ctx.moveTo(ax, ay - NATIVE_DRAW_SCALE.crosshair.height / 2);
  ctx.lineTo(ax, ay + NATIVE_DRAW_SCALE.crosshair.height / 2);
  ctx.stroke();
}
export function drawWorms(
  ctx: Paint,
  world: WorldView,
  names: ReadonlyMap<string, string>,
  self: string,
) {
  for (const worm of world.worms) {
    if (!worm.alive) continue;
    const pose = {
      x: Math.round(worm.x),
      y: Math.round(worm.y),
      color: COLORS[worm.slot % COLORS.length]!,
      dir: faceDirection(worm),
    };
    drawHook(ctx, worm, pose);
    drawBody(ctx, worm, pose);
    if (worm.id === self) drawCrosshair(ctx, pose);
    drawLabel(ctx, worm, pose, names);
  }
}
