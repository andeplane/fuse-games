import type { WorldView } from "../../engine/view.js";
import { portalPalettes } from "../portal-palettes.js";
import { uprightOffset } from "../arena-views.js";

import { type Frame, type ArenaArt, color, cross } from "./arena-frame.js";
const BAR_HALF_WIDTH = 24;
const DASH_SPACING = 20;
interface PortalAppearance {
  forming: boolean;
  warmup: number;
  remaining: number;
  shotGlow: number;
  tints: readonly [number, number];
}

export class PortalLayer {
  constructor(private readonly art: ArenaArt) {}
  draw(frame: Frame): void {
    const { s, gun, g } = frame;
    const time = gun.tick;
    const livePortals = s.portalPairs.filter(
      (pair) => pair.expiresAtTick > s.tick,
    );
    const portalTints = portalPalettes(livePortals.map((pair) => pair.id));
    for (const [pairIndex, pair] of livePortals.entries()) {
      const activatesAt = pair.expiresAtTick - s.rules.portalLifetimeTicks;
      // The phase follows the authoritative tick; interpolation only eases its appearance.
      const forming = s.tick < activatesAt;
      const warmup = Math.max(
        0,
        Math.min(1, 1 - (activatesAt - time) / s.rules.portalWarmupTicks),
      );
      const remaining = Math.max(
        0,
        Math.min(1, (pair.expiresAtTick - time) / s.rules.portalLifetimeTicks),
      );
      const tints = portalTints[pairIndex]!.map(color) as [number, number];
      const shot = gun.portals.get(pair.id);
      const shotGlow = shot?.glow ?? 0;
      for (const pulse of shot?.pulses ?? [])
        for (const point of [pulse.entry, pulse.exit])
          cross(g.fillStyle(0xffffff, pulse.strength), point.x, point.y);

      // The faint tether keeps the two ends of one pair readable when several pairs are open.
      g.lineStyle(2, tints[0], forming ? 0.07 : 0.18).lineBetween(
        pair.gates[0].x,
        pair.gates[0].y,
        pair.gates[1].x,
        pair.gates[1].y,
      );
      const appearance = { forming, warmup, remaining, shotGlow, tints };
      for (const [index, gate] of pair.gates.entries())
        this.drawPortalGate(frame, gate, index, appearance);
    }
  }

  private drawPortalGate(
    { g, now }: Pick<Frame, "g" | "now">,
    gate: WorldView["portalPairs"][number]["gates"][number],
    index: number,
    { forming, warmup, remaining, shotGlow, tints }: PortalAppearance,
  ): void {
    const tint = tints[index]!;
    const bar = uprightOffset(
      gate.x,
      gate.y,
      0,
      this.art.rotated ? -22 : -gate.halfLength - 18,
      this.art.rotated,
    );
    if (forming) {
      // Broken, translucent silhouettes cannot be mistaken for the solid active gates.
      for (let y = -gate.halfLength; y < gate.halfLength; y += 24)
        g.lineStyle(5, tint, 0.15 + 0.4 * warmup).lineBetween(
          gate.x,
          gate.y + y,
          gate.x,
          gate.y + Math.min(gate.halfLength, y + 12),
        );
      this.art.label("FORMING", bar.x, bar.y, "#a7b5c8", 8);
      return;
    }
    const start = uprightOffset(
      bar.x,
      bar.y,
      -BAR_HALF_WIDTH,
      0,
      this.art.rotated,
    );
    const end = uprightOffset(
      bar.x,
      bar.y,
      BAR_HALF_WIDTH,
      0,
      this.art.rotated,
    );
    const fill = uprightOffset(
      bar.x,
      bar.y,
      -BAR_HALF_WIDTH + 2 * BAR_HALF_WIDTH * remaining,
      0,
      this.art.rotated,
    );
    g.lineStyle(8, 0x08101d, 1)
      .lineBetween(start.x, start.y, end.x, end.y)
      .lineStyle(4, tint, 1)
      .lineBetween(start.x, start.y, fill.x, fill.y);
    const top = gate.y - gate.halfLength;
    const bottom = gate.y + gate.halfLength;
    const stroke = ({
      width,
      tint,
      alpha,
    }: {
      width: number;
      tint: number;
      alpha: number;
    }) =>
      g.lineStyle(width, tint, alpha).lineBetween(gate.x, top, gate.x, bottom);
    stroke({ width: 22, tint, alpha: 0.12 });
    stroke({ width: 8, tint, alpha: 0.9 });
    if (shotGlow > 0) {
      stroke({ width: 30, tint, alpha: 0.3 * shotGlow });
      stroke({ width: 3, tint: 0xffffff, alpha: 0.9 * shotGlow });
    }
    for (let y = -gate.halfLength; y < gate.halfLength; y += DASH_SPACING) {
      const offset = (now / 35) % DASH_SPACING;
      g.fillStyle(0xffffff, 0.75).fillRect(
        gate.x - 1,
        gate.y + y + offset,
        2,
        8,
      );
    }
    for (let y = -gate.halfLength + 20; y < gate.halfLength; y += 40) {
      g.lineStyle(2, tints[1 - index]!)
        .lineBetween(gate.x - 8, gate.y + y - 5, gate.x - 14, gate.y + y)
        .lineBetween(gate.x - 14, gate.y + y, gate.x - 8, gate.y + y + 5)
        .lineBetween(gate.x + 8, gate.y + y - 5, gate.x + 14, gate.y + y)
        .lineBetween(gate.x + 14, gate.y + y, gate.x + 8, gate.y + y + 5);
    }
  }
}
