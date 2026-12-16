import { NAVY } from "../../../games/killer-fuse/art/assets.ts";
import {
  blit,
  crop,
  img,
  outline,
  type Img,
  type Rgb,
} from "../../../games/killer-fuse/art/pixel.ts";
import { OUT, write } from "./io.js";

/** Outlines a cell in place (the outline lands on the cell's own empty border pixels). */
export const outlined = (cell: Img, colour: Rgb = NAVY.void): Img =>
  crop(outline(cell, colour), 1, 1, cell.w, cell.h);

const sheetOf = (cells: Img[], columns: number): Img => {
  const first = cells[0] ?? img(1, 1);
  const sheet = img(
    first.w * columns,
    first.h * Math.ceil(cells.length / columns),
  );
  cells.forEach((cell, i) =>
    blit(
      sheet,
      cell,
      (i % columns) * first.w,
      Math.floor(i / columns) * first.h,
    ),
  );
  return sheet;
};

export const centred = (m: Img, w: number, h: number): Img => {
  const cell = img(w, h);
  blit(cell, m, Math.floor((w - m.w) / 2), Math.floor((h - m.h) / 2));
  return cell;
};

// ---------------------------------------------------------------------------------------------------------------
// manifest

interface Entry {
  file: string;
  width: number;
  height: number;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  /** Frame index by name; frames run left to right, then top to bottom. */
  frames: Record<string, number>;
  /** The pixel of a frame the game places at the thing's position. */
  anchor: [number, number];
  [extra: string]: unknown;
}

export const assets: Record<string, Entry> = {};
/** The cells of every sheet written, for the previews. */
export const built: Record<string, Img[]> = {};

/** Writes a sheet of equal cells and records it. */
export const emit = (
  id: string,
  file: string,
  cells: Img[],
  names: readonly string[],
  anchor: [number, number],
  extra: Record<string, unknown> = {},
  columns = cells.length,
) => {
  const sheet = sheetOf(cells, columns);
  const first = cells[0] ?? img(1, 1);
  write(`${OUT}${file}`, sheet);
  built[id] = cells;
  assets[id] = {
    file,
    width: sheet.w,
    height: sheet.h,
    frameWidth: first.w,
    frameHeight: first.h,
    frameCount: cells.length,
    frames: Object.fromEntries(names.map((name, i) => [name, i])),
    anchor,
    ...extra,
  };
  return sheet;
};
