import {
  CREAM,
  GOLD,
  INK,
  SNAIL,
  TAN,
  VIOLET,
} from "../../../games/killer-fuse/art/assets.ts";
import {
  alpha,
  crop,
  hex,
  img,
  put,
  recolour,
  rgbAt,
  type Img,
  type Rgb,
} from "../../../games/killer-fuse/art/pixel.ts";
import { same, isShell } from "./colors.js";
import { centreOf, alignedFrames } from "./frames.js";
import { outlined, emit } from "./sheets.js";

/** How far along the snail's shell, from its back to its front, the rider sits. */
const SNAIL_SEAT = 0.62;
/** The first column of the snail's neck and head in its cell: everything from here on turns red when it eats. */
const SNAIL_HEAD = 26;
const SNAIL_RED: readonly [Rgb, Rgb, Rgb] = [
  hex("#8c1c2c"),
  hex("#e23b3b"),
  hex("#ff8a70"),
];
function jawOf(plain: Img[], eating: number): [number, number] {
  const mouth = centreOf(
    crop(
      plain[eating] ?? img(1, 1),
      SNAIL_HEAD,
      0,
      SNAIL.cell[0],
      SNAIL.cell[1],
    ),
    (c) => same(c, INK),
  );
  const jaw: [number, number] = [
    SNAIL_HEAD + Math.round(mouth.x),
    Math.round(mouth.y),
  ];
  return jaw;
}
function eatingCell(cell: Img, jaw: [number, number]): Img {
  const out = img(cell.w, cell.h);
  for (let y = 0; y < cell.h; y++)
    for (let x = 0; x < cell.w; x++) {
      if (!alpha(cell, x, y)) continue;
      const c = rgbAt(cell, x, y);
      const head = x >= SNAIL_HEAD;
      put(
        out,
        x,
        y,
        head && same(c, CREAM)
          ? SNAIL_RED[1]
          : head && same(c, TAN)
            ? SNAIL_RED[0]
            : c,
      );
    }
  for (const [dx, dy] of [
    [3, -2],
    [4, -1],
    [3, 3],
    [4, 2],
  ] as const)
    put(out, Math.min(cell.w - 2, jaw[0] + dx), jaw[1] + dy, SNAIL_RED[2]);
  return out;
}
// The rider sits astride the front of the shell, drawn behind the snail so the shell hides its legs: the saddle
// is where its soles go, six rows under the shell's top edge there.
function saddleOf(cell: Img): [number, number] {
  let left = cell.w;
  let right = 0;
  for (let y = 0; y < cell.h; y++)
    for (let x = 0; x < cell.w; x++)
      if (alpha(cell, x, y) && isShell(rgbAt(cell, x, y))) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
  const x = Math.round(left + (right - left) * SNAIL_SEAT);
  let top = 0;
  while (top < cell.h && !alpha(cell, x, top)) top++;
  return [x, top + 6];
}
export const buildSnail = () => {
  // The generated saddle is gold, which now means speed: it becomes part of the shell.
  const plain = alignedFrames(SNAIL, isShell).map((cell) =>
    recolour(cell, (c) => (GOLD.some((g) => same(g, c)) ? VIOLET[2] : c)),
  );
  // Eating, the snail's head and neck flush red and two claws close over its mouth.
  const eating = SNAIL.frames.indexOf("eat");
  const jaw = jawOf(plain, eating);
  const cells = plain.map((cell, i) =>
    i === eating ? eatingCell(cell, jaw) : cell,
  );
  const saddles = cells.map(saddleOf);
  emit(
    "snail",
    "snail.png",
    cells.map((cell) => outlined(cell)),
    SNAIL.frames,
    [Math.floor(SNAIL.cell[0] / 2), SNAIL.cell[1] - 1],
    {
      animations: SNAIL.animations,
      // Where the rider's soles go in each frame.
      saddle: saddles,
      // Centre of the mouth in `eat`: put the worker being eaten there.
      mouth: jaw,
      note: "`eat` has a red head and claws: draw the victim at `mouth`, then the snail over it. Faces right; the anchor is under the shell, so the body stretches ahead of it. Draw the rider first with its anchor on `saddle`, then the snail over it: the rider sits astride, its legs hidden behind the shell.",
    },
  );
};
