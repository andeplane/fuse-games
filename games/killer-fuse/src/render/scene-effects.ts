import { wrapOffsets } from "./layout.js";
import {
  Ghosts,
  circlePoints,
  discHalfWidth,
  flareAlpha,
  particleColor,
  RING_LIFE,
  TEXT_LIFE,
  toneColors,
  type EffectPool,
} from "./particles.js";
import { type Ctx, type Sprites } from "./textures.js";
import { type Labels } from "./scene-labels.js";

import type { SceneFrame } from "./scene-frame.js";

/** The pale yellow outline of an after-image. */
const GHOST_EDGE = "#fff3a0";

export class SceneEffects {
  constructor(
    private readonly sprites: Sprites,
    private readonly labels: Labels,
  ) {}
  /** The after-images, each fading evenly over its short life inside a pale outline. */
  afterImages(ctx: Ctx, frame: SceneFrame): void {
    for (const ghost of frame.ghosts.list) {
      const left = Ghosts.left(ghost, frame.now);
      if (left <= 0 || left >= 1) continue;
      const edge = this.sprites.silhouette(ghost.sheet, GHOST_EDGE);
      const body = this.sprites.silhouette(
        ghost.sheet,
        this.sprites.ramp(ghost.team)[2] ?? "#fff",
      );
      ctx.globalAlpha = left * 0.22;
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const)
        this.sprites.drawWrapped(
          ctx,
          ghost.sheet,
          ghost.frame,
          ghost.x + dx,
          ghost.y + dy,
          ghost.flip,
          edge,
        );
      ctx.globalAlpha = left * 0.5;
      this.sprites.drawWrapped(
        ctx,
        ghost.sheet,
        ghost.frame,
        ghost.x,
        ghost.y,
        ghost.flip,
        body,
      );
    }
    ctx.globalAlpha = 1;
  }

  draw(ctx: Ctx, pool: EffectPool): void {
    this.sheets(ctx, pool);
    this.rings(ctx, pool);
    this.flares(ctx, pool);
    this.particles(ctx, pool);
    this.messages(ctx, pool);
  }
  private sheets(ctx: Ctx, pool: EffectPool): void {
    for (const playing of pool.sprites) {
      const def = this.sprites.def(playing.sheet);
      if (!def) continue;
      const at = Math.min(
        def.frameCount - 1,
        Math.floor(playing.age * def.fps),
      );
      this.sprites.drawWrapped(
        ctx,
        playing.sheet,
        at,
        playing.x,
        playing.y,
        playing.flip,
      );
    }
  }
  private rings(ctx: Ctx, pool: EffectPool): void {
    for (const ring of pool.rings) {
      const t = ring.age / RING_LIFE;
      const radius = ring.radius * (1 - (1 - t) ** 3);
      const colors = toneColors(ring.tone, this.sprites.ramp(ring.team));
      ctx.fillStyle = colors[t < 0.5 ? colors.length - 1 : 0] ?? "#fff";
      ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      const x = Math.round(ring.x),
        y = Math.round(ring.y);
      for (const [dx, dy] of circlePoints(radius))
        for (const offset of wrapOffsets(x - radius, x + radius))
          ctx.fillRect(x + dx + offset, y + dy, 1, 1);
    }
    ctx.globalAlpha = 1;
  }
  private flares(ctx: Ctx, pool: EffectPool): void {
    for (const flare of pool.flares) {
      // White that grows as it fades: a core for a clash, the whole sky round a dying Queen.
      const t = flare.age / flare.life;
      const radius = Math.max(1, Math.round(flare.radius * (0.25 + 0.75 * t)));
      ctx.globalAlpha = flareAlpha(flare.radius, t);
      ctx.fillStyle = "#ffffff";
      const x = Math.round(flare.x),
        y = Math.round(flare.y);
      for (let dy = -radius; dy <= radius; dy += 1) {
        const half = discHalfWidth(radius, dy);
        for (const offset of wrapOffsets(x - half, x + half + 1))
          ctx.fillRect(x - half + offset, y + dy, half * 2 + 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }
  private particles(ctx: Ctx, pool: EffectPool): void {
    for (const p of pool.particles) {
      if (p.age < 0) continue;
      const left = 1 - p.age / p.life;
      ctx.globalAlpha = left < 0.3 ? left / 0.3 : 1;
      ctx.fillStyle = particleColor(p);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private messages(ctx: Ctx, pool: EffectPool): void {
    for (const rising of pool.texts) {
      const t = rising.age / TEXT_LIFE;
      const colors = toneColors(rising.tone, this.sprites.ramp(rising.team));
      ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;

      this.labels.label(ctx, rising.text, {
        x: rising.x,
        y: rising.y - 12 * (1 - (1 - t) ** 2),
        color: colors[1] ?? "#fff",
      });
    }
    ctx.globalAlpha = 1;
  }
}
