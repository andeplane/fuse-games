import type { Page } from "playwright";
import { fitCanvas, type ArtCanvas } from "./art-canvas.js";
export type Fit = "court" | "sprite" | "ball" | "cover";
export const COURT_SAND_Y = 1000;
function drawCourt(
  { ctx, width, height, at, cover }: ArtCanvas,
  sandY: number,
) {
  const sky = at(0);
  const sand = at(1);
  // Muted so the blobs, ball and net read clearly against it.
  ctx.filter = "saturate(0.8) brightness(0.78)";
  cover(sky, [0, 0, width, sandY], 1);
  ctx.filter = "saturate(0.8) brightness(0.72)";
  cover(sand, [0, sandY, width, height - sandY], 0);
  ctx.filter = "none";
  // A soft shade under the edge and a thin neon lip keep the flat sand line crisp at game scale.
  const shade = ctx.createLinearGradient(0, sandY, 0, sandY + 60);
  shade.addColorStop(0, "rgba(255,255,255,0.10)");
  shade.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, sandY, width, 60);
  const lip = ctx.createLinearGradient(0, 0, width, 0);
  lip.addColorStop(0, "rgba(22,231,255,0.55)");
  lip.addColorStop(0.5, "rgba(255,228,107,0.45)");
  lip.addColorStop(1, "rgba(255,46,157,0.55)");
  ctx.fillStyle = lip;
  ctx.fillRect(0, sandY, width, 3);
}
function drawSprite({ ctx, width, height, at }: ArtCanvas, mode: Fit) {
  const bbox = (img: HTMLImageElement) => {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const cx = c.getContext("2d")!;
    cx.drawImage(img, 0, 0);
    const { data } = cx.getImageData(0, 0, img.width, img.height);

    let x0 = img.width,
      y0 = img.height,
      x1 = -1,
      y1 = -1;
    for (let pixel = 0; pixel < img.width * img.height; pixel++) {
      if ((data[pixel * 4 + 3] ?? 0) <= 24) continue;
      const x = pixel % img.width,
        y = Math.floor(pixel / img.width);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };
  const img = at(0);
  const b = bbox(img);

  const sprite = mode === "sprite";
  const s = Math.min((sprite ? width * 0.85 : width) / b.w, height / b.h);
  const w = b.w * s,
    h = b.h * s;
  ctx.drawImage(
    img,
    b.x,
    b.y,
    b.w,
    b.h,
    (width - w) / 2,
    sprite ? height - h : (height - h) / 2,
    w,
    h,
  );
}
/** Fits images in a headless page's canvas: crops, trims transparent margins and scales to the asset's exact size. */
export async function fit(
  page: Page,
  asset: { width: number; height: number; fit: Fit; transparent: boolean },
  images: Buffer[],
): Promise<Buffer> {
  return fitCanvas(page, asset, images, async (surface) => {
    if (asset.fit === "court") return surface.evaluate(drawCourt, COURT_SAND_Y);
    if (asset.fit === "cover")
      return surface.evaluate(({ at, cover, width, height }) =>
        cover(at(0), [0, 0, width, height], 0.5),
      );
    return surface.evaluate(drawSprite, asset.fit);
  });
}
