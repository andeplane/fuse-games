import { inShape, apart } from "./collide.js";
import { drift, freshBarriers } from "./gadgets.js";
import { isCircle, isSeed, type MapDef, type Pt, type Rect } from "./maps.js";
import { SUB } from "./math.js";
import { RIDER, BALL, squared } from "./level-shapes.js";
import { gadgetFaults } from "./gadget-faults.js";
import { levelCandidate } from "./level-candidate.js";

/** Squared pixel distance to a solid, measured across wrapping seams. */
function gapAt(map: MapDef, { x, y }: Pt, r: Rect): number {
  const d = apart(x, y, (r.x + r.w / 2) * SUB, (r.y + r.h / 2) * SUB, map);
  const dx = Math.max(0, Math.abs(d.dx) - (r.w * SUB) / 2),
    dy = Math.max(0, Math.abs(d.dy) - (r.h * SUB) / 2);
  return dx * dx + dy * dy;
}
const gap = (map: MapDef, { x, y }: Pt, r: Rect) =>
  gapAt(map, { x: x * SUB, y: y * SUB }, r);
const freeAt = (map: MapDef, point: Pt, radius: number): boolean =>
  (map.wrapX || (point.x >= radius && point.x <= map.w * SUB - radius)) &&
  (map.wrapY || (point.y >= radius && point.y <= map.h * SUB - radius)) &&
  map.solids.every((r) => gapAt(map, point, r) >= radius * radius);
export const levelFree = (
  map: MapDef,
  x: number,
  y: number,
  radius: number,
): boolean => freeAt(map, { x: x * SUB, y: y * SUB }, radius * SUB);

/** Flood the ball's free configuration space; infinite air-jumps also let riders use these corridors. */
function reachable(map: MapDef): boolean {
  const size = 8,
    cols = Math.floor(map.w / size),
    rows = Math.floor(map.h / size);
  const seen = new Set<number>(),
    queue: number[] = [];
  const add = ({ x, y }: Pt) => {
    if (map.wrapX) x = (x + cols) % cols;
    if (map.wrapY) y = (y + rows) % rows;
    if (x < 0 || y < 0 || x >= cols || y >= rows) return;
    const key = y * cols + x;
    if (seen.has(key)) return;
    seen.add(key);
    if (levelFree(map, x * size + 4, y * size + 4, BALL)) queue.push(key);
  };
  const ax = Math.floor(map.ballAnchor.x / size),
    ay = Math.floor(map.ballAnchor.y / size);
  // The anchor can touch a platform exactly; the nearest cell centre may be inside that platform.
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) add({ x: ax + dx, y: ay + dy });
  for (let at = 0; at < queue.length; at++) {
    const key = queue[at]!,
      x = key % cols,
      y = Math.floor(key / cols);
    add({ x: x - 1, y: y });
    add({ x: x + 1, y: y });
    add({ x: x, y: y - 1 });
    add({ x: x, y: y + 1 });
  }
  return [...map.goals, ...map.spawns.map((p) => ({ ...p, r: 16 }))].every(
    (shape) =>
      queue.some((key) => {
        const x = (key % cols) * size + 4,
          y = Math.floor(key / cols) * size + 4;
        return inShape(x * SUB, y * SUB, shape, map);
      }),
  );
}

/** The same drop grid as handmade-map tests, using the engine's autonomous ball flight. */
function deadRest(map: MapDef): string | undefined {
  const W = map.w,
    H = map.h;
  for (let x = 10; x < W; x += 20)
    for (let y = 15; y < H; y += 30) {
      if (
        !levelFree(map, x, y, BALL) ||
        map.goals.some((g) => inShape(x * SUB, y * SUB, g, map))
      )
        continue;
      for (const vx of [0, 2, -2]) {
        const fault = dropFault(map, { x, y }, vx);
        if (fault) return fault;
      }
    }
  return;
}

const REST_STEPS = 120;
const DROP_SAMPLE = 4800;
const DROP_LIMIT = DROP_SAMPLE + REST_STEPS;

