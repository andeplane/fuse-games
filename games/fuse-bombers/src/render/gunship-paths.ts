import type Phaser from "phaser";
export const INK = 0x1b1e28;
/** `a` blended toward `b` by `t` (0 to 1). */
export function mix(a: number, b: number, t: number): number {
  const ch = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
export const lighten = (c: number, t: number) => mix(c, 0xffffff, t);
export const darken = (c: number, t: number) => mix(c, 0x000000, t);

export interface Point {
  x: number;
  y: number;
}
export type Graphics = Phaser.GameObjects.Graphics;

/** Points from flat coordinates: `pts(x0, y0, x1, y1, …)`. */
export const pts = (...xy: number[]): Point[] =>
  Array.from({ length: xy.length / 2 }, (_, i) => ({
    x: xy[2 * i]!,
    y: xy[2 * i + 1]!,
  }));

type PathMode = "open" | "closed";
function trace(g: Graphics, points: readonly Point[], mode: PathMode): void {
  g.beginPath();
  points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  if (mode === "closed") g.closePath();
}
export const fill = (g: Graphics, points: readonly Point[]) => {
  trace(g, points, "closed");
  g.fillPath();
};
export const stroke = (
  g: Graphics,
  points: readonly Point[],
  mode: PathMode = "closed",
) => {
  trace(g, points, mode);
  g.strokePath();
};

const ellipseAngles = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * Math.PI) / 8;
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
});

/** An ellipse turned by `turn` radians, as a polygon. */
export function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  turn = 0,
) {
  const c = Math.cos(turn),
    s = Math.sin(turn);
  return ellipseAngles.map(({ cos, sin }) => {
    const u = rx * cos,
      v = ry * sin;
    return { x: cx + u * c - v * s, y: cy + u * s + v * c };
  });
}
