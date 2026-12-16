/**
 * Killer Fuse's units and props at arcade scale, pixelled by hand: a Worker is 8 by 13 on a 480 by 270 screen, so
 * every pixel is placed here rather than generated. Units are drawn without their outline in a team ramp the caller
 * passes (the pipeline passes its stand-in green and recolours per team); `scripts/killer-fuse-art.ts` outlines
 * them and lays them out into sheets.
 */
import {
  CREAM,
  FROST,
  GOLD,
  ICE,
  INK,
  LIME,
  NAVY,
  TEAMS,
  VIOLET,
  WHITE,
  type Ramp,
} from "./assets.ts";
import {
  blit,
  crop,
  fromRows,
  img,
  put,
  rect,
  type Img,
  type Rgb,
} from "./pixel.ts";

import { hash } from "./bitmap.ts";
import {
  UNIT_SPECS,
  unitLayout,
  unitFrame,
  type UnitSpec,
  type UnitFrame,
} from "./unit-sprites.ts";
const VOID = NAVY.void;
export {
  UNIT_SPECS,
  unitLayout,
  unitFrame,
  carrySpot,
  type UnitSpec,
  type UnitFrame,
} from "./unit-sprites.ts";

// ---------------------------------------------------------------------------------------------------------------
// Berries and piles

const BERRY_KEY: Record<string, Rgb> = {
  h: LIME[3],
  b: LIME[2],
  s: LIME[1],
  d: LIME[0],
};

const BERRY = [".hbb.", "hbbbs", "bbbbs", "bbbsd", ".ssd."];

/** The berry, 5 by 5 with its own dark rim (no outline): on a pile, carried, and two rolling frames. */
export const berries = (): Img[] =>
  [
    BERRY,
    BERRY,
    [".bbs.", "bbbbs", "hbbbd", "bhbsd", ".bss."],
    [".ssd.", "bbbsd", "bbbbs", "hbbbs", ".hbb."],
  ].map((rows) => fromRows(rows, BERRY_KEY));

/**
 * Top-left corners of a pile's six berries (5 by 5 each), stacked 3-2-1; the first `n` are the ones left when `n`
 * remain, so the top berry goes first.
 */
export const PILE = {
  cell: [27, 18] as const,
  slots: [
    [6, 9],
    [11, 9],
    [16, 9],
    [9, 5],
    [14, 5],
    [11, 1],
  ] as readonly (readonly [number, number])[],
};

/** A berry pile with `count` berries left (0 to 6) on its leaf, without its outline. */
export const pile = (count: number): Img => {
  const [w, h] = PILE.cell;
  const m = img(w, h);
  // The leaf: 25 wide, flat under the berries, its two tips curling up.
  for (let x = 1; x < w - 1; x++) {
    const dx = Math.abs(x - 13);
    const top = 13 - Math.max(0, Math.floor((dx - 7) / 3));
    const bottom = 16 - Math.floor(dx / 3.5);
    for (let y = top; y <= Math.max(top, bottom); y++)
      put(
        m,
        x,
        y,
        y === top ? VIOLET[3] : y === top + 1 ? VIOLET[2] : VIOLET[1],
      );
  }
  rect(m, 13, 14, 1, 3, VIOLET[0]);
  const berry = berries()[0] ?? img(1, 1);
  PILE.slots.slice(0, count).forEach(([x, y]) => blit(m, berry, x, y));
  return m;
};

// ---------------------------------------------------------------------------------------------------------------
// Hive

/** The three hive walls, by the map's time of day: width and height including the outline. */
export const HIVE_SIZES = {
  day: [54, 54],
  dusk: [59, 79],
  night: [85, 51],
} as const;

/**
 * The day map's hole centres relative to the hive's anchor (bottom centre, on the floor), for Cyan: five columns of
 * 2-3-2-3-2. Only the mock scene uses them; in the game the engine places the holes.
 */
export const HIVE_HOLES: readonly (readonly [number, number])[] = [
  -14, -7, 0, 7, 14,
].flatMap((x, column) =>
  (column % 2 ? [14, 24, 34] : [19, 29]).map((up): [number, number] => [
    x,
    -up,
  ]),
);

