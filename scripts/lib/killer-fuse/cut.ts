import {
  CUTS,
  GOLD,
  NAVY,
  SCENERY,
  UNIT_NEUTRALS,
  VIOLET,
} from "../../../games/killer-fuse/art/assets.ts";
import {
  blit,
  bounds,
  boxDown,
  crop,
  despeckle,
  findGrid,
  findSprites,
  hex,
  img,
  isTeam,
  keyOut,
  luma,
  nearest,
  recolour,
  rgbAt,
  snap,
  trim,
  type Img,
  type Rgb,
} from "../../../games/killer-fuse/art/pixel.ts";
import { ART, read, write } from "./io.js";
import { GREEN } from "./colors.js";

const canonical =
  (neutrals: readonly Rgb[], team: boolean) =>
  (c: Rgb): Rgb => {
    if (!team || !isTeam(c)) return nearest(c, neutrals);
    const l = luma(c);
    return GREEN[l > 0.78 ? 3 : l > 0.47 ? 2 : l > 0.24 ? 1 : 0];
  };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** Cuts a generated sheet into its drawings, each sampled on the sheet's art-pixel grid. */
const cutSheet = ({ id, count, key, units }: (typeof CUTS)[number]) => {
  const keyed = keyOut(
    read(`${ART}raw-full/${id}.png`),
    key === "green" ? isTeam : undefined,
  );
  // A logo is one drawing however far apart its letters are.
  const boxes =
    count === 1
      ? [bounds(keyed) ?? { x: 0, y: 0, w: keyed.w, h: keyed.h }]
      : findSprites(keyed, 12, 1200);
  if (boxes.length !== count)
    throw new Error(
      `${id}: expected ${count} drawings, found ${boxes.length}: ${JSON.stringify(boxes)}`,
    );
  const pitch = median(boxes.map((box) => findGrid(keyed, box, 4, 40).pitch));
  const sprites = boxes.map((box) => {
    const grid = findGrid(keyed, box, pitch * 0.985, pitch * 1.015);
    return recolour(
      trim(despeckle(snap(keyed, box, grid))),
      canonical(units ? UNIT_NEUTRALS : SCENERY, key !== "green"),
    );
  });
  const cw = Math.max(...sprites.map((s) => s.w)) + 2;
  const ch = Math.max(...sprites.map((s) => s.h)) + 2;
  const strip = img(cw * sprites.length, ch);
  sprites.forEach((sprite, i) => blit(strip, sprite, i * cw + 1, 1));
  write(`${ART}raw/${id}.png`, strip);
  console.log(
    `${id}: ${sprites.length} drawings, pitch ${pitch.toFixed(2)}, cells ${cw}x${ch}`,
  );
};

/** Dark, low-contrast palettes for the three background layers, far to near. */
const BACKDROPS: Record<string, { palette: readonly Rgb[]; keyed: boolean }> = {
  "bg-far": {
    palette: [
      NAVY.void,
      hex("#030a1c"),
      NAVY.deep,
      hex("#081029"),
      VIOLET[0],
    ].map((c, i) => (i === 4 ? hex("#130f33") : c)),
    keyed: false,
  },
  "bg-mid": {
    palette: [
      NAVY.deep,
      hex("#081029"),
      NAVY.night,
      hex("#0e1a40"),
      hex("#1a1446"),
      hex("#0a2c4a"),
      hex("#3a0f38"),
    ],
    keyed: true,
  },
  "bg-near": {
    palette: [
      NAVY.night,
      hex("#0e1a40"),
      NAVY.dusk,
      hex("#17275a"),
      VIOLET[0],
      GOLD[0],
    ],
    keyed: true,
  },
};

/** Crops a 3:2 generation to 16:9 and averages it down to the game's 480 by 270, onto a layer's palette. */
const cutBackdrop = (id: string) => {
  const spec = BACKDROPS[id];
  if (!spec) throw new Error(`no backdrop ${id}`);
  const full = read(`${ART}raw-full/${id}.png`);
  const h = Math.round((full.w * 9) / 16);
  // The skyline and the frame are anchored to the bottom edge; the far sky is centred.
  const top = id === "bg-far" ? Math.floor((full.h - h) / 2) : full.h - h;
  const source = crop(spec.keyed ? keyOut(full) : full, 0, top, full.w, h);
  const small = recolour(boxDown(source, 480, 270), (c) =>
    nearest(c, spec.palette),
  );
  write(`${ART}raw/${id}.png`, small);
  console.log(`${id}: 480x270, ${spec.palette.length} colours`);
};

/** Reduces `m` to at most `count` colours by median cut; used only for the cover, which has its own palette. */
const medianCut = (m: Img, count: number): Img => {
  const pixels: Rgb[] = [];
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) pixels.push(rgbAt(m, x, y));
  let boxes: Rgb[][] = [pixels];
  while (boxes.length < count) {
    let widest = 0;
    let channel = 0;
    let range = -1;
    boxes.forEach((box, i) => {
      for (let c = 0; c < 3; c++) {
        let lo = 255;
        let hi = 0;
        for (const p of box) {
          lo = Math.min(lo, p[c] ?? 0);
          hi = Math.max(hi, p[c] ?? 0);
        }
        // Weight by population so big flat areas do not hoard entries, small bright ones still get some.
        const score = (hi - lo) * Math.sqrt(box.length);
        if (box.length > 1 && score > range) {
          range = score;
          widest = i;
          channel = c;
        }
      }
    });
    if (range <= 0) break;
    const box = [...(boxes[widest] ?? [])].sort(
      (a, b) => (a[channel] ?? 0) - (b[channel] ?? 0),
    );
    const mid = Math.floor(box.length / 2);
    boxes = [
      ...boxes.slice(0, widest),
      box.slice(0, mid),
      box.slice(mid),
      ...boxes.slice(widest + 1),
    ];
  }
  const palette = boxes.map((box): Rgb => {
    const sum = [0, 0, 0];
    for (const p of box)
      for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (p[c] ?? 0);
    return [
      Math.round((sum[0] ?? 0) / box.length),
      Math.round((sum[1] ?? 0) / box.length),
      Math.round((sum[2] ?? 0) / box.length),
    ];
  });
  return recolour(m, (c) => nearest(c, palette));
};

const cutCover = () => {
  const small = medianCut(
    boxDown(read(`${ART}raw-full/cover.png`), 256, 256),
    40,
  );
  write(`${ART}raw/cover.png`, small);
  console.log("cover: 256x256, 40 colours");
};

export function cutAssets(wanted: (id: string) => boolean) {
  for (const spec of CUTS) if (wanted(spec.id)) cutSheet(spec);
  for (const id of Object.keys(BACKDROPS)) if (wanted(id)) cutBackdrop(id);
  if (wanted("cover")) cutCover();
}