function dropFault(map: MapDef, { x, y }: Pt, vx: number): string | undefined {
  const ball = { x: x * SUB, y: y * SUB, vx: vx * SUB, vy: 0 };
  const barriers = freshBarriers(map);
  let still = 0,
    lastX = -1,
    lastY = -1;
  for (let step = 1; step <= DROP_LIMIT; step++) {
    const beforeX = ball.x,
      beforeY = ball.y;
    const by = drift(ball, map, barriers, step);
    if (step === DROP_SAMPLE) {
      lastX = ball.x;
      lastY = ball.y;
    }
    if (map.goals.some((g) => inShape(ball.x, ball.y, g, map))) return;
    // A ball carried by a mover rests relative to the mover.
    still =
      ball.x === beforeX + by.x && ball.y === beforeY + by.y ? still + 1 : 0;
    if (still >= REST_STEPS) break;
  }
  if (still < REST_STEPS && (ball.x !== lastX || ball.y !== lastY))
    return map.wrapY
      ? undefined
      : `moving from ${x},${y} at ${ball.x / SUB},${ball.y / SUB}`;
  return blockedRest(map, ball, { x, y });
}
function blockedRest(map: MapDef, { x: bx, y: by }: Pt, { x, y }: Pt) {
  const reach = (RIDER + BALL) * SUB;
  if (
    !freeAt(map, { x: bx, y: by - reach }, RIDER * SUB) &&
    !freeAt(map, { x: bx - reach, y: by - SUB }, RIDER * SUB) &&
    !freeAt(map, { x: bx + reach, y: by - SUB }, RIDER * SUB)
  )
    return `rest from ${x},${y} at ${bx},${by} sub-units`;
}

