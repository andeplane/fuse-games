import { deflateSync, inflateSync } from "node:zlib";
import { img, put, type Img } from "./bitmap.ts";

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, body: Uint8Array) => {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, "latin1");
  out.set(body, 8);
  out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
  return out;
};

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const PALETTE_CAPACITY = 256;
const packed = (m: Img, i: number): number => {
  const a = m.d[i + 3] ?? 0;
  if (!a) return 0; // Ignore hidden RGB channels of fully transparent pixels.
  return (
    (((m.d[i] ?? 0) << 24) |
      ((m.d[i + 1] ?? 0) << 16) |
      ((m.d[i + 2] ?? 0) << 8) |
      a) >>>
    0
  );
};

function paletteFor(m: Img) {
  const colours = new Map<number, number>();
  for (let offset = 0; offset < m.w * m.h * 4; offset += 4) {
    const key = packed(m, offset);
    if (colours.has(key)) continue;
    if (colours.size === PALETTE_CAPACITY) return undefined;
    colours.set(key, colours.size);
  }
  return colours;
}

function indexedChunks(m: Img, colours: Map<number, number>) {
  const palette = Buffer.alloc(colours.size * 3);
  const trns = Buffer.alloc(colours.size);
  for (const [key, index] of colours) {
    palette[index * 3] = key >>> 24;
    palette[index * 3 + 1] = (key >>> 16) & 255;
    palette[index * 3 + 2] = (key >>> 8) & 255;
    trns[index] = key & 255;
  }
  const rows = Buffer.alloc((m.w + 1) * m.h);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const i = (y * m.w + x) * 4;

      rows[y * (m.w + 1) + 1 + x] = colours.get(packed(m, i)) ?? 0;
    }
  return { rows, extra: [chunk("PLTE", palette), chunk("tRNS", trns)] };
}

function rgbaChunks(m: Img) {
  const rows = Buffer.alloc((m.w * 4 + 1) * m.h);
  for (let y = 0; y < m.h; y++)
    rows.set(
      m.d.subarray(y * m.w * 4, (y + 1) * m.w * 4),
      y * (m.w * 4 + 1) + 1,
    );

  return { rows, extra: [] };
}
/**
 * Encodes as an indexed PNG when the image has at most 256 colours (every game sprite does: a few bytes per
 * frame), else as RGBA.
 */
export const encodePng = (m: Img): Buffer => {
  const colours = paletteFor(m);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(m.w, 0);
  head.writeUInt32BE(m.h, 4);
  head[8] = 8;

  head[9] = colours ? 3 : 6;
  const { rows, extra } = colours ? indexedChunks(m, colours) : rgbaChunks(m);
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", head),
    ...extra,
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", new Uint8Array()),
  ]);
};

function readChunks(file: Uint8Array) {
  const buf = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  let w = 0;
  let h = 0;
  let type = 0;
  let palette: Buffer | undefined;
  let trns: Buffer | undefined;
  const data: Buffer[] = [];
  for (let p = 8; p < buf.length;) {
    const length = buf.readUInt32BE(p);
    const name = buf.toString("latin1", p + 4, p + 8);
    const body = buf.subarray(p + 8, p + 8 + length);
    if (name === "IHDR") {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      type = body[9] ?? 0;
      if (body[8] !== 8 || body[12] !== 0)
        throw new Error("only 8-bit non-interlaced PNGs are supported");
    }
    if (name === "PLTE") palette = body;
    if (name === "tRNS") trns = body;
    if (name === "IDAT") data.push(body);
    p += length + 12;
  }
  const channels = [1, 0, 3, 1, 2, 0, 4][type] ?? 0;
  if (!channels) throw new Error(`unsupported PNG colour type ${type}`);

  return { w, h, type, channels, palette, trns, data };
}
type Png = ReturnType<typeof readChunks>;

interface Scanline {
  line: Uint8Array;
  prev: Uint8Array;
  channels: number;
}

/** Recover a filtered byte using its left, upper and upper-left neighbours. */
function predictor(
  filter: number,
  { line, prev, channels }: Scanline,
  i: number,
) {
  const a = i >= channels ? (line[i - channels] ?? 0) : 0;
  const b = prev[i] ?? 0;
  if (filter === 1) return a;
  if (filter === 2) return b;
  if (filter === 3) return (a + b) >> 1;
  if (filter !== 4) return 0;
  const c = i >= channels ? (prev[i - channels] ?? 0) : 0;
  const pa = Math.abs(b - c),
    pb = Math.abs(a - c),
    pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function unfilter(scan: Scanline, raw: Buffer, y: number) {
  const { line } = scan;
  const offset = y * (line.length + 1);
  const filter = raw[offset] ?? 0;
  for (let i = 0; i < line.length; i++) {
    const value = raw[offset + 1 + i] ?? 0;
    line[i] = (value + predictor(filter, scan, i)) & 255;
  }
}

function writeRow(
  out: Img,
  y: number,
  line: Uint8Array,
  { type, palette, trns, channels, w }: Png,
) {
  for (let x = 0; x < w; x++) {
    const i = x * channels;
    const v = line[i] ?? 0;
    switch (type) {
      case 0:
        put(out, x, y, [v, v, v]);
        break;
      case 2:
        put(out, x, y, [v, line[i + 1] ?? 0, line[i + 2] ?? 0]);
        break;
      case 3:
        put(
          out,
          x,
          y,
          [
            palette?.[v * 3] ?? 0,
            palette?.[v * 3 + 1] ?? 0,
            palette?.[v * 3 + 2] ?? 0,
          ],
          trns && v < trns.length ? (trns[v] ?? 255) : 255,
        );
        break;
      case 4:
        put(out, x, y, [v, v, v], line[i + 1] ?? 0);
        break;
      default:
        put(
          out,
          x,
          y,
          [v, line[i + 1] ?? 0, line[i + 2] ?? 0],
          line[i + 3] ?? 0,
        );
    }
  }
}

/** Decodes a non-interlaced 8-bit PNG (grey, RGB, palette, grey+alpha or RGBA): what image models and we write. */
export const decodePng = (file: Uint8Array): Img => {
  const png = readChunks(file);
  const { w, h, data, channels } = png;
  const raw = inflateSync(Buffer.concat(data));
  const stride = w * channels;
  const out = img(w, h);
  const scan = {
    line: new Uint8Array(stride),
    prev: new Uint8Array(stride),
    channels,
  };
  for (let y = 0; y < h; y++) {
    unfilter(scan, raw, y);
    writeRow(out, y, scan.line, png);
    scan.prev.set(scan.line);
  }
  return out;
};
