import { MAPS } from "./maps.js";
import {
  MIN_FEET,
  snapshotFloor,
  MAX_COUNTER,
  S,
  HALF,
  BODY,
  BALL_RADII,
  isBallMode,
  ballField,
  ballSpeed,
  ballBounce,
  type Combat,
  type Target,
  type Ball,
  type Tuning,
} from "./world.js";
import { plain, integer } from "./snapshot-values.js";
import { overlaps } from "./collision.js";

type MapData = (typeof MAPS)[Tuning["map"]];

function decodeImpact(
  data: unknown,
  tick: number,
  hits: number,
  map: MapData,
): Combat["impact"] | undefined {
  if (
    !plain(data) ||
    Object.keys(data).length !== 3 ||
    !integer(data.tick, 0, tick) ||
    !integer(data.x, 0, map.width * S) ||
    !integer(data.y, MIN_FEET, snapshotFloor(map.height))
  )
    return;
  const impact = { tick: data.tick, x: data.x, y: data.y };
  if (
    (!hits && (impact.tick || impact.x || impact.y)) ||
    (hits && !impact.tick)
  )
    return;

  return impact;
}

function decodeTarget(t: unknown, map: MapData): Target | undefined {
  if (
    !plain(t) ||
    Object.keys(t).length !== 6 ||
    !integer(t.x, HALF, map.width * S - HALF) ||
    !integer(t.feet, MIN_FEET, snapshotFloor(map.height)) ||
    !integer(t.vx, -9 * S, 9 * S) ||
    !integer(t.vy, -10 * S, 16 * S) ||
    typeof t.grounded !== "boolean" ||
    !integer(t.respawn, 0, 30) ||
    (!t.respawn && overlaps(t.x, t.feet, map.platforms)) ||
    (t.respawn && (t.feet - BODY <= map.height * S || t.vx || t.vy))
  )
    return;
  return {
    x: t.x,
    feet: t.feet,
    vx: t.vx,
    vy: t.vy,
    grounded: t.grounded,
    respawn: t.respawn,
  };
}

function tierOf(id: number) {
  return id === 1 ? 2 : id < 4 ? 1 : 0;
}
function decodeBall(
  b: unknown,
  mode: Tuning["experiment"],
  field: ReturnType<typeof ballField>,
  map: MapData,
  balls: Ball[],
): Ball | undefined {
  if (
    !plain(b) ||
    Object.keys(b).length !== 6 ||
    !integer(b.id, 1, 7) ||
    !integer(b.tier, 0, 2) ||
    b.tier !== tierOf(b.id)
  )
    return;
  const radius = BALL_RADII[b.tier]! * S;
  const id = b.id;
  if (
    !integer(b.x, field[0] * S + radius, (field[0] + field[2]) * S - radius) ||
    !integer(b.y, field[1] * S + radius, (field[1] + field[3]) * S - radius) ||
    !integer(b.vx, -8 * S, 8 * S) ||
    Math.abs(b.vx) !== ballSpeed(mode, b.tier) ||
    !integer(b.vy, -ballBounce(mode), (mode === "ball" ? 8 : 12) * S) ||
    balls.some(
      (a) =>
        a.id >= id ||
        a.id === Math.floor(id / 2) ||
        a.id === Math.floor(id / 4),
    )
  )
    return;

  const bx = b.x,
    by = b.y;
  if (
    mode !== "ball" &&
    map.platforms.some(
      ([x, y, w, h]) =>
        bx > x * S - radius &&
        bx < (x + w) * S + radius &&
        by > y * S - radius &&
        by < (y + h) * S + radius,
    )
  )
    return;

  return { id: b.id, tier: b.tier, x: bx, y: by, vx: b.vx, vy: b.vy };
}

type CombatHeader = Pick<Combat, "hits" | "falls"> & {
  balls: unknown[];
  target?: unknown;
  impact?: unknown;
};
function combatHeader(
  raw: unknown,
  mode: Tuning["experiment"],
): raw is CombatHeader {
  return !(
    !plain(raw) ||
    Object.keys(raw).length !== 5 ||
    !Array.isArray(raw.balls) ||
    raw.balls.length > 4 ||
    !integer(raw.hits, 0, isBallMode(mode) ? 7 : MAX_COUNTER) ||
    !integer(raw.falls, 0, MAX_COUNTER)
  );
}
function validHits(mode: Tuning["experiment"], balls: Ball[], hits: number) {
  if (isBallMode(mode)) {
    const remaining = balls.reduce((sum, b) => sum + (2 << b.tier) - 1, 0);
    return hits === 7 - remaining;
  }
  return !balls.length && (mode !== "movement" || !hits);
}
export function decodeCombat(
  raw: unknown,
  mode: Tuning["experiment"],
  tick: number,
  mapId: Tuning["map"],
): Combat | undefined {
  const field = ballField(mode, mapId);
  if (!combatHeader(raw, mode)) return;
  const map = MAPS[mapId];
  const impact = decodeImpact(raw.impact, tick, raw.hits, map);
  if (!impact) return;
  let target: Target | null = null;
  if (mode === "target") {
    const decoded = decodeTarget(raw.target, map);
    if (!decoded || raw.balls.length || raw.falls > raw.hits) return;
    target = decoded;
  } else if (raw.target !== null || raw.falls) return;
  const balls: Ball[] = [];
  for (const b of raw.balls) {
    const ball = decodeBall(b, mode, field, map, balls);
    if (!ball) return;
    balls.push(ball);
  }
  if (!validHits(mode, balls, raw.hits)) return;
  return { target, balls, hits: raw.hits, falls: raw.falls, impact };
}
