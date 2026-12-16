/** Body templates, animation poses and team-coloured sprites for all three roles. */
import { FROST, GOLD, ICE, INK, LIME, WHITE, type Ramp } from "./assets.ts";
import { blit, fromRows, img, put, type Img, type Rgb } from "./pixel.ts";
// ---------------------------------------------------------------------------------------------------------------
// Units

/**
 * A body in three stacked parts, facing right. Letters: 0-3 the team ramp (dark to light), k the visor, w the eye,
 * A the antennae, horns or crest tip and B the boots (both gold on speed units).
 */
interface Body {
  head: readonly string[];
  /** The same head with the eyes shut. */
  blink?: readonly string[];
  /** The same head with the antennae spread, for the idle twitch. */
  twitch?: readonly string[];
  torso: readonly string[];
  /** The torso when standing still: hands on hips, elbows out. */
  akimbo?: readonly string[];
  legs: Record<string, readonly string[]>;
}

const WORKER: Body = {
  head: [".A..A.", ".3333.", "333333", "2kwkwk", "222222"],
  blink: [".A..A.", ".3333.", "333333", "2kkkkk", "222222"],
  twitch: ["A....A", ".3333.", "333333", "2kwkwk", "222222"],
  torso: [".2222.", "122223", "122222"],
  akimbo: ["122223", "1.22.3", ".2222."],
  legs: {
    stand: [".1111.", ".1..1.", ".B..B."],
    a: [".1111.", "11..11", "B....B"],
    b: [".1111.", "..11..", "..BB.."],
    c: [".1111.", ".1.11.", "B...B."],
    d: [".1111.", "..11..", "..B..."],
    air: [".1111.", ".1..1.", "B....B"],
    tuck: ["11..11", ".B..B.", "......"],
  },
};

const WARRIOR: Body = {
  head: [
    "A....A..",
    ".A..A...",
    ".333333.",
    "33333333",
    "2kkkkwwk",
    "22222222",
  ],
  torso: [".222222.", "12222223", "12222222", "11222221", ".111111."],
  legs: {
    stand: [".11..11.", ".11..11.", ".11..11.", ".BB..BB."],
    a: [".11..11.", "11....11", "1......1", "B......B"],
    b: ["..1111..", "...11...", "...11...", "...BB..."],
    c: [".11..11.", ".11.11..", "11...1..", "B....BB."],
    d: ["..1111..", "...11...", "...11...", "...B...."],
    air: ["..1111..", ".11.11..", ".1..1...", "B..B...."],
    tuck: [".11..11.", "11...11.", ".B....B.", "........"],
    // A lunge: the back leg stretched out behind, the front knee bent.
    lunge: [".11..11.", "11....11", "1......1", "B......B"],
  },
};

const QUEEN: Body = {
  head: [
    "33.....",
    "3333...",
    ".23333.",
    ".333333",
    "2333333",
    "2kkkwwk",
    "2222222",
  ],
  torso: [".22222.", "1222223", "1222222", ".12222.", ".11111."],
  legs: {
    stand: [".1...1.", ".1...1.", ".1...1.", ".B...B."],
    a: [".1...1.", "11...11", "1.....1", "B.....B"],
    b: ["..111..", "...1...", "...1...", "...B..."],
    c: [".1...1.", ".1..1..", "1...1..", "B...BB."],
    d: ["..111..", "...1...", "...1...", "..B...."],
    air: ["..111..", ".1.1...", ".1.1...", "B.B...."],
    tuck: [".1...1.", "11..11.", ".B...B.", "......."],
  },
};

/**
 * A wing: W white, I ice, F frost. `root` is the pixel that sits on the body's back column at the shoulder; `front`
 * is the tip of the far wing showing ahead of the chest.
 */
interface Wing {
  rows: readonly string[];
  root: readonly [number, number];
  front?: readonly string[];
}

const WARRIOR_UP = ["WW..", "WWW.", "WIW.", ".IIW", ".FIW", "..FI"];
const WARRIOR_WINGS: Record<string, Wing> = {
  up: { rows: WARRIOR_UP, root: [3, 5] },
  down: { rows: [...WARRIOR_UP].reverse(), root: [3, 0] },
  mid: { rows: ["WWWW", "WIII", ".FF."], root: [3, 1], front: ["WW", "I."] },
  swept: { rows: ["W...", "WWW.", ".IIW", "..FI"], root: [3, 3] },
  folded: { rows: [".W.", "WI.", "WI.", "WF.", "F.."], root: [2, 0] },
};

