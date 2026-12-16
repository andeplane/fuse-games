import type { Page } from "playwright";
import { fitCanvas, type ArtCanvas } from "./art-canvas.js";

export type Fit =
  /** Trims the transparent margin and scales the rest to fit inside the box (x0, y0, x1, y1), centred in it. */
  | { kind: "box"; box: [number, number, number, number] }
  /** Scaled to cover the whole image. */
  | { kind: "cover" }
  /** Scaled to cover, then cross-faded with a half-size shifted copy of itself so that it tiles along these axes. */
  | { kind: "tile"; axes: "x" | "xy" };
function drawBox(
  { at, ctx }: ArtCanvas,
  box: readonly [number, number, number, number],
) {
  const img = at(0);
  const source = document.createElement("canvas");
  source.width = img.width;
  source.height = img.height;
  const sx = source.getContext("2d")!;
  sx.drawImage(img, 0, 0);
  const pixels = sx.getImageData(0, 0, img.width, img.height);
  const { data } = pixels;
  // Faint stray pixels around the subject would widen the trim box and show as a halo in the game.
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let pixel = 0; pixel < img.width * img.height; pixel++) {
    const alpha = pixel * 4 + 3;
    if ((data[alpha] ?? 0) <= 24) {
      data[alpha] = 0;
      continue;
    }
    const x = pixel % img.width;
    const y = Math.floor(pixel / img.width);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  sx.putImageData(pixels, 0, 0);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const [left, top, right, bottom] = box;
  const s = Math.min((right - left) / bw, (bottom - top) / bh);
  const w = bw * s;
  const h = bh * s;
  ctx.drawImage(
    source,
    x0,
    y0,
    bw,
    bh,
    (left + right - w) / 2,
    (top + bottom - h) / 2,
    w,
    h,
  );
}
function tileBlend({ ctx, width, height }: ArtCanvas, axis: "x" | "y") {
  const horizontal = axis === "x";
  const pixels = ctx.getImageData(0, 0, width, height);
  const from = pixels.data.slice();
  const to = pixels.data;
  const size = horizontal ? width : height;
  const half = size / 2;
  // The fade and wrapped offset depend only on the coordinate along the blending axis.
  const weights = new Float64Array(size);
  const shifts = new Float64Array(size);
  const stride = horizontal ? 1 : width;
  for (let p = 0; p < size; p++) {
    const t = Math.min(
      1,
      Math.max(0, (1 - Math.abs(p - half) / half - 0.08) / 0.3),
    );
    weights[p] = t * t * (3 - 2 * t);
    shifts[p] = (((p + half) % size) - p) * stride * 4;
  }
  for (let i = 0; i < to.length; i += 4) {
    const pixel = i / 4;
    const p = horizontal ? pixel % width : Math.floor(pixel / width);
    const weight = weights[p]!;
    const j = i + shifts[p]!;
    for (let c = 0; c < 3; c += 1)
      to[i + c] =
        (from[i + c] ?? 0) * weight + (from[j + c] ?? 0) * (1 - weight);
  }
  ctx.putImageData(pixels, 0, 0);
}
/** Fits an image in a headless page's canvas: crops, trims transparent margins and scales to the asset's exact size. */
export async function fit(
  page: Page,
  asset: { width: number; height: number; fit: Fit; transparent: boolean },
  image: Buffer,
): Promise<Buffer> {
  return fitCanvas(page, asset, [image], async (surface) => {
    const { fit } = asset;
    if (fit.kind === "box") return surface.evaluate(drawBox, fit.box);
    await surface.evaluate(({ at, cover, width, height }) =>
      cover(at(0), [0, 0, width, height], 0.5),
    );
    if (fit.kind === "tile") {
      await surface.evaluate(tileBlend, "x" as const);
      if (fit.axes === "xy") await surface.evaluate(tileBlend, "y" as const);
    }
  });
}