function symmetry(map: MapDef) {
  const { w: W, h: H } = map;
  const flip = (r: Rect): Rect => ({ ...r, x: W - r.x - r.w });
  const key = (r: Rect) =>
    `${map.wrapX ? (r.x + W) % W : r.x},${map.wrapY ? (r.y + H) % H : r.y},${r.w},${r.h}`;
  return { key, flip };
}
function checkSolids(map: MapDef, faults: string[]) {
  const { w: W, h: H } = map;
  const { key, flip } = symmetry(map);
  const solids = new Set(map.solids.map(key));
  for (const r of map.solids) {
    if (
      ![r.x, r.y, r.w, r.h].every((n) => Number.isInteger(n) && n % 2 === 0) ||
      r.x < 0 ||
      r.y < 0 ||
      r.x >= W ||
      r.y >= H ||
      r.w <= 0 ||
      r.h <= 0 ||
      r.x + r.w > (map.wrapX ? 2 * W : W) ||
      r.y + r.h > (map.wrapY ? 2 * H : H)
    )
      faults.push("solid");
    if (!solids.has(key(flip(r)))) faults.push("symmetry");
  }
}
function checkSpawns(map: MapDef, faults: string[]) {
  const W = map.w;
  if (
    map.ballAnchor.x !== W / 2 ||
    map.spawns.length % 2 !== 0 ||
    map.spawns.some((spawn, place) => {
      // Every mark has its mirror image on the other side, and a side's marks stand on its own half.
      const other = map.spawns[place ^ 1];
      return (
        !other ||
        spawn.x !== W - other.x ||
        spawn.y !== other.y ||
        (place % 2 === 0 ? spawn.x >= W / 2 - 2 * RIDER : false)
      );
    }) ||
    map.spawns.some((a, i) =>
      map.spawns.some(
        (b, j) =>
          i < j && squared(a.x - b.x) + squared(a.y - b.y) < squared(3 * RIDER),
      ),
    )
  )
    faults.push("fairness");
}
function checkClouds(map: MapDef, faults: string[]) {
  const { w: W, h: H } = map;
  if (!map.clouds.length) faults.push("clouds");
  for (const c of map.clouds) {
    if (
      ![c.x, c.y, c.r].every(Number.isInteger) ||
      c.r < 2 * BALL ||
      c.x < 0 ||
      c.x > W ||
      c.y < 0 ||
      c.y > H ||
      squared(c.x - map.ballAnchor.x) + squared(c.y - map.ballAnchor.y) <=
        squared(c.r)
    )
      faults.push("cloud");
    if (
      !map.clouds.some(
        (other) => other.x === W - c.x && other.y === c.y && other.r === c.r,
      )
    )
      faults.push("cloud symmetry");
  }
}
function checkGoals(map: MapDef, faults: string[]) {
  const { key, flip } = symmetry(map);
  const W = map.w;
  for (const g of map.goals) {
    const x = isCircle(g) ? g.x : g.x + g.w / 2,
      y = isCircle(g) ? g.y : g.y + g.h / 2;
    if (!levelFree(map, x, y, BALL)) faults.push("goal");
    if (
      x > W / 2 !== map.spawns[g.team].x < W / 2 ||
      squared(x - map.ballAnchor.x) + squared(y - map.ballAnchor.y) <= 100 * 100
    )
      faults.push("goal fairness");
    if (
      !map.goals.some(
        (other) =>
          other.team !== g.team &&
          (isCircle(g) && isCircle(other)
            ? other.x === W - g.x && other.y === g.y && other.r === g.r
            : !isCircle(g) && !isCircle(other) && key(other) === key(flip(g))),
      )
    )
      faults.push("goal symmetry");
  }
  if (![0, 1].every((team) => map.goals.some((g) => g.team === team)))
    faults.push("goals");
}
function checkSeams(map: MapDef, faults: string[]) {
  const { w: W, h: H } = map;
  const opening = (length: number, open: (at: number) => boolean) => {
    let best = 0,
      run = 0;
    for (let at = 0; at < length; at++) {
      run = open(at) ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return best;
  };
  const sides = opening(
    H,
    (y) => !map.solids.some((r) => gap(map, { x: 0, y: y }, r) === 0),
  );
  const ends = opening(
    W,
    (x) => !map.solids.some((r) => gap(map, { x: x, y: 0 }, r) === 0),
  );
  if (map.wrapX ? sides <= RIDER * 2 + 8 : sides !== 0) faults.push("wrapX");
  if (map.wrapY ? ends <= RIDER * 2 + 8 : ends !== 0) faults.push("wrapY");
}
/** Shared acceptance checks for written and generated maps. Empty means playable. */
export function levelFaults(map: MapDef): string[] {
  const faults: string[] = [],
    W = map.w,
    H = map.h;
  if (![W, H].every((n) => Number.isInteger(n) && n % 2 === 0 && n >= 64))
    faults.push("field");

  checkSolids(map, faults);
  checkSpawns(map, faults);
  checkClouds(map, faults);
  for (const spawn of map.spawns)
    if (
      !levelFree(map, spawn.x, spawn.y, RIDER) ||
      !map.solids.some(
        (r) => gap(map, { x: spawn.x, y: spawn.y + RIDER + 1 }, r) === 0,
      )
    )
      faults.push("spawn");
  if (!levelFree(map, map.ballAnchor.x, map.ballAnchor.y, BALL))
    faults.push("anchor");
  checkGoals(map, faults);
  faults.push(...gadgetFaults(map));
  checkSeams(map, faults);
  if (!faults.length && !reachable(map)) faults.push("reachability");
  if (!faults.length) {
    const dead = deadRest(map);
    if (dead) faults.push(`dead rest: ${dead}`);
  }
  return faults;
}

/** Bounded work even for adversarial seeds. This original, open-corridor layout is independently tested. */
export const fallbackLevel = (): MapDef => {
  const level = levelCandidate(0, false);
  return { ...level, solids: level.solids.filter((r) => r.y !== 96) };
};
export function generateLevel(seed: number): MapDef {
  let attempt = isSeed(seed) ? seed : 0;
  for (let count = 0; count < 8; count++) {
    const level = levelCandidate(attempt);
    if (!levelFaults(level).length) return level;
    // The gadgets may be what is wrong with it: the same layout without them is tried before moving on.
    if (
      level.barriers.length +
        level.bumpers.length +
        level.portals.length +
        level.ledges.length +
        level.movers.length >
      0
    ) {
      const bare = levelCandidate(attempt, false);
      if (!levelFaults(bare).length) return bare;
    }
    attempt = (attempt + 0x9e3779b9) >>> 0;
  }
  return fallbackLevel();
}

export { levelCandidate } from "./level-candidate.js";
export { gadgetFaults, sweepOf } from "./gadget-faults.js";
