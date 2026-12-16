import { bayer } from "../backdrop/kit.js";
import * as S from "./kit.js";
import { bakeArt, type MakeSurface, type Dot } from "./kit.js";
const [BIRD_W, BIRD_H] = [64, 40];
type Pixel = { x: number; y: number };
function hasTail({ x, y }: Pixel) {
  return [0, 1, 2].some((k) => {
    const wave = Math.sin(x * 0.35 + k * 2) * (32 - x) * 0.09;
    return x < 32 && Math.abs(y - 21 - k * 2.5 - wave) < x / 25 + 0.4;
  });
}
function bodyColor({ x, y }: Pixel) {
  const body = ((x - 41) / 11) ** 2 + ((y - 21) / 4.2) ** 2;
  const head = ((x - 54) / 3.8) ** 2 + ((y - 18) / 3.2) ** 2;
  if (body < 1 || head < 1)
    return body < 0.45 || head < 1 ? S.WHITE : S.FLAME[0];
}
function makeWing(wing: number) {
  const [tx, ty] = (
    [
      [20, 0],
      [3, 7],
      [22, 39],
    ] as const
  )[wing]!;
  // Which side of the line from (ax, ay) to (bx, by) a point is, for the wing's triangle.
  const side = ({ x, y }: Pixel, [ax, ay, bx, by]: readonly number[]) =>
    Math.sign((bx! - ax!) * (y - ay!) - (by! - ay!) * (x - ax!));
  const edges = [
    [48, 18, 26, 25],
    [26, 25, tx, ty],
    [tx, ty, 48, 18],
  ];
  function color(pixel: Pixel) {
    const body = bodyColor(pixel);
    if (body !== undefined) return body;
    const { x, y } = pixel;
    const sides = new Set(edges.map((edge) => side(pixel, edge)));
    const out = Math.hypot(x - 40, y - 20) / Math.hypot(tx - 40, ty - 20);
    const feather = out > 0.55 && (x * 3 + y * 2) % 7 === 0;
    const shade = Math.floor(out * 3.6 + bayer(x, y) - 0.5);
    if (!(sides.has(1) && sides.has(-1)) && !feather)
      return S.FLAME[Math.max(0, Math.min(3, shade))]!;
    if (hasTail(pixel)) return S.FLAME[x < 10 ? 3 : x < 20 ? 2 : 1];
  }
  return { tx, ty, color };
}
function outline(grid: ReadonlyMap<number, number>, dot: Dot) {
  for (let i = 0; i < BIRD_W * BIRD_H; i++) {
    const [x, y] = [i % BIRD_W, Math.floor(i / BIRD_W)];
    const near = [i - 1, i + 1, i - BIRD_W, i + BIRD_W].some(
      (j) => grid.has(j) && Math.abs((j % BIRD_W) - x) <= 1,
    );
    const rgb = grid.get(i) ?? (near ? S.FLAME[3] : undefined);
    if (rgb !== undefined) dot(x, y, rgb);
  }
}
function paintWing(set: Dot, wing: number) {
  const { tx, ty, color } = makeWing(wing);
  for (let x = 0; x < BIRD_W; x++)
    for (let y = 0; y < BIRD_H; y++) {
      const rgb = color({ x, y });
      if (rgb !== undefined) set(x, y, rgb);
    }
  for (let k = 0; k <= 16; k++)
    set(48 + (((tx - 48) * k) >> 4), 18 + (((ty - 18) * k) >> 4), S.WHITE);
  for (let k = 0; k < 4; k++) set(57 + k, 18 + (k >> 1), S.FLAME[1]);
  set(55, 17, S.INK);
}
/**
 * The firebird with its wings up, level or down: a white-hot body and head, a wing fanning from the shoulder gold to
 * red behind a white leading edge, three streamers of tail flame, all rimmed in deep red to stand out on the fire.
 */
export const birdArt = <I>(make: MakeSurface<I>, wing: number, flip: boolean) =>
  bakeArt(make, BIRD_W, BIRD_H, (dot) => {
    const grid = new Map<number, number>();
    const set: Dot = (x, y, rgb) =>
      grid.set(y * BIRD_W + (flip ? BIRD_W - 1 - x : x), rgb);
    paintWing(set, wing);
    outline(grid, dot);
  });
