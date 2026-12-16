import type { JSHandle, Page } from "playwright";

type CanvasSpec = { width: number; height: number; transparent: boolean };
type Sources = { urls: string[]; width: number; height: number };

/** Runs in Chromium. Keep decoded images and fitted pixels on the page until encoding. */
async function loadCanvas({ urls, width, height }: Sources) {
  const load = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  const imgs = await Promise.all(urls.map(load));
  const at = (i: number): HTMLImageElement => {
    const img = imgs[i];
    if (!img) throw new Error(`missing source image ${i}`);
    return img;
  };
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  /** Draws `img` scaled to cover the box, anchored by `ay` (0 = keep top, 1 = keep bottom). */
  const cover = (
    img: HTMLImageElement,
    [x, y, w, h]: readonly [number, number, number, number],
    ay: number,
  ) => {
    const s = Math.max(w / img.width, h / img.height);
    const sw = w / s;
    const sh = h / s;
    ctx.drawImage(
      img,
      (img.width - sw) / 2,
      (img.height - sh) * ay,
      sw,
      sh,
      x,
      y,
      w,
      h,
    );
  };

  return { canvas, ctx, at, width, height, cover };
}
export type ArtCanvas = Awaited<ReturnType<typeof loadCanvas>>;
export async function fitCanvas(
  page: Page,
  asset: CanvasSpec,
  images: Buffer[],
  draw: (surface: JSHandle<ArtCanvas>) => Promise<void>,
) {
  const urls = images.map(
    (image) => `data:image/png;base64,${image.toString("base64")}`,
  );

  const surface = await page.evaluateHandle(loadCanvas, {
    urls,
    width: asset.width,
    height: asset.height,
  });
  try {
    await draw(surface);
    const out = await surface.evaluate(({ canvas }, opaque) => {
      // Opaque art ships as WebP (about a tenth of the PNG's size, which matters on phones); sprites keep PNG alpha.
      return (
        (opaque
          ? canvas.toDataURL("image/webp", 0.9)
          : canvas.toDataURL("image/png")
        ).split(",")[1] ?? ""
      );
    }, !asset.transparent);
    return Buffer.from(out, "base64");
  } finally {
    await surface.dispose();
  }
}
