import { type MapDef, type Rect, type Goal } from "./maps.js";
import { W, H, RIDER, rect, flip } from "./level-shapes.js";
import { gadgetFaults } from "./gadget-faults.js";

/** Integer output, including for seed zero. No ambient or evolving gameplay randomness. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return (n ^ (n >>> 14)) >>> 0;
  };
}
/** A level while it is being put together: its gadget lists can still be added to. */
type Level = MapDef & {
  barriers: MapDef["barriers"][number][];
  bumpers: MapDef["bumpers"][number][];
  portals: MapDef["portals"][number][];
  ledges: Rect[];
  movers: MapDef["movers"][number][];
};

type Draw = (n: number) => number;
function geometry() {
  const solids: Rect[] = [],
    goals: Goal[] = [];
  const pair = (r: Rect) => solids.push(r, flip(r));
  const goalPair = (r: Rect) =>
    goals.push({ team: 1, ...r }, { team: 0, ...flip(r) });
  return { pair, goalPair, solids, goals };
}
type Geometry = ReturnType<typeof geometry>;
function sideWalls(
  pick: Draw,
  { pair, goalPair }: Geometry,
  { kind, wrapX }: { kind: number; wrapX: boolean },
) {
  const mouth = 104 + pick(4) * 8,
    height = 88 + pick(4) * 8;
  // Side gaps are real recesses on closed axes, and traversable seams on wrapping axes.
  if (kind === 0 || wrapX) {
    const wall = wrapX ? 12 : 24;
    pair(rect(0, 0, wall, mouth));
    pair(rect(0, mouth + height, wall, H - mouth - height));
    if (!wrapX) pair(rect(0, mouth, 4, height));
    if (kind === 0)
      goalPair(rect(wrapX ? 0 : 4, mouth, wrapX ? 12 : 20, height));
  } else pair(rect(0, 0, 12, H));

  return { mouth, height };
}
function ends(
  pick: Draw,
  { pair, goalPair, solids }: Geometry,
  { kind, wrapY }: { kind: number; wrapY: boolean },
) {
  const pits = kind === 1 || kind === 2;
  const start = kind === 2 ? 12 : 72 + pick(3) * 8;
  const width = 64 + pick(4) * 8;
  const holes = pits || wrapY;
  const floor = pits && !wrapY ? 340 : 344;
  if (holes) {
    pair(rect(0, floor, start, H - floor));
    solids.push(rect(start + width, floor, W - 2 * (start + width), H - floor));
    if (wrapY) {
      pair(rect(0, 0, start, 16));
      solids.push(rect(start + width, 0, W - 2 * (start + width), 16));
    } else {
      solids.push(rect(0, 0, W, 12));
      pair(rect(start, 356, width, 4));
    }
    if (pits) {
      goalPair(rect(start, floor, width, (wrapY ? 360 : 356) - floor));
      if (wrapY) goalPair(rect(start, 0, width, 16));
    }
  } else solids.push(rect(0, 0, W, 12), rect(0, floor, W, H - floor));
  return { start, pits, floor, width };
}
function boundaries(pick: Draw) {
  const wrapX = pick(2) === 1,
    wrapY = pick(2) === 1,
    kind = pick(4);
  const layout = geometry();
  const sides = sideWalls(pick, layout, { kind, wrapX });
  const caps = ends(pick, layout, { kind, wrapY });
  const { goals, solids, pair } = layout;
  if (kind === 3) {
    const y = 100 + pick(4) * 16,
      r = 18 + pick(3) * 2;
    goals.push({ team: 1, x: 60, y, r }, { team: 0, x: 580, y, r });
  }
  return { kind, wrapX, wrapY, ...sides, ...caps, solids, goals, pair };
}
type Bounds = ReturnType<typeof boundaries>;
function terrain(pick: Draw, { solids, goals, wrapX, wrapY, floor }: Bounds) {
  const rows = pick(4),
    shelves: Rect[] = [];
  for (let row = 0; row < rows; row++) {
    const x = 100 + pick(4) * 16,
      w = 56 + pick(4) * 8;
    shelves.push(rect(x, 160 + row * 64, w, 10));
  }
  if (pick(2)) solids.push(rect(264, pick(4) === 0 ? 96 : 192, 112, 12));
  if (pick(3) === 0) solids.push(rect(314, 272, 12, floor - 272));
  const cloudY = 216 + pick(3) * 16,
    radius = 28 + pick(4) * 4;
  const level: Level = {
    id: "random",
    name: "Random",
    w: W,
    h: H,
    wrapX,
    wrapY,
    solids,
    goals,
    clouds: pick(2)
      ? [
          { x: 80, y: cloudY, r: radius },
          { x: 560, y: cloudY, r: radius },
        ]
      : [{ x: 320, y: 268, r: radius }],
    spawns: [
      { x: 220, y: floor - RIDER },
      { x: 420, y: floor - RIDER },
    ],
    ballAnchor: { x: 320, y: 100 },
    barriers: [],
    bumpers: [],
    portals: [],
    ledges: [],
    movers: [],
    goo: [],
    streams: [],
  };
  return { level, shelves };
}
function barrierOptions(
  level: Level,
  { kind, wrapX, wrapY, mouth, height, start, pits, floor, width }: Bounds,
) {
  const kinds: (() => void)[] = [];
  // A force field across each goal mouth in the side walls: three strikes break it.
  if (kind === 0)
    kinds.push(() => {
      const field = rect((wrapX ? 12 : 24) + 4, mouth, 8, height);
      level.barriers.push(
        { kind: "field", hits: 3, ...flip(field) },
        { kind: "field", hits: 3, ...field },
      );
    });
  // A trapdoor over each pit that has a bottom: knocked open by a ball that lands on it hard.
  if (pits && !wrapY)
    kinds.push(() => {
      const gate = rect(start, floor, width, 6);
      level.barriers.push(
        { kind: "gate", ...flip(gate) },
        { kind: "gate", ...gate },
      );
    });
  return kinds;
}
/** Up to `tries` rolls of `place`; the first whose gadgets pass the check stays, and the rest are undone. */
function attempt(level: Level, tries: number, place: () => () => void) {
  for (let n = 0; n < tries; n++) {
    const undo = place();
    if (gadgetFaults(level).length === 0) return;
    undo();
  }
}
function addLedges(level: Level, shelves: Rect[], pick: Draw) {
  if (shelves.length) {
    for (const shelf of shelves.splice(0)) {
      const ledge = { ...shelf, h: 6 };
      level.ledges.push(ledge, flip(ledge));
    }
    return;
  }
  attempt(level, 6, () => {
    const ledge = rect(110 + pick(4) * 16, 170 + pick(4) * 30, 72, 6);
    level.ledges.push(ledge, flip(ledge));
    return () => level.ledges.splice(-2);
  });
}
function addGadgets(
  pick: Draw,
  bounds: Bounds,
  { level, shelves }: ReturnType<typeof terrain>,
  gadgets: boolean,
) {
  const { floor, pair } = bounds;
  // The gadgets come last, so a seed's layout is the same with or without them. One kind a level, from those that
  // fit its goals; two rolls in every handful leave it bare.
  const kinds = barrierOptions(level, bounds);
  // One or two pairs of bumpers in the open air.
  kinds.push(() => {
    for (let pairs = 1 + pick(2); pairs > 0; pairs--)
      attempt(level, 6, () => {
        const x = 120 + pick(8) * 20,
          y = 70 + pick(8) * 24;
        level.bumpers.push({ x, y, r: 12 }, { x: W - x, y, r: 12 });
        return () => level.bumpers.splice(-2);
      });
  });
  // A portal low on each side whose other end hangs high over the far side.
  kinds.push(() =>
    attempt(level, 6, () => {
      const a = { x: 40 + pick(4) * 12, y: floor - 30 - pick(3) * 30 },
        b = { x: W - 90 - pick(5) * 30, y: 60 + pick(4) * 20 };
      level.portals.push(
        { hue: 0, r: 14, a, b },
        {
          hue: 1,
          r: 14,
          a: { x: W - a.x, y: a.y },
          b: { x: W - b.x, y: b.y },
        },
      );
      return () => level.portals.splice(-2);
    }),
  );
  // The shelves as ledges to come up through, or a pair of ledges where there are no shelves.
  const asLedges = () => addLedges(level, shelves, pick);
  kinds.push(asLedges);
  // A pair of movers: lifts up from near the floor, or shuttles that slide towards the middle and back.
  kinds.push(() =>
    attempt(level, 8, () => {
      const lift = pick(3) !== 0,
        far = 80 + pick(4) * 20,
        dwell = 60,
        body = lift
          ? rect(96 + pick(6) * 20, floor - 44 - pick(2) * 20, 56, 10)
          : rect(60 + pick(4) * 20, 150 + pick(4) * 20, 56, 10),
        // Half a pixel a step.
        period = 2 * (2 * far + dwell),
        travel = lift ? { x: 0, y: -far } : { x: far, y: 0 };
      level.movers.push(
        { ...body, travel, period, dwell },
        { ...flip(body), travel: { x: -travel.x, y: travel.y }, period, dwell },
      );
      return () => level.movers.splice(-2);
    }),
  );
  const roll = pick(kinds.length + 2),
    chosen = gadgets ? kinds[roll] : undefined;
  // The shelves are solid unless they are the ledges, and they are in place before anything is put among them.
  if (chosen !== asLedges) for (const shelf of shelves.splice(0)) pair(shelf);
  chosen?.();
  return level;
}
/**
 * Original parameterised construction; it never copies a handmade arena. With `gadgets`, the seed's last rolls add
 * one kind of gadget where it fits; without, the same layout is left bare, which is what a level falls back to when
 * its gadgets make it unplayable.
 */
export function levelCandidate(seed: number, gadgets = true): MapDef {
  const next = random(seed),
    pick = (n: number) => next() % n;
  const bounds = boundaries(pick);
  return addGadgets(pick, bounds, terrain(pick, bounds), gadgets);
}
