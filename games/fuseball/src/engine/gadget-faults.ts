import { isCircle, type MapDef, type Rect, type Circle } from "./maps.js";
import { W, H, RIDER, BALL, squared, rect, flip } from "./level-shapes.js";

const overlap = (a: Rect, b: Rect, margin = 0): boolean =>
  a.x < b.x + b.w + margin &&
  b.x < a.x + a.w + margin &&
  a.y < b.y + b.h + margin &&
  b.y < a.y + a.h + margin;
const overlapsAny = (
  box: Rect,
  obstacles: readonly Rect[],
  margin = 0,
): boolean => obstacles.some((obstacle) => overlap(box, obstacle, margin));
const around = ({ x, y }: Point, r: number): Rect =>
  rect(x - r, y - r, 2 * r, 2 * r);
type Point = Pick<Circle, "x" | "y">;
const distanceSquared = (a: Point, b: Point): number =>
  squared(a.x - b.x) + squared(a.y - b.y);
const even = (r: Rect): boolean =>
  [r.x, r.y, r.w, r.h].every((n) => Number.isInteger(n) && n % 2 === 0) &&
  r.w > 0 &&
  r.h > 0;
const inField = (r: Rect): boolean =>
  r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;
/** Everything a mover passes over, end to end. */
export const sweepOf = (mover: MapDef["movers"][number]): Rect =>
  rect(
    Math.min(mover.x, mover.x + mover.travel.x),
    Math.min(mover.y, mover.y + mover.travel.y),
    mover.w + Math.abs(mover.travel.x),
    mover.h + Math.abs(mover.travel.y),
  );
/** Room for a rider between a mover at the end of its travel and whatever is past it, so nothing is crushed. */
const CRUSH = 2 * RIDER + 4;

const mirrored = (
  rects: readonly Rect[],
  same: (a: Rect, b: Rect) => boolean,
) =>
  rects.every((r) => {
    const reflected = flip(r);
    return rects.some((other) => same(reflected, other));
  });
const sameRect = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function obstacles(map: MapDef) {
  const { barriers, solids, ledges, movers } = map;
  // Prepare once per check. The generator can add or remove pairs before checking the same map again.
  const goals = map.goals.map((goal) =>
    isCircle(goal) ? around(goal, goal.r) : goal,
  );
  const swept = movers.map((mover) => ({ mover, box: sweepOf(mover) }));
  const sweeps = swept.map(({ box }) => box);
  const ledgeSolids = [...solids, ...barriers];
  const moverSolids = [...solids, ...ledges, ...barriers];
  const bumperSolids = [...solids, ...ledges, ...sweeps];
  const portalSolids = [...moverSolids, ...sweeps];
  return { goals, swept, ledgeSolids, moverSolids, bumperSolids, portalSolids };
}
type Obstacles = ReturnType<typeof obstacles>;
function checkBarriers(map: MapDef, faults: string[]) {
  const { solids } = map;
  for (const kind of ["field", "gate"] as const) {
    const barriers = map.barriers.filter((b) => b.kind === kind);
    if (!mirrored(barriers, sameRect)) faults.push("barrier symmetry");
  }
  for (const barrier of map.barriers) {
    if (!even(barrier) || !inField(barrier)) faults.push("barrier");
    if (barrier.kind === "field" && !(barrier.hits >= 2 && barrier.hits <= 9))
      faults.push("field hits");
    if (overlapsAny(barrier, solids)) faults.push("barrier in a solid");
  }
}
function checkBumpers(
  map: MapDef,
  { bumperSolids, goals }: Obstacles,
  faults: string[],
) {
  for (const bumper of map.bumpers) {
    const box = around(bumper, bumper.r);
    if (
      ![bumper.x, bumper.y, bumper.r].every(Number.isInteger) ||
      bumper.r < BALL ||
      !inField(box)
    )
      faults.push("bumper");
    if (
      !map.bumpers.some(
        (o) => o.x === W - bumper.x && o.y === bumper.y && o.r === bumper.r,
      )
    )
      faults.push("bumper symmetry");
    // Clear of every solid by more than the ball, so the ball is never wedged between the two.
    if (overlapsAny(box, bumperSolids, 2 * BALL + 2))
      faults.push("bumper near a solid");
    if (overlapsAny(box, goals)) faults.push("bumper in a goal");
    if (
      map.bumpers.some(
        (o) =>
          o !== bumper &&
          distanceSquared(o, bumper) <= squared(o.r + bumper.r + 2 * BALL),
      )
    )
      faults.push("bumpers too close");
    if (
      distanceSquared(bumper, map.ballAnchor) <= squared(bumper.r + BALL) ||
      map.spawns.some(
        (spawn) =>
          distanceSquared(bumper, spawn) <=
          squared(bumper.r + 2 * BALL + RIDER),
      )
    )
      faults.push("bumper on a mark");
  }
}
function checkPortals(
  map: MapDef,
  { portalSolids, goals }: Obstacles,
  faults: string[],
) {
  const ends = map.portals.flatMap((portal) =>
    [portal.a, portal.b].map((end) => ({ ...end, r: portal.r })),
  );
  const pairKey = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    [`${a.x},${a.y}`, `${b.x},${b.y}`].sort().join(">");
  const pairs = new Set(map.portals.map((p) => pairKey(p.a, p.b)));
  for (const portal of map.portals) {
    if (
      !pairs.has(
        pairKey(
          { x: W - portal.a.x, y: portal.a.y },
          { x: W - portal.b.x, y: portal.b.y },
        ),
      )
    )
      faults.push("portal symmetry");
    if (portal.hue !== 0 && portal.hue !== 1) faults.push("portal");
  }
  for (const end of ends)
    checkEndpoint(map, end, ends, { portalSolids, goals }, faults);
}
function checkEndpoint(
  map: MapDef,
  end: Circle,
  ends: readonly Circle[],
  { portalSolids, goals }: Pick<Obstacles, "portalSolids" | "goals">,
  faults: string[],
) {
  const box = around(end, BALL);
  const opening = around(end, end.r);
  if (
    ![end.x, end.y, end.r].every(Number.isInteger) ||
    end.r < BALL + 4 ||
    !inField(opening)
  )
    faults.push("portal");
  // A ball arriving at an end's centre is not inside a solid, a goal, a gadget or another portal.
  if (overlapsAny(box, portalSolids)) faults.push("portal in a solid");
  if (overlapsAny(opening, goals)) faults.push("portal in a goal");
  if (
    ends.some(
      (o) => o !== end && distanceSquared(o, end) <= squared(o.r + end.r),
    ) ||
    map.bumpers.some(
      (o) => distanceSquared(o, end) <= squared(o.r + end.r + BALL),
    )
  )
    faults.push("portal too close");
}
function checkLedges(
  map: MapDef,
  { ledgeSolids, goals }: Obstacles,
  faults: string[],
) {
  if (!mirrored(map.ledges, sameRect)) faults.push("ledge symmetry");
  for (const ledge of map.ledges) {
    if (!even(ledge) || !inField(ledge) || ledge.w < 2 * RIDER + 6)
      faults.push("ledge");
    if (
      overlapsAny(ledge, ledgeSolids) ||
      map.ledges.some((o) => o !== ledge && overlap(ledge, o, 2 * BALL))
    )
      faults.push("ledge in a solid");
    if (overlapsAny(ledge, goals)) faults.push("ledge in a goal");
  }
}
function validMover(mover: MapDef["movers"][number], sweep: Rect) {
  const { travel, period, dwell } = mover,
    far = Math.abs(travel.x) + Math.abs(travel.y);
  return !(
    !even(mover) ||
    ![travel.x, travel.y, period, dwell].every(
      (n) => Number.isInteger(n) && n % 2 === 0,
    ) ||
    dwell < 0 ||
    (travel.x !== 0) === (travel.y !== 0) ||
    // No faster than a pixel a step, and never so slow a ride is a wait.
    period < 2 * (far + dwell) ||
    period > 1800 ||
    !inField(sweep) ||
    mover.w < 2 * RIDER + 6
  );
}

