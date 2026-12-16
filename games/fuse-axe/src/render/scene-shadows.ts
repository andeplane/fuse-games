import { bayer } from "./backdrop/kit.js";
import { blit, type Pen } from "./pen.js";
import type { MakeSurface } from "./surface.js";
import type { Standing } from "./scene-figures.js";

/** A shadow's half-width on the ground; it shrinks as the figure rises, to half at `SHADOW_FADE` pixels up. */
export const SHADOW_RX = 13;
const SHADOW_FADE = 60;
const SHADOW = "rgba(14, 4, 24, 0.62)";
export const shadowRadius = (z: number): number =>
  Math.round(
    SHADOW_RX * (1 - Math.min(Math.max(z, 0), SHADOW_FADE) / (2 * SHADOW_FADE)),
  );

export function createShadows<Image>(make: MakeSurface<Image>) {
  const shadows = new Map<number, { image: Image; w: number; h: number }>();
  /** A soft dithered ellipse `rx` wide either side: solid in the middle, thinning to its edge. */
  const shadow = (rx: number) => {
    const known = shadows.get(rx);
    if (known) return known;
    const ry = Math.max(2, Math.round(rx * 0.32));
    const [w, h] = [2 * rx + 1, 2 * ry + 1];
    const { image, paint } = make(w, h);
    paint.fillStyle = SHADOW;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = ((x - rx) / rx) ** 2 + ((y - ry) / ry) ** 2;
        if (d <= 1 && (d < 0.55 || (1 - d) / 0.45 > bayer(x, y)))
          paint.fillRect(x, y, 1, 1);
      }
    const made = { image, w, h };
    shadows.set(rx, made);
    return made;
  };
  return (field: Pen<Image>, standing: readonly Standing[]) => {
    for (const { y, z, sx, shade } of standing) {
      if (shade === 0) continue;
      const s = shadow(shade ?? shadowRadius(z));
      blit(field, s.image, s.w, s.h, sx - (s.w >> 1), y - (s.h >> 1));
    }
  };
}