const HOLE_ROWS = [".xxx.", "xxxxx", "xxxxx", "xxxxx", ".xxx."];

/** A hive hole, 5 by 5: empty, or holding a berry. */
export const hiveHole = (filled: boolean): Img =>
  filled ? fromRows(BERRY, BERRY_KEY) : fromRows(HOLE_ROWS, { x: VOID });

/** A hive: a flat wall in the team's colour, standing on the floor; the holes are drawn over it. */
export const hive = (team: Ramp, [w, h]: readonly [number, number]): Img => {
  const m = img(w, h);
  // The bottom row stays empty: it is the anchor row, which lands on the floor.
  rect(m, 0, 0, w, h - 1, VOID);
  rect(m, 1, 1, w - 2, h - 2, team[1]);
  rect(m, 2, 2, w - 4, h - 3, team[0]);
  // A lit top edge, and short strokes of grain so the wall is not a flat block.
  rect(m, 1, 1, w - 2, 1, team[2]);
  for (let y = 4; y < h - 3; y += 3)
    for (let x = 3; x < w - 5; x++)
      if (hash([x, y]) < 0.16)
        rect(m, x, y, 2 + Math.floor(hash([y, x]) * 2), 1, team[1]);
  return m;
};

// ---------------------------------------------------------------------------------------------------------------
// Eggs

const EGG: Record<string, readonly string[]> = {
  full: [
    "...WW...",
    "..WWWw..",
    ".WWWwww.",
    ".WWwwww.",
    "WWWwwwwi",
    "WWwwwwwi",
    "tWwwtwti",
    "wttwttwt",
    "wwtwwtii",
    "wwwwwwii",
    "wwwwwiii",
    ".wwwiii.",
    ".iiiiif.",
    "..ifff..",
  ],
  cracked: [
    "...WW...",
    "..WWxw..",
    ".WWxwww.",
    ".WWwxww.",
    "WWWxwwwi",
    "WWxwwxwi",
    "tWxwtxti",
    "wtxxttxt",
    "wwtxwxii",
    "wwxwwxii",
    "wxwwwixi",
    ".wwxiii.",
    ".iiixif.",
    "..ifff..",
  ],
  broken: [
    "........",
    "........",
    "........",
    "........",
    "........",
    "........",
    "........",
    "W..w..i.",
    "wW.wi.ii",
    "wwwwwiii",
    "wxxxxxxi",
    ".wxxxxi.",
    ".iiiiif.",
    "..ifff..",
  ],
};

/** A Queen's egg standing on the hive floor, 8 by 14 without its outline: whole, cracked, or hatched. */
export const egg = (team: Ramp, state: "full" | "cracked" | "broken"): Img => {
  // A whole egg glows warm yellow; a cracked one has dimmed and a shell is dull.
  const [light, body, shade, foot] =
    state === "full"
      ? [CREAM, GOLD[3], GOLD[2], GOLD[1]]
      : state === "cracked"
        ? [GOLD[3], GOLD[2], GOLD[1], GOLD[0]]
        : [GOLD[2], GOLD[1], GOLD[0], NAVY.steel];
  return fromRows(EGG[state] ?? [], {
    W: light,
    w: body,
    i: shade,
    f: foot,
    t: state === "full" ? team[2] : team[1],
    x: VOID,
  });
};

// ---------------------------------------------------------------------------------------------------------------
// Military victory

const FALLEN = [
  ".........VV.........",
  ".........VV.........",
  ".......vVVVVv.......",
  ".........WI.........",
  ".........WI.........",
  ".........WI.........",
  "..WII....WI..233....",
  ".3131222.WI.2333333.",
  ".1311222.WI.22kkkkk.",
  ".3131222222222222222",
  ".B1.1111111.22222...",
];

/** The military win: `team`'s Queen lying dead, eyes shut, a sword planted through her. 22 by 13 with its rim. */
export const fallenQueen = (team: Ramp): Img =>
  fromRows(FALLEN, {
    "1": team[1],
    "2": team[2],
    "3": team[3],
    k: INK,
    B: team[0],
    W: WHITE,
    I: ICE,
    V: VIOLET[3],
    v: VIOLET[2],
  });