function checkMover(
  map: MapDef,
  { mover, box: sweep }: Obstacles["swept"][number],
  { swept, goals, moverSolids }: Obstacles,
  faults: string[],
) {
  const { travel, period, dwell } = mover;
  const reflected = flip(mover);
  if (!validMover(mover, sweep)) faults.push("mover");
  if (
    !map.movers.some(
      (o) =>
        sameRect(o, reflected) &&
        o.travel.x === -travel.x &&
        o.travel.y === travel.y &&
        o.period === period &&
        o.dwell === dwell,
    )
  )
    faults.push("mover symmetry");
  // Past either end of its travel there is room for a rider, so nothing is crushed against a solid.
  const reach = rect(
    sweep.x - (travel.x ? CRUSH : 0),
    sweep.y - (travel.y ? CRUSH : 0),
    sweep.w + (travel.x ? 2 * CRUSH : 0),
    sweep.h + (travel.y ? 2 * CRUSH : 0),
  );
  if (
    overlapsAny(reach, moverSolids) ||
    swept.some((other) => other.mover !== mover && overlap(reach, other.box))
  )
    faults.push("mover in a solid");
  if (overlapsAny(sweep, goals)) faults.push("mover in a goal");
  if (
    overlap(sweep, around(map.ballAnchor, BALL)) ||
    map.spawns.some((spawn) => overlap(sweep, around(spawn, RIDER)))
  )
    faults.push("mover on a mark");
}
/**
 * What is wrong with a map's gadgets: each kind on whole even pixels inside the field, clear of the solids and of
 * each other by enough that the ball is never wedged, and its own mirror image left to right.
 */
export function gadgetFaults(map: MapDef): string[] {
  const faults: string[] = [];
  const { barriers, bumpers, ledges, movers, portals } = map;
  if (!(
    barriers.length ||
    bumpers.length ||
    ledges.length ||
    movers.length ||
    portals.length
  ))
    return faults;

  const context = obstacles(map);
  checkBarriers(map, faults);
  checkBumpers(map, context, faults);
  checkPortals(map, context, faults);
  checkLedges(map, context, faults);
  for (const moved of context.swept) checkMover(map, moved, context, faults);
  return faults;
}