const QUEEN_UP = [
  "WWW....",
  "WWWW...",
  "WIIWW..",
  ".WIIW..",
  ".WIIIW.",
  "..FIIW.",
  "...FIIW",
  "....FFI",
  "..WIIF.",
  ".WIF...",
];
const QUEEN_WINGS: Record<string, Wing> = {
  up: { rows: QUEEN_UP, root: [6, 7] },
  down: { rows: [...QUEEN_UP].reverse(), root: [6, 2] },
  mid: {
    rows: [".WWWWW.", "WWIIIWW", "WIIIIII", ".FFFF..", "..WIIF.", ".WIF..."],
    root: [6, 2],
  },
  swept: {
    rows: ["WW.....", "WWWW...", ".WIIWW.", "..FIIIW", "....FFI"],
    root: [6, 4],
  },
  folded: {
    rows: ["..W.", ".WW.", ".WI.", "WII.", "WIF.", "WF..", "F..."],
    root: [3, 0],
  },
};

export interface UnitFrame {
  name: string;
  legs: string;
  wing?: string;
  /**
   * How the sword is held: level at the waist, low (forward and down from the hip), up (diagonally up and forward),
   * raised (straight up over the head, leaving a gate) or thrust (level at arm's length, `thrust` pixels long).
   */
  sword?: "level" | "low" | "up" | "raised" | "thrust";
  /** Pixels the whole body is thrown forward (a lunge). */
  lean?: number;
  /** Drawn from the spec's `dash` rows instead of its parts. */
  dash?: boolean;
  /** The antennae spread (the idle twitch). */
  twitch?: boolean;
  /** Drawn from the spec's `dive` rows instead of its parts. */
  dive?: boolean;
  blink?: boolean;
  /** A berry on the back. */
  carry?: boolean;
}

export interface UnitSpec {
  body: Body;
  cell: readonly [number, number];
  /** Rows of the cell below the feet, for a diving sword. */
  below?: number;
  /**
   * The dive as one narrow column, wings folded flat up the back; its first row is one above the head, and the
   * sword hangs straight down under it.
   */
  dive?: readonly string[];
  /**
   * The attack as one level body flying forward, wings streaming over the back: its last four rows are the body,
   * and the sword goes straight on from its front.
   */
  dash?: readonly string[];
  /** Blade length of a thrust, past the outstretched hand. */
  thrust?: number;
  /** A plume sweeping back from the top of the head (the Queen's crest). */
  crest?: readonly string[];
  wings?: Record<string, Wing>;
  /** Blade length in pixels past the body. */
  blade?: number;
  /** A striped abdomen behind the hips (the Queen). */
  abdomen?: boolean;
  frames: readonly UnitFrame[];
  animations: Record<
    string,
    { frames: readonly string[]; fps: number; loop: boolean }
  >;
}

const flier = (queen: boolean): UnitFrame[] => {
  // On the ground a warrior holds his sword diagonally up and forward and the Queen rests hers low; both fly with
  // it level at the waist, pointing forward.
  const rest = queen ? "low" : "up";
  const walk = ["a", "b", "c", "d"].map((legs, i): UnitFrame => ({
    name: `walk${i + 1}`,
    legs,
    wing: "folded",
    sword: rest,
  }));
  return [
    { name: "idle", legs: "stand", wing: "folded", sword: rest },
    { name: "flapUp", legs: "air", wing: "up", sword: "level" },
    { name: "flapMid", legs: "air", wing: "mid", sword: "level" },
    { name: "flapDown", legs: "air", wing: "down", sword: "level" },
    { name: "glide", legs: "tuck", wing: "swept", sword: "level" },
    // Only the Queen dives.
    ...(queen ? [{ name: "dive", legs: "tuck", dive: true }] : []),
    ...walk,
    // The attack: a warrior lunges behind his sword, the Queen dashes level behind hers.
    queen
      ? { name: "attack", legs: "tuck", dash: true }
      : {
          name: "attack",
          legs: "lunge",
          wing: "swept",
          sword: "thrust",
          lean: 2,
        },
  ];
};

const FLY = {
  idle: { frames: ["idle"], fps: 1, loop: false },
  fly: {
    frames: ["flapUp", "flapMid", "flapDown", "flapMid"],
    fps: 16,
    loop: true,
  },
  glide: { frames: ["glide"], fps: 1, loop: false },
  walk: { frames: ["walk1", "walk2", "walk3", "walk4"], fps: 12, loop: true },
  attack: { frames: ["attack"], fps: 1, loop: false },
};

/** The Queen's attack: a level dash, 17 wide and 4 tall, her wings a streak over her back. */
const QUEEN_DASH = [
  "..WWWWWW.........",
  ".WIIIIFF.233.....",
  "31312222222333333",
  "13112222222kkkwwk",
  "31312222222222222",
  "B1.1111111.22222.",
];

