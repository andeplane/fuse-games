import { Img } from "./image.js";

// prettier-ignore
const GLYPH: Readonly<Record<string, readonly string[]>> = {
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
};
// prettier-ignore
const LOGO_BAND = ["#ffffff", "#ffffff", "#f0f6ff", "#d8e8f8", "#c4d8f0", "#acc4e4", "#94b0d8", "#7c98c4", "#5a7098",
  "#2a3450", "#2a3450", "#c86a20", "#e08830", "#f0a040", "#f8b850", "#fcc860", "#ffd878", "#ffe090", "#ffe8a8",
  "#fff0c0", "#fff8d8"];

type Mask = (x: number, y: number) => boolean;

const SCALE = 3;
const COLUMNS = 5;
const ROWS = 7;
const SPACE = 8;
const ADVANCE = COLUMNS * SCALE + 3;

function letterMask(text: string, { w, h }: Img): Mask {
  const mask = new Uint8Array(w * h);
  let cx = 3;
  for (const ch of text) {
    if (ch === " ") {
      cx += SPACE;
      continue;
    }
    GLYPH[ch]?.forEach((row, j) => {
      for (let i = 0; i < COLUMNS; i++)
        if (row.charAt(i) === "1")
          for (let a = 0; a < SCALE; a++)
            for (let b = 0; b < SCALE; b++)
              mask[(2 + j * SCALE + b) * w + cx + i * SCALE + a] = 1;
    });
    cx += ADVANCE;
  }
  const M = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  return M;
}

function shadow(img: Img, M: Mask) {
  const { w, h } = img;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let d = 1; d <= 3; d++)
        if (M(x - d, y - d) && !M(x, y)) {
          img.px(x, y, d === 3 ? "#101010" : "#3a1c0c");
          break;
        }
}

function outline(img: Img, M: Mask) {
  const { w, h } = img;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (
        !M(x, y) &&
        (M(x - 1, y) ||
          M(x + 1, y) ||
          M(x, y - 1) ||
          M(x, y + 1) ||
          M(x - 1, y - 1) ||
          M(x + 1, y + 1) ||
          M(x + 1, y - 1) ||
          M(x - 1, y + 1))
      )
        img.px(x, y, "#101010");
}

/**
 * Chrome-and-gold block lettering with a dark drop shadow, for the letters of "FUSE FRONT" and spaces; other
 * characters are skipped (their advance is kept).
 */
export function logo(text: string): Img {
  let w = 8;
  for (const ch of text) w += ch === " " ? SPACE : ADVANCE;
  const h = ROWS * SCALE + 8;
  const img = new Img(w, h);
  const M = letterMask(text, img);
  shadow(img, M);
  outline(img, M);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (M(x, y)) {
        const c = LOGO_BAND[Math.min(LOGO_BAND.length - 1, y - 2)];
        img.px(
          x,
          y,
          (!M(x - 1, y) || !M(x, y - 1)) && y - 2 > 10 ? "#fff8e0" : c,
        );
      }
  return img;
}
