import {
  VIOLET,
  type Ramp,
  type Team,
} from "../../../games/killer-fuse/art/assets.ts";
import {
  hex,
  recolour,
  type Img,
  type Rgb,
} from "../../../games/killer-fuse/art/pixel.ts";

export const PLAYING: readonly Team[] = ["cyan", "pink"];
/** The neutral team colour as it is stored in `art/raw`: four greens, darkest first. */
export const GREEN: Ramp = [
  hex("#004d00"),
  hex("#009a00"),
  hex("#00ff00"),
  hex("#a0ffa0"),
];

export const same = (a: Rgb, b: Rgb) =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
export const isGreen = (c: Rgb) => GREEN.some((g) => same(g, c));

export const toRamp = (m: Img, ramp: Ramp): Img =>
  recolour(m, (c) => {
    const i = GREEN.findIndex((g) => same(g, c));
    return i < 0 ? c : (ramp[i] ?? c);
  });
export const isShell = (c: Rgb) => VIOLET.some((v) => same(v, c));