// ---------------------------------------------------------------------------------------------------------------
// Gates

export const GATE = {
  cell: [35, 28] as const,
  kinds: ["warrior", "speed"] as const,
};

const WING_ROWS = [
  "...........hO",
  ".........hhOO",
  ".....hhhhOOO.",
  "..hhhhOOOOOo.",
  "hhhOOOOOOOo..",
  "hOOOOOOOoo...",
  "OOOOOOooo....",
  "OOOOooo......",
  "OOooo........",
  "oo...........",
];

interface GateFrame {
  m: Img;
  cx: number;
  top: number;
  base: number;
}
function pillarColumn(dx: number, { top }: GateFrame, alcove: Rgb) {
  const stone = TEAMS.neutral;
  const c = dx === 9 ? stone[3] : dx === 7 || dx === 5 ? stone[1] : stone[2];
  if (dx < 5)
    return { from: top + (dx === 4 ? 5 : dx === 3 ? 4 : 3), c: alcove };
  const offset = dx < 7 ? 5 : dx === 9 ? 0 : dx === 7 ? 2 : 1;
  return { from: top + offset, c };
}
function drawPillars(frame: GateFrame, alcove: Rgb) {
  const { m, cx, top, base } = frame;
  const stone = TEAMS.neutral;
  // Pillars: a tall tower outside, a lower shoulder inside, 21 wide and 13 tall.
  for (let dx = 0; dx <= 10; dx++) {
    // The alcove arches between the pillars.
    const { from, c } = pillarColumn(dx, frame, alcove);
    for (const x of [cx - dx, cx + dx]) {
      for (let y = from; y <= base; y++) put(m, x, y, c);
    }
  }
  for (const x of [cx - 9, cx + 9]) rect(m, x, top + 5, 1, 2, stone[1]);
  rect(m, cx - 10, base, 4, 1, stone[1]);
  rect(m, cx + 7, base, 4, 1, stone[1]);
}

function drawOrnament(
  { m, cx, top }: GateFrame,
  kind: "warrior" | "speed",
  key: Record<string, Rgb>,
) {
  // The ornament.
  const socketY = kind === "warrior" ? top - 5 : top - 9;
  if (kind === "warrior") {
    const wing = fromRows(WING_ROWS, key);
    blit(m, wing, cx + 3, top - 10);
    blit(m, wing, cx - 2 - wing.w, top - 10, true);
  } else {
    const cy = socketY + 2;
    for (let dx = -10; dx <= 10; dx++) {
      const rise = Math.round(Math.abs(dx) * 0.5);
      // Blades above the crossing, hilts below it.
      put(m, cx + dx, cy - rise, key.O ?? WHITE);
      put(m, cx + dx, cy - rise - 1, key.h ?? WHITE);
      if (Math.abs(dx) <= 8) {
        put(m, cx + dx, cy + rise, key.o ?? WHITE);
        put(m, cx + dx, cy + rise + 1, key.o ?? WHITE);
      }
    }
    for (const side of [-1, 1])
      rect(m, cx + side * 6 - 1, cy + 2, 3, 1, key.O ?? WHITE);
  }
  // The socket between them: a ring, holding the berry while the gate is in use.
  blit(
    m,
    fromRows([".ooo.", "oxxxo", "oxxxo", "oxxxo", ".ooo."], {
      o: key.o ?? WHITE,
      x: VOID,
    }),
    cx - 2,
    socketY,
  );

  return socketY;
}

/**
 * A gate without its outline: two light stone pillars with a dark alcove a Worker stands in, under a wing pair
 * (warrior) or crossed blades (speed) around a socket. The ornament is white until a team claims the gate; in use,
 * the socket holds the berry and the alcove glows.
 */
