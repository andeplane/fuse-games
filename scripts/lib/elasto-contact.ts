import type { Page } from "playwright";
/** The rest layout the renderer assumes, in world units (x right, y up, origin at the bike frame's centre). */
export const LAYOUT = {
  pxPerUnit: 240,
  rearHub: [-0.85, -0.6],
  frontHub: [0.85, -0.6],
  wheelRadius: 0.4,
  head: [0, 0.44],
  headRadius: 0.24,
  /** The frame's body must stay inside this box (x0, y0, x1, y1). */
  frameBody: [-0.75, -0.45, 0.75, 0.35],
} as const;

interface SheetAsset {
  file: string;
  width: number;
  height: number;
  joints?: Record<string, [number, number]>;
}
interface SheetData {
  urls: Record<string, string>;
  layout: typeof LAYOUT;
  assets: SheetAsset[];
}

type LoadedSheet = {
  layout: typeof LAYOUT;
  assets: SheetAsset[];
  images: Record<string, HTMLImageElement>;
};
async function loadSheet({
  urls,
  layout,
  assets,
}: SheetData): Promise<LoadedSheet> {
  const images: Record<string, HTMLImageElement> = {};
  await Promise.all(
    Object.entries(urls).map(
      ([file, src]) =>
        new Promise<void>((resolve, reject) => {
          const image = new Image();
          image.onload = () => {
            images[file] = image;
            resolve();
          };
          image.onerror = reject;
          image.src = src;
        }),
    ),
  );
  return { images, layout, assets };
}
function renderBike({ images, layout, assets }: LoadedSheet) {
  type Point = readonly [number, number];
  /** The bike and rider at rest, at `scale` pixels per world unit with the frame's centre at (ox, oy). */
  const bike = (
    ctx: CanvasRenderingContext2D,
    [ox, oy]: Point,
    scale: number,
    guides: boolean,
  ) => {
    const k = scale / layout.pxPerUnit;
    const at = ([x, y]: Point): [number, number] => [
      ox + x * scale,
      oy - y * scale,
    ];
    const centredAt = (file: string, world: Point, size: number) => {
      const image = images[file];
      if (!image) return;
      const [x, y] = at(world);
      ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
    };
    /** Hangs a piece between two world points by its two joints, scaled evenly to span them. */
    const between = (file: string, a: Point, b: Point) => {
      const image = images[file];
      const joints = Object.values(
        assets.find((asset) => asset.file === file)?.joints ?? {},
      );
      const [ja, jb] = joints;
      if (!image || !ja || !jb) return;
      const [ax, ay] = at(a);
      const [bx, by] = at(b);
      const s = Math.hypot(bx - ax, by - ay) / (jb[0] - ja[0]);
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(Math.atan2(by - ay, bx - ax));
      ctx.scale(s, s);
      ctx.drawImage(image, -ja[0], -ja[1]);
      ctx.restore();
    };
    const line = (a: Point, b: Point) => {
      const [ax, ay] = at(a);
      const [bx, by] = at(b);
      ctx.strokeStyle = "#16e7ff";
      ctx.lineWidth = 10 * k;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    };
    function wheels() {
      const wheel = layout.wheelRadius * 2 * scale;
      line([-0.3, -0.3], layout.rearHub);
      line([0.55, 0.18], layout.frontHub);
      centredAt("wheel.png", layout.rearHub, wheel);
      centredAt("wheel.png", layout.frontHub, wheel);
      const frame = images["frame.png"];
      if (frame)
        ctx.drawImage(
          frame,
          ox - (frame.width * k) / 2,
          oy - (frame.height * k) / 2,
          frame.width * k,
          frame.height * k,
        );
    }
    function drawRider() {
      // An illustrative riding pose; the game poses the rider itself.
      const hip: Point = [-0.36, 0.17];
      const shoulder: Point = [-0.1, 0.34];
      const knee: Point = [0.12, 0.04];
      const foot: Point = [0, -0.3];
      const elbow: Point = [0.2, 0.14];
      const hand: Point = [0.45, 0.28];
      between("thigh.png", hip, knee);
      between("shin.png", knee, foot);
      between("torso.png", hip, shoulder);
      centredAt("head.png", layout.head, layout.headRadius * 2 * scale);
      between("upper-arm.png", shoulder, elbow);
      between("forearm.png", elbow, hand);
    }
    wheels();
    drawRider();
    if (!guides) return;
    ctx.strokeStyle = "rgba(255,228,107,0.9)";
    ctx.lineWidth = 1;
    const circle = (c: Point, r: number) => {
      const [x, y] = at(c);
      ctx.beginPath();
      ctx.arc(x, y, r * scale, 0, Math.PI * 2);
      ctx.stroke();
    };
    circle(layout.rearHub, layout.wheelRadius);
    circle(layout.frontHub, layout.wheelRadius);
    circle(layout.head, layout.headRadius);
    // Where the brief wants the seat top, handlebar grip and footpeg.
    for (const mark of [
      [-0.25, 0.12],
      [0.45, 0.28],
      [0, -0.3],
    ] as const)
      circle(mark, 0.025);
    const [bx0, by0, bx1, by1] = layout.frameBody;
    const [x0, y0] = at([bx0, by1]);
    const [x1, y1] = at([bx1, by0]);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  };
  const navy = "#0b1030";
  const assembled = document.createElement("canvas");
  assembled.width = 768;
  assembled.height = 512;
  const actx = assembled.getContext("2d")!;
  actx.fillStyle = navy;
  actx.fillRect(0, 0, assembled.width, assembled.height);
  bike(actx, [384, 232], layout.pxPerUnit, false);

  const contact = document.createElement("canvas");
  contact.width = 2200;
  contact.height = 2300;
  const ctx = contact.getContext("2d")!;
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, contact.width, contact.height);
  bike(ctx, [550, 420], 400, true);
  bike(ctx, [1650, 420], 400, false);
  ctx.drawImage(assembled, 0, 0, 768, 512, 20, 860, 384, 256);

  return { images, assets, contact, assembled, ctx };
}
function renderSheet({
  images,
  assets,
  contact,
  assembled,
  ctx,
}: ReturnType<typeof renderBike>) {
  function drawTile(
    asset: SheetAsset,
    image: HTMLImageElement,
    [x, y, w, h]: readonly [number, number, number, number],
  ) {
    for (let cy = 0; cy < h; cy += 16)
      for (let cx = 0; cx < w; cx += 16) {
        ctx.fillStyle = (cx + cy) % 32 === 0 ? "#5a5f78" : "#2a2e48";
        ctx.fillRect(
          x + cx,
          y + cy,
          Math.min(16, w - cx),
          Math.min(16, h - cy),
        );
      }
    ctx.drawImage(image, x, y, w, h);
    ctx.strokeStyle = "rgba(255,228,107,0.9)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    for (const [jx, jy] of Object.values(asset.joints ?? {})) {
      ctx.beginPath();
      ctx.arc(
        x + (jx * w) / asset.width,
        y + (jy * w) / asset.width,
        4,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
  }
  // Every file at its own size on a checkerboard, joints marked.
  let x = 20;
  let y = 1140;
  let row = 0;
  for (const asset of assets) {
    const image = images[asset.file];
    if (!image) continue;
    const w = Math.min(asset.width, 512);
    const h = (asset.height * w) / asset.width;
    if (x + w > contact.width - 20) {
      x = 20;
      y += row + 20;
      row = 0;
    }
    drawTile(asset, image, [x, y, w, h]);
    x += w + 20;
    row = Math.max(row, h);
  }
  const png = (canvas: HTMLCanvasElement): string =>
    canvas.toDataURL("image/png").split(",")[1] ?? "";
  return { contact: png(contact), assembled: png(assembled) };
}

export async function renderContact(page: Page, data: SheetData) {
  const loaded = await page.evaluateHandle(loadSheet, data);
  try {
    const bike = await loaded.evaluateHandle(renderBike);
    try {
      const out = await bike.evaluate(renderSheet);
      return {
        contact: Buffer.from(out.contact, "base64"),
        assembled: Buffer.from(out.assembled, "base64"),
      };
    } finally {
      await bike.dispose();
    }
  } finally {
    await loaded.dispose();
  }
}
