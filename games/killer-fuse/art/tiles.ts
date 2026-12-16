import { FROST, GOLD, ICE, NAVY, VIOLET } from "./assets.ts";
import { blit, fromRows, img, type Img, type Rgb } from "./pixel.ts";
// Tiles (8 by 8)

const TILE_KEY: Record<string, Rgb> = {
  L: VIOLET[3],
  V: VIOLET[2],
  v: VIOLET[1],
  u: VIOLET[0],
  B: NAVY.slate,
  D: NAVY.dusk,
  N: NAVY.night,
  S: NAVY.steel,
  g: GOLD[2],
  G: GOLD[3],
  o: GOLD[1],
  c: FROST,
  w: ICE,
};

/** Slate plating with a honeycomb pressed into it; it tiles in both directions. */
const BODY = [
  "NBBBBBBB",
  "NBBBBBBB",
  "BNBBBBBN",
  "BBNNSNNB",
  "BBBBNBBB",
  "BBBBNBBB",
  "BBBNBNBB",
  "SNNBBBNN",
];

const withRows = (base: readonly string[], rows: Record<number, string>) =>
  base.map((row, y) => rows[y] ?? row);

/** Replaces columns of a tile: `cols[x]` is that column top to bottom, with a space keeping what is there. */
const columns = (base: readonly string[], cols: Record<number, string>) =>
  base.map((row, y) =>
    [...row]
      .map((ch, x) => {
        const to = cols[x]?.[y] ?? " ";
        return ch === "." || to === " " ? ch : to;
      })
      .join(""),
  );

const corner = (rows: readonly string[], [x, y]: readonly [number, number]) =>
  rows.map((row, j) =>
    j === y ? row.slice(0, x) + "." + row.slice(x + 1) : row,
  );

/** The neon edge every walkable top has: a light tube on a dark seam. */
const NEON = { 0: "LLLLLwLL", 1: "VVVVVVVV", 2: "uuuuuuuu" };
/** The underside of a platform: a dark lip and its shadow. */
const UNDER = { 6: "DDDDDDDD", 7: "NNNNNNNN" };

const TOP = withRows(BODY, NEON);
const BOTTOM = withRows(BODY, UNDER);
/** A floating platform, 7 rows: the neon edge, three rows of plating, a dark lip and a fringe hanging under it. */
const SLAB = [
  "LLLLLwLL",
  "VVVVVVVV",
  "BNBBBBBN",
  "BBNNSNNB",
  "DDDDvDDD",
  "NNNNNNNN",
  ".u...N.u",
  "",
];
/** The ground, 5 rows: a pale rail the snail crawls on over a thin band of plating. */
const TRACK = [
  "ccccwccc",
  "VVVVVVVV",
  "BBNBBBBN",
  "DDDDDDDD",
  "NNNNNNNN",
  "",
  "",
  "",
];
/** Steel end caps: a lit one on the left, a shaded one on the right, each with a rivet. */
const CAP_LEFT = { 0: "LcSSSSSS", 1: "wScSSgSS" };
const CAP_RIGHT = { 6: "LSSSSoSD", 7: "LDDDDDDN" };
const capped = (rows: readonly string[], side: "left" | "right") =>
  side === "left"
    ? corner(columns(rows, CAP_LEFT), [0, 0])
    : corner(columns(rows, CAP_RIGHT), [7, 0]);
/** A platform's end: the corner pixels rounded off, a steel cap down the edge. */
const slabCap = (side: "left" | "right") =>
  side === "left"
    ? [
        ".cLLLLLL",
        "wSVVVVVV",
        "SSBBBBBN",
        "SBNNSNNB",
        "DDDDvDDD",
        ".NNNNNNN",
        "...u...N",
        "",
      ]
    : [
        "LLLLLLL.",
        "VVVVVVSD",
        "BNBBBBSD",
        "BBNNSNBD",
        "DDDDvDDN",
        "NNNNNNN.",
        ".u..N...",
        "",
      ];

/** The tiles of the platform set by name; the sheet lays them out in this order, 8 by 8 each. */
export const TILES: Record<string, readonly string[]> = {
  topLeft: capped(TOP, "left"),
  top: TOP,
  topRight: capped(TOP, "right"),
  left: columns(BODY, { 0: "SSSSSSSS", 1: "cSSSSSSS" }),
  middle: BODY,
  right: columns(BODY, { 6: "DDDDDDDD", 7: "NNNNNNNN" }),
  bottomLeft: corner(columns(BOTTOM, { 0: "SSSSSSDN" }), [0, 7]),
  bottom: BOTTOM,
  bottomRight: corner(columns(BOTTOM, { 7: "NNNNNNNN" }), [7, 7]),
  // A floating platform, 7 rows drawn: neon top, plating, shadowed underside and a fringe.
  slabLeft: slabCap("left"),
  slab: SLAB,
  slabRight: slabCap("right"),
  // The thin one-way ledge: only its top five rows are drawn, a light tube on struts.
  ledgeLeft: [
    ".cLLLLLL",
    "SVVVVVVV",
    ".uuuuuuu",
    "..D...D.",
    "..N.....",
    "",
    "",
    "",
  ],
  ledge: [
    "LLLLLwLL",
    "VVVVVVVV",
    "uuuuuuuu",
    "..D...D.",
    "......N.",
    "",
    "",
    "",
  ],
  ledgeRight: [
    "LLLLLLL.",
    "VVVVVVVD",
    "uuuuuuu.",
    "..D...D.",
    "..N.....",
    "",
    "",
    "",
  ],
  // Variety for long runs: a circuit node, a lit hex cell and a lamp in the neon edge.
  middleNode: withRows(BODY, { 3: "BBDoGoDB", 4: "BBBBoBBB" }),
  middleCell: [
    "DBBBBBBB",
    "DBBBBBBB",
    "BDBBBBBD",
    "BBDDvDDB",
    "BBBvLvBB",
    "BBBBvBBB",
    "BBBDBDBB",
    "BDDBBBDD",
  ],
  topLamp: withRows(TOP, { 0: "LLLGGLLL", 1: "VVVggVVV", 2: "uuuoouuu" }),
  slabLamp: withRows(SLAB, { 0: "LLwwwLLL", 6: "..u.N..." }),
  // The ground, 5 rows drawn: the snail crawls along it.
  track: TRACK,
  trackLeft: withRows(TRACK, { 0: ".cccwccc", 4: ".NNNNNNN" }),
  trackRight: withRows(TRACK, { 0: "ccccwcc.", 4: "NNNNNNN." }),
  // The ground with a glint, for every few tiles of a long run.
  trackLamp: withRows(TRACK, { 0: "ccwwwccc", 2: "BNBBBNBB" }),
};

export const tile = (name: string): Img => {
  const rows = TILES[name];
  if (!rows) throw new Error(`no tile ${name}`);
  const m = img(8, 8);
  blit(m, fromRows(rows, TILE_KEY), 0, 0);
  return m;
};