/** The Queen's dive: a column five wide, her wings a streak up her back. */
const QUEEN_DIVE = [
  "W....",
  "W.33.",
  "WI333",
  "WI333",
  "WI233",
  "II2kw",
  "I.222",
  "F.222",
  "F1222",
  ".1222",
  ".1222",
  "..122",
  "..111",
  "..11.",
  "..11.",
  "..1B.",
  "..B..",
];

const WORKER_POSES: UnitFrame[] = [
  { name: "idle", legs: "stand" },
  { name: "run1", legs: "a" },
  { name: "run2", legs: "b" },
  { name: "run3", legs: "c" },
  { name: "run4", legs: "d" },
  { name: "jump", legs: "air" },
  { name: "fall", legs: "tuck" },
  { name: "blink", legs: "stand", blink: true },
  { name: "idle2", legs: "stand", twitch: true },
];

/** The Worker's idle at 80 ms a frame: two seconds with two antenna twitches and a blink. */
const WORKER_IDLE = [
  ...Array<string>(8).fill("idle"),
  "idle2",
  "idle2",
  ...Array<string>(8).fill("idle"),
  "idle2",
  "idle2",
  ...Array<string>(3).fill("idle"),
  "blink",
  "blink",
];

export const UNIT_SPECS: Record<"worker" | "warrior" | "queen", UnitSpec> = {
  worker: {
    body: WORKER,
    cell: [14, 14],
    frames: [
      ...WORKER_POSES,
      ...WORKER_POSES.map((pose) => ({
        ...pose,
        name: `${pose.name}Carry`,
        carry: true,
      })),
    ],
    animations: {
      idle: { frames: WORKER_IDLE, fps: 12.5, loop: true },
      // 70 ms a frame (14.3 fps), kept exact so a whole loop comes round to its first frame.
      run: {
        frames: ["run1", "run2", "run3", "run4"],
        fps: 1000 / 70,
        loop: true,
      },
      jump: { frames: ["jump"], fps: 1, loop: false },
      fall: { frames: ["fall"], fps: 1, loop: false },
    },
  },
  warrior: {
    body: WARRIOR,
    // Wide enough for the lunge: the sword's tip is 14 pixels ahead of the anchor.
    cell: [31, 18],
    wings: WARRIOR_WINGS,
    blade: 4,
    thrust: 8,
    frames: flier(false),
    animations: FLY,
  },
  queen: {
    body: QUEEN,
    // Wide enough for the dash: the sword's tip is 15 pixels ahead of the anchor.
    cell: [33, 24],
    below: 5,
    dash: QUEEN_DASH,
    wings: QUEEN_WINGS,
    blade: 7,
    abdomen: true,
    dive: QUEEN_DIVE,
    crest: ["33.", "233", ".23"],
    frames: flier(true),
    animations: { ...FLY, dive: { frames: ["dive"], fps: 1, loop: false } },
  },
};

/** Where a unit's body starts in its cell, and the row of its shoulder. */
export const unitLayout = (spec: UnitSpec) => {
  const [cw, ch] = spec.cell;
  const width = spec.body.torso[0]?.length ?? 0;
  const height =
    spec.body.head.length +
    spec.body.torso.length +
    (spec.body.legs.stand?.length ?? 0);
  const x = Math.floor(cw / 2) - Math.floor(width / 2);
  const y = ch - 1 - (spec.below ?? 0) - height;
  return { x, y, width, torso: y + spec.body.head.length };
};

/** Top-left corner of the carried berry's 5 by 5 cell in a worker frame. */
export const carrySpot = (): [number, number] => {
  const at = unitLayout(UNIT_SPECS.worker);
  return [at.x - 4, at.torso - 1];
};

function prepareUnit(
  spec: UnitSpec,
  pose: UnitFrame,
  team: Ramp,
  { speed, bare }: { speed: boolean; bare: boolean },
) {
  const [cw, ch] = spec.cell;
  const cell = img(cw, ch);
  const at = unitLayout(spec);
  const key: Record<string, Rgb> = {
    "0": team[0],
    "1": team[1],
    "2": team[2],
    "3": team[3],
    k: INK,
    w: WHITE,
    A: speed ? GOLD[2] : team[3],
    B: speed ? GOLD[2] : team[0],
    W: WHITE,
    I: ICE,
    F: FROST,
    h: LIME[3],
    b: LIME[2],
    s: LIME[1],
  };
  const middle = at.x + Math.floor(at.width / 2);
  const feet = at.torso + spec.body.torso.length;

  return {
    cell,
    spec,
    pose,
    team,
    bare,
    key,
    at,
    middle,
    feet,
    lean: pose.lean ?? 0,
  };
}
type UnitDrawing = ReturnType<typeof prepareUnit>;

