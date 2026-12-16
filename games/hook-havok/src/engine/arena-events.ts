import { MIN_FEET, snapshotFloor, S, type Tuning } from "./world.js";
import { MAPS } from "./maps.js";
import { hazardsLive } from "./zones.js";
import { type PowerKind } from "./power-rules.js";
import { bombFloor, type Bomb, type Knockout } from "./bomb.js";
import {
  IDS_PER_SLOT,
  lastBombId,
  BOMB_CEILING,
  BOMBLET_FUSE,
  BOMBLETS,
  EVENT_TICKS,
  FUSE_TICKS,
  MAX_BOMBS,
  MAX_BOMB_SPEED,
  MAX_EVENTS,
} from "./bomb-rules.js";

import { type Arena } from "./arena-state.js";

import { validId, plain, integer } from "./snapshot-values.js";

type Snapshot = Record<string, unknown>;
type Pool = readonly PowerKind[];

function validIdentity(
  b: Snapshot,
  tick: number,
  cluster: boolean,
): b is Snapshot & Pick<Bomb, "id" | "kind" | "owner"> {
  return (
    integer(b.id, 0, lastBombId(tick)) &&
    validId(b.owner) &&
    bombKind(b.kind, cluster) &&
    // A thrown bomb takes the slot's first id, its children take the three after it.
    (b.id % IDS_PER_SLOT === 0) === (b.kind !== "bomblet")
  );
}
function canAppend(bombs: Bomb[], b: Pick<Bomb, "kind" | "id" | "owner">) {
  return !(
    bombs.some((old) => old.id >= b.id) ||
    bombs.filter(
      (old) =>
        old.owner === b.owner &&
        (old.kind === "bomblet") === (b.kind === "bomblet"),
    ).length >= (b.kind === "bomblet" ? BOMBLETS : 1)
  );
}

/** Chronological presentation events inside the retention window. */
function decodeEvents<T>(
  raw: unknown,
  tick: number,
  keys: number,
  parse: (e: Record<string, unknown>) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_EVENTS) return;
  const out: T[] = [];
  let last = 0;
  for (const e of raw) {
    if (
      !plain(e) ||
      Object.keys(e).length !== keys ||
      !integer(e.tick, Math.max(1, tick - EVENT_TICKS + 1), tick) ||
      e.tick < last
    )
      return;
    last = e.tick;
    const parsed = parse(e);
    if (!parsed) return;
    out.push(parsed);
  }
  return out;
}
const bombKind = (v: unknown, cluster: boolean): v is Bomb["kind"] =>
  v === "plain" || (cluster && (v === "cluster" || v === "bomblet"));
/**
 * Ids from tick × 32 + slot × 4 (+ 1–3 for bomblets): unique and ascending.
 * That the slot is the owner's is checked once the keepers decode.
 */
function decodeBombs(
  raw: unknown,
  tick: number,
  cluster: boolean,
  map: Tuning["map"],
): Bomb[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_BOMBS) return;
  const bombs: Bomb[] = [],
    speed = MAX_BOMB_SPEED * S,
    bombX = (v: unknown): v is number => integer(v, 0, MAPS[map].width * S),
    bombY = (v: unknown): v is number =>
      integer(v, BOMB_CEILING * S, bombFloor(map));
  for (const b of raw) {
    if (
      !plain(b) ||
      Object.keys(b).length !== 8 ||
      !validIdentity(b, tick, cluster) ||
      !bombX(b.x) ||
      !bombY(b.y) ||
      !integer(b.vx, -speed, speed) ||
      !integer(b.vy, -speed, speed) ||
      !integer(b.fuse, 1, b.kind === "bomblet" ? BOMBLET_FUSE : FUSE_TICKS) ||
      !canAppend(bombs, b)
    )
      return;
    bombs.push({
      id: b.id,
      owner: b.owner,
      kind: b.kind,
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
      fuse: b.fuse,
    });
  }
  return bombs;
}

function readKnockouts(raw: Snapshot, arena: Arena) {
  const { tuning, tick } = arena;
  const { width, height } = MAPS[tuning.map],
    inX = (v: unknown): v is number => integer(v, 0, width * S);
  return decodeEvents(raw.knockouts, tick, 6, (e) =>
    (e.cause === "bomb"
      ? tuning.bomb !== "off" && validId(e.by)
      : e.cause === "hazard" &&
        hazardsLive(tuning) &&
        (e.by === "" || (validId(e.by) && e.by !== e.target))) &&
    validId(e.target) &&
    inX(e.x) &&
    integer(e.y, -3000 * S, snapshotFloor(height))
      ? {
          tick: e.tick as number,
          by: e.by as string,
          target: e.target,
          x: e.x,
          y: e.y,
          cause: e.cause as Knockout["cause"],
        }
      : undefined,
  );
}
function readHits(raw: Snapshot, arena: Arena, pool: Pool) {
  const { tuning } = arena;
  const { width, height } = MAPS[tuning.map],
    inX = (v: unknown): v is number => integer(v, 0, width * S),
    chestY = (v: unknown): v is number =>
      integer(v, -3000 * S, snapshotFloor(height));

  const shieldPops = decodeEvents(raw.shieldPops, arena.tick, 4, (e) =>
    validId(e.target) && inX(e.x) && chestY(e.y)
      ? { tick: e.tick as number, target: e.target, x: e.x, y: e.y }
      : undefined,
  );
  if (!shieldPops || (!pool.includes("shield") && shieldPops.length)) return;
  arena.shieldPops = shieldPops;
  const h = raw.hit;
  if (h !== null) {
    if (
      !plain(h) ||
      Object.keys(h).length !== 5 ||
      !integer(h.tick, 1, arena.tick) ||
      !validId(h.by) ||
      !validId(h.target) ||
      h.by === h.target ||
      !integer(h.x, 0, width * S) ||
      !integer(h.y, MIN_FEET, snapshotFloor(height))
    )
      return;
    arena.hit = { tick: h.tick, by: h.by, target: h.target, x: h.x, y: h.y };
  }

  return true;
}
export function readEvents(raw: Snapshot, arena: Arena, pool: Pool) {
  if (!readHits(raw, arena, pool)) return;
  const { tuning } = arena;
  const { width } = MAPS[tuning.map];
  const inX = (v: unknown): v is number => integer(v, 0, width * S);
  const tick = arena.tick,
    inY = (v: unknown): v is number =>
      integer(v, BOMB_CEILING * S, bombFloor(tuning.map)),
    cluster = pool.includes("cluster"),
    bombs = decodeBombs(raw.bombs, tick, cluster, tuning.map),
    blasts = decodeEvents(raw.blasts, tick, 6, (e) =>
      integer(e.id, 0, lastBombId(tick)) &&
      validId(e.owner) &&
      bombKind(e.kind, cluster) &&
      inX(e.x) &&
      inY(e.y)
        ? {
            tick: e.tick as number,
            id: e.id,
            owner: e.owner,
            kind: e.kind,
            x: e.x,
            y: e.y,
          }
        : undefined,
    ),
    knockouts = readKnockouts(raw, arena);
  if (
    !bombs ||
    !blasts ||
    !knockouts ||
    (tuning.bomb === "off" && (bombs.length || blasts.length))
  )
    return;
  arena.bombs = bombs;
  arena.blasts = blasts;
  arena.knockouts = knockouts;

  return true;
}
