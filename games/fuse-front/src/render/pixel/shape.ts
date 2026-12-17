/** Bevelled fills: black outline, light top/left, dark bottom/right — the chunky Z look. */
import { type Colour, Img } from "./image.js";
import { hash } from "./noise.js";

/** Outline, shadow, mid, light and an optional sparkle highlight. */
export type Ramp = readonly [Colour, Colour, Colour, Colour, Colour?];
/** Width and height are pixel counts. Custom masks use inclusive bounds instead. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Ellipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface MaskBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Whether a pixel lies inside a shape. */
export type Inside = (x: number, y: number) => boolean;

function onEdge(ins: Inside, x: number, y: number) {
  return !ins(x - 1, y) || !ins(x + 1, y) || !ins(x, y - 1) || !ins(x, y + 1);
}

function bevelShade(
  ins: Inside,
  x: number,
  y: number,
  P: Ramp,
  bev: number,
): Colour {
  if (onEdge(ins, x, y)) return P[0];
  let up = false;
  let dn = false;
  for (let k = 2; k <= bev + 1; k++) {
    if (!ins(x, y - k) || !ins(x - k, y)) up = true;
    if (!ins(x, y + k) || !ins(x + k, y)) dn = true;
  }
  const sparkle = P[4];
  if (
    up &&
    sparkle &&
    !ins(x - 2, y - 2) &&
    ins(x + 2, y + 2) &&
    hash(x, y, 9) < 0.5
  )
    return sparkle;
  return up && !dn ? P[3] : dn ? P[1] : P[2];
}

/** Shade only the pixels covered by the mask. Neighbour checks use the same shape as the fill. */
export function shape(
  img: Img,
  ins: Inside,
  { left, top, right, bottom }: MaskBounds,
  ramp: Ramp,
  depth = 1,
) {
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++)
      if (ins(x, y)) img.px(x, y, bevelShade(ins, x, y, ramp, depth));
}

/** Stamp a rounded panel. The corner radius and bevel depth are independent. */
export function roundedBox(
  img: Img,
  { x, y, width, height, radius = 1 }: PixelRect & { radius?: number },
  ramp: Ramp,
  depth = 1,
) {
  const right = x + width,
    bottom = y + height;
  const contains: Inside = (px, py) => {
    if (px < x || py < y || px >= right || py >= bottom) return false;
    const dx = px - Math.min(Math.max(px, x + radius), right - 1 - radius);
    const dy = py - Math.min(Math.max(py, y + radius), bottom - 1 - radius);
    return dx * dx + dy * dy <= radius * radius + radius * 0.6;
  };
  shape(img, contains, { left: x, top: y, right, bottom }, ramp, depth);
}

/** A bevelled ellipse can have a fractional centre or radii. */
export function oval(
  img: Img,
  { cx, cy, rx, ry }: Ellipse,
  ramp: Ramp,
  depth = 1,
) {
  const contains: Inside = (px, py) =>
    (px - cx) ** 2 / (rx * rx) + (py - cy) ** 2 / (ry * ry) <= 1;
  shape(
    img,
    contains,
    {
      left: Math.floor(cx - rx - 1),
      top: Math.floor(cy - ry - 1),
      right: Math.ceil(cx + rx + 1),
      bottom: Math.ceil(cy + ry + 1),
    },
    ramp,
    depth,
  );
}

/** A one-pixel bevelled rectangle: outline, fill, light top/left and dark bottom/right edges. */
export function bevel(
  img: Img,
  { x, y, width: w, height: h }: PixelRect,
  [out, lo, fill, hi]: Ramp,
): void {
  img.rect(x, y, w, h, out);
  img.rect(x + 1, y + 1, w - 2, h - 2, fill);
  img.rect(x + 1, y + 1, w - 2, 1, hi);
  img.rect(x + 1, y + 1, 1, h - 2, hi);
  img.rect(x + 1, y + h - 2, w - 2, 1, lo);
  img.rect(x + w - 2, y + 1, 1, h - 2, lo);
}

/** A 2×2 rivet head with a one-pixel shadow. */
export function bolt(img: Img, x: number, y: number): void {
  img.px(x, y, "#d8dce0");
  img.px(x + 1, y, "#8a8e92");
  img.px(x, y + 1, "#8a8e92");
  img.px(x + 1, y + 1, "#2a2e32");
  img.px(x + 2, y + 2, [0, 0, 0, 90]);
}