const blade = ({ i, length }: { i: number; length: number }) =>
  i === 0 ? FROST : i === length - 1 ? ICE : WHITE;

function drawSpecialPose({
  cell,
  pose,
  spec,
  at,
  key,
  middle,
  feet,
  bare,
}: UnitDrawing): Img | undefined {
  if (pose.dive && spec.dive) {
    const rows = fromRows(spec.dive, key);
    blit(cell, rows, middle - Math.floor(rows.w / 2), at.y - 1);
    // The sword straight down under the body, its tip four pixels below the feet.
    if (!bare)
      for (let i = 0; i < 4; i++)
        put(cell, middle + 1, at.y - 1 + rows.h + i, blade({ i, length: 4 }));
    return cell;
  }
  if (pose.dash && spec.dash) {
    const rows = fromRows(spec.dash, key);
    const left = middle - Math.floor(rows.w / 2);
    // The four body rows sit round the middle of the standing body.
    const top = at.y + Math.floor((feet + 4 - at.y) / 2) - rows.h + 2;
    blit(cell, rows, left, top);
    if (spec.blade && !bare)
      for (let i = 0; i < spec.blade; i++)
        put(
          cell,
          left + rows.w + i,
          top + rows.h - 2,
          blade({ i, length: spec.blade }),
        );
    return cell;
  }
}

function drawAccessories({
  cell,
  spec,
  pose,
  key,
  at,
  lean,
  bare,
}: UnitDrawing) {
  const shoulder = at.torso + 1;
  const wing = pose.wing && !bare ? spec.wings?.[pose.wing] : undefined;
  if (wing)
    blit(
      cell,
      fromRows(wing.rows, key),
      at.x + lean - wing.root[0],
      shoulder - wing.root[1],
    );
  if (wing?.front)
    blit(cell, fromRows(wing.front, key), at.x + lean + at.width, shoulder - 1);
  if (spec.abdomen)
    blit(cell, fromRows([".3", "31", "13"], key), at.x - 2, at.torso + 2);
  if (spec.crest) blit(cell, fromRows(spec.crest, key), at.x - 2, at.y);
  if (pose.carry && !bare)
    blit(cell, fromRows(["hbb", "bbb", "sbb"], key), at.x - 3, at.torso);
}

function drawBody({ cell, spec, pose, key, at, lean }: UnitDrawing) {
  const legs = spec.body.legs[pose.legs];
  if (!legs) throw new Error(`no legs ${pose.legs}`);
  const head =
    (pose.blink
      ? spec.body.blink
      : pose.twitch
        ? spec.body.twitch
        : undefined) ?? spec.body.head;
  const torso =
    pose.legs === "stand"
      ? (spec.body.akimbo ?? spec.body.torso)
      : spec.body.torso;
  blit(cell, fromRows([...head, ...torso, ...legs], key), at.x + lean, at.y);
}

function drawEquipment({
  cell,
  spec,
  pose,
  at,
  lean,
  feet,
  team,
  middle,
  bare,
}: UnitDrawing) {
  if (!spec.blade || !pose.sword || bare) return;
  const hand = feet - 2;
  const front = at.x + lean + at.width;
  if (pose.sword === "thrust") {
    // The arm straight out, then the blade.
    const length = spec.thrust ?? spec.blade;
    put(cell, front, hand, team[3]);
    for (let i = 0; i < length; i++)
      put(cell, front + 1 + i, hand, blade({ i, length }));
    return;
  }
  for (let i = 0; i < spec.blade; i++) {
    const c = blade({ i, length: spec.blade });
    if (pose.sword === "level") put(cell, front + i, hand, c);
    else if (pose.sword === "low")
      put(cell, front + i, hand + Math.floor((i + 1) / 2), c);
    else if (pose.sword === "up") put(cell, front + i, hand - 1 - i, c);
    else put(cell, middle, at.y - 1 - i, c);
  }
}

/**
 * One frame of a unit in `team`'s colours, without its outline; `speed` turns the trim gold, and `bare` leaves out
 * the wings, sword and berry.
 */
export const unitFrame = (
  spec: UnitSpec,
  pose: UnitFrame,
  team: Ramp,
  speed: boolean,
  bare = false,
): Img => {
  const drawing = prepareUnit(spec, pose, team, { speed, bare });
  const special = drawSpecialPose(drawing);
  if (special) return special;
  drawAccessories(drawing);
  drawBody(drawing);
  drawEquipment(drawing);
  return drawing.cell;
};
