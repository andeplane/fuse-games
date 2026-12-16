import type Phaser from "phaser";
import { type ThemeDefinition } from "../themes.js";
import { trailColor, trailTip, type TrailPoint } from "./trails.js";
import { TrailHistory } from "./trail-history.js";
import { trailStuds } from "../arena-wall.js";
import type { BeveledTrails } from "./beveled-trails.js";

import { color, type Frame } from "./arena-frame.js";
export class TrailLayer {
  private trailHistory = new TrailHistory();
  trailHistoryBuilds = 0;
  trailSegmentsBuilt = 0;
  reset() {
    this.trailHistory.reset();
  }
  /**
   * Both glow passes are shared; the bright core is the theme's signature. A pixel theme dots it as
   * 2x2 studs and squares the ends, a smooth theme keeps the hairline and the rounded caps.
   */
  private strokeTrail(
    graphics: Phaser.GameObjects.Graphics,
    paths: readonly (readonly TrailPoint[])[],
    tint: number,
    theme: ThemeDefinition,
  ): void {
    const pixel = theme.rendering.pixelated;
    const glow = theme.rendering.trailGlow;
    const passes = [
      [4 * glow, 0.25, tint],
      [5, 1, tint],
      [1, 0.95, 0xffffff],
    ] as const;
    for (const [index, [width, alpha, shade]] of passes.entries()) {
      const core = index === passes.length - 1;
      // The solid body stays opaque throughout detachment and death.
      graphics.lineStyle(width, shade, alpha).fillStyle(shade, alpha);
      for (const path of paths) {
        if (path.length < 2) continue;
        if (core && pixel) {
          for (const stud of trailStuds(path))
            graphics.fillRect(stud.x - 1, stud.y - 1, 2, 2);
          continue;
        }
        graphics.beginPath().moveTo(path[0]!.x, path[0]!.y);
        for (let i = 1; i < path.length; i++)
          graphics.lineTo(path[i]!.x, path[i]!.y);
        graphics.strokePath();
        // Ends also cover the seam between cached history and the moving tip; square for pixel themes.
        for (const point of [path[0]!, path[path.length - 1]!]) {
          if (pixel)
            graphics.fillRect(
              point.x - width / 2,
              point.y - width / 2,
              width,
              width,
            );
          else graphics.fillCircle(point.x, point.y, width / 2);
        }
      }
    }
  }

  /** Established trail from the cache, restroked only when it changes; the moving tips every frame. */
  draw(
    frame: Frame,
    {
      trails,
      trailTips,
      beveledTrails,
    }: {
      trails: Phaser.GameObjects.Graphics;
      trailTips: Phaser.GameObjects.Graphics;
      beveledTrails?: BeveledTrails;
    },
  ): void {
    const { s, theme, matchId } = frame;
    // Snapshot ticks keep advancing during results; the decision owns the frozen board.
    const trailColorTick =
      s.phase === "playing"
        ? (s.presentationTick ?? s.tick)
        : (s.phase === "roundOver" || s.phase === "matchOver") &&
            s.decidedRound?.round === s.round
          ? s.decidedRound.tick
          : s.tick;
    const scope = `${matchId}:${s.round}:${theme.id}`;
    trailTips.clear();
    if (beveledTrails) {
      // History and moving tip travel in one ribbon here, so the Graphics layers of this backend stay empty.
      beveledTrails.updateTrails(
        this.trailHistory.complete(
          s.players,
          scope,
          s.tick,
          s.phase,
          s.rules,
          trailColorTick,
        ),
        s.rules.trailWidth,
      );
      this.trailSegmentsBuilt += this.trailHistory.builtLastFrame();
      if (this.trailHistory.changedLastFrame()) this.trailHistoryBuilds++;
      return;
    }
    const history = this.trailHistory.update(
      s.players,
      scope,
      trailColorTick,
      s.rules,
    );
    this.trailSegmentsBuilt += history.built;
    if (history.changed) {
      this.trailHistoryBuilds++;
      // Three passes with translucent glow and a cap at each end: stroking only the new segments into the
      // retained Graphics would blend differently where a trail crosses itself, so a change repaints.
      trails.clear();
      for (const stroke of history.strokes)
        this.strokeTrail(trails, stroke.paths, color(stroke.color), theme);
    }
    for (const player of s.players)
      this.strokeTrail(
        trailTips,
        [trailTip(player, s.tick, s.phase)],
        color(
          trailColor(
            player.color,
            player.alive,
            player.trail.at(-1),
            trailColorTick,
            s.rules,
          ),
        ),
        theme,
      );
  }
}