export const gate = (
  kind: "warrior" | "speed",
  owner: keyof typeof TEAMS,
  active: boolean,
): Img => {
  const [w, h] = GATE.cell;
  const m = img(w, h);
  const cx = Math.floor(w / 2);
  const ramp = TEAMS[owner];
  const neutral = owner === "neutral";
  const key: Record<string, Rgb> = {
    O: neutral ? WHITE : ramp[2],
    o: neutral ? FROST : ramp[1],
    h: neutral ? WHITE : ramp[3],
  };
  const base = h - 2;
  const top = base - 12;

  const frame = { m, cx, top, base };
  drawPillars(frame, active ? (neutral ? NAVY.slate : ramp[0]) : INK);
  const socketY = drawOrnament(frame, kind, key);
  if (active) blit(m, berries()[0] ?? img(1, 1), cx - 2, socketY);
  return m;
};

/** The cell of a warrior leaving a gate: a gate's cell with room above it. */
export const EMERGE = { cell: [35, 40] as const, frames: 6 };

function chipColour(k: number) {
  const stone = TEAMS.neutral;
  return k % 3 === 0 ? WHITE : (stone[k % 2 ? 3 : 2] ?? WHITE);
}
function drawChips(
  m: Img,
  { cx, lip, i }: { cx: number; lip: number; i: number },
) {
  const { w, h } = m;
  const t = i + 1;
  for (let k = 0; k < 10; k++) {
    const side = k % 2 ? 1 : -1;
    const x =
      cx +
      side * Math.round(3 + hash([k, 1]) * 4 + t * (0.8 + hash([k, 2]) * 1.4));
    const y = Math.round(lip - 1 - t * (1.5 + hash([k, 3]) * 2) + t * t * 0.35);
    if (y >= h - 2 || y < 1 || x < 1 || x > w - 2) continue;
    if (i > 3 && k % 3 === 0) continue;
    put(m, x, y, chipColour(k));
  }
}
/**
 * A new warrior rising out of the top of a warrior gate, sword first, with chips of stone thrown off the pillars:
 * six frames without their outline, drawn over the gate and anchored like it. The warrior is cut off at the gate's
 * top, so it appears to come out of it.
 */
export const emerge = (team: Ramp, speed: boolean): Img[] => {
  const [w, h] = EMERGE.cell;
  const cx = Math.floor(w / 2);
  // The row the warrior comes out of: just inside the top of the pillars.
  const lip = h - 2 - 12 + 3;
  const spec: UnitSpec = { ...UNIT_SPECS.warrior, cell: [19, 24] };
  const tip = unitLayout(spec).y - 1 - (spec.blade ?? 0);
  return [3, 7, 11, 15, 19, 22].map((risen, i) => {
    const m = img(w, h);
    const pose: UnitFrame = {
      name: "emerge",
      legs: "air",
      wing: (["folded", "folded", "folded", "up", "mid", "down"] as const)[i],
      sword: "raised",
    };
    const unit = unitFrame(spec, pose, team, speed);
    const top = lip - risen - tip;
    blit(m, crop(unit, 0, 0, unit.w, Math.min(unit.h, lip - top)), cx - 9, top);
    // Chips of stone: thrown up and out from the lip, then falling.

    drawChips(m, { cx, lip, i });
    return m;
  });
};

// ---------------------------------------------------------------------------------------------------------------
// Snail goal

type GoalPoint = readonly [x: number, y: number];
const NET_WIDTH = 27,
  NET_HEIGHT = 17;
function insideNet([x, y]: GoalPoint) {
  const w = NET_WIDTH,
    h = NET_HEIGHT;
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const fx = (x - 9) / (x < 9 ? 9.5 : 17.5);
  const fy = (h - 1 - y) / 16.5;
  return fx * fx + fy * fy <= 1;
}
function netColour(team: Ramp, [x, y]: GoalPoint) {
  const rim =
    !insideNet([x - 1, y]) ||
    !insideNet([x + 1, y]) ||
    !insideNet([x, y - 1]) ||
    y === NET_HEIGHT - 1;
  if (rim) return y < 5 ? team[3] : team[2];
  return x % 4 === 1 || y % 4 === 0 ? team[1] : NAVY.deep;
}

/**
 * A snail goal without its outline: a net cage in the team's colour, 27 by 17, open towards the middle of the arena
 * (the right).
 */
export const goalNet = (team: Ramp): Img => {
  const m = img(NET_WIDTH, NET_HEIGHT);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++)
      if (insideNet([x, y])) put(m, x, y, netColour(team, [x, y]));
  return m;
};
