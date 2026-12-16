import { type Raster, bayer } from "./kit.js";

/** Divide the RGB channels independently, discarding the low bit of each channel. */
export const halfLight = (rgb: number) => (rgb >> 1) & 0x7f7f7f;

interface Reflection {
  left: number;
  right: number;
  line: number;
  bottom: number;
  density: number;
  fade: number;
  source: (x: number, y: number, depth: number) => number;
  blend?: (reflected: number, x: number, y: number) => number;
}

/** Mirror the rows above a surface. The stage controls the ripple, transparency and underlying floor. */
export function reflect(
  r: Raster,
  { left, right, line, bottom, density, fade, source, blend }: Reflection,
) {
  for (let y = line; y < bottom; y++) {
    const d = y - line;
    const opacity = density - d * fade;
    for (let x = left; x < right; x++) {
      const color = source(x, line - 1 - d, d);
      if (color < 0 || bayer(x, y) >= opacity) continue;
      const reflected = halfLight(color);
      r.px(x, y, blend ? blend(reflected, x, y) : reflected);
    }
  }
}
