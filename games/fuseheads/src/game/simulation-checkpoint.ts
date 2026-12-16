import { getLevel, levelCount, type FuseLevel } from "../levels/index.js";
import { validHazards } from "./hazards.js";
import { validRulerState } from "./rulers.js";
import type { World } from "./world.js";

const plain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const fixed = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && integer(v * 16, min * 16, max * 16);
const exact = (v: Record<string, unknown>, fields: readonly string[]) =>
  Object.keys(v).length === fields.length &&
  fields.every((k) => Object.hasOwn(v, k));
const bodyFields = ["x", "y", "vx", "vy", "grounded", "facing"];
const playerFields = [
  ...bodyFields,
  "slot",
  "lives",
  "score",
  "invincible",
  "held",
  "respawn",
  "respawnTicks",
  "power",
  "powerTicks",
  "reversed",
];
const enemyFields = [
  ...bodyFields,
  "id",
  "type",
  "stun",
  "anger",
  "hp",
  "kicked",
  "phase",
  "variation",
];
const worldFields = [
  "pack",
  "levelIndex",
  "rng",
  "tick",
  "outcome",
  "players",
  "enemies",
  "nextPest",
  "nextSpawnAt",
  "tnt",
  "bumps",
  "broken",
  "moved",
  "revealed",
  "pickups",
  "hazards",
  "explosions",
];
const body = (v: Record<string, unknown>) =>
  fixed(v.x, -256, 896) &&
  fixed(v.y, -1024, 640) &&
  fixed(v.vx, -64, 64) &&
  fixed(v.vy, -64, 64) &&
  (v.facing === 1 || v.facing === -1) &&
  typeof v.grounded === "boolean";
const cell = (v: Record<string, unknown>) =>
  integer(v.column, 0, 19) && integer(v.row, 0, 29);
const cellIds = (a: unknown): a is number[] =>
  Array.isArray(a) &&
  a.length <= 600 &&
  a.every((n) => integer(n, 0, 599)) &&
  new Set(a).size === a.length;

type Objects = { bumps: unknown[]; pickups: unknown[]; explosions: unknown[] };
function objectList(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length <= 600;
}
function hasTileState(
  raw: Record<string, unknown>,
): raw is Record<string, unknown> & Objects & { revealed: number[] } {
  return (
    objectList(raw.bumps) &&
    objectList(raw.pickups) &&
    objectList(raw.explosions) &&
    cellIds(raw.broken) &&
    cellIds(raw.revealed) &&
    cellIds(raw.moved) &&
    validHazards(raw.hazards)
  );
}
function validPowers(p: Record<string, unknown>) {
  return (
    (p.power === 0 || p.power === 11 || p.power === 13) &&
    integer(p.powerTicks, 0, 65535) &&
    integer(p.reversed, 0, 302)
  );
}
function validRespawn(p: Record<string, unknown>) {
  return (
    (p.respawn === "active" ||
      p.respawn === "rising" ||
      p.respawn === "waiting" ||
      p.respawn === "climbing") &&
    integer(p.respawnTicks, 0, 901)
  );
}

function validPlayers(players: unknown[]): players is World["players"] {
  const slots = new Set<number>();
  for (const p of players) {
    if (
      !plain(p) ||
      !exact(p, playerFields) ||
      !body(p) ||
      !integer(p.slot, 0, 1) ||
      slots.has(p.slot) ||
      !integer(p.lives, 0, 99) ||
      !integer(p.score, 0, 99_999_999) ||
      !integer(p.invincible, 0, 302) ||
      !integer(p.held, 0, 7) ||
      !validRespawn(p) ||
      !validPowers(p)
    )
      return false;
    slots.add(p.slot);
  }
  return true;
}
function creatureType(level: FuseLevel, id: number) {
  if (id === -1) return level.boss?.spriteId;
  if (id < 1000) return level.pests[id]?.type;
  const cell = level.tiles[id - 1000];
  return cell === 27 ? 66 : cell === 28 ? 74 : undefined;
}
function validCreature(
  e: Record<string, unknown>,
  level: FuseLevel,
  id: number,
) {
  const expectedFields =
    e.slowed === true ? [...enemyFields, "slowed"] : enemyFields;
  if (id === -1) {
    if (!exact(e, [...enemyFields, "ruler"]) || !validRulerState(e.ruler))
      return false;
  } else if (!exact(e, expectedFields)) return false;
  return (
    body(e) &&
    integer(e.hp, 0, level.boss?.hp ?? 1) &&
    integer(e.anger, 0, 32) &&
    integer(e.stun, 0, 501) &&
    integer(e.phase, 0, 65535) &&
    integer(e.variation, 0, 31) &&
    typeof e.kicked === "boolean" &&
    e.kicked === (e.hp === 0) &&
    e.type === creatureType(level, id) &&
    typeof e.type === "number"
  );
}
function validEnemies(
  enemies: unknown[],
  level: FuseLevel,
  nextPest: number,
  revealed: number[],
): enemies is World["enemies"] {
  if (enemies.length > nextPest + revealed.length + (level.boss ? 1 : 0))
    return false;
  const ids = new Set<number>();
  for (const e of enemies) {
    if (!plain(e) || !integer(e.id, -1, 1599) || ids.has(e.id)) return false;
    if (!validCreature(e, level, e.id)) return false;
    if (e.id >= 1000 ? !revealed.includes(e.id - 1000) : e.id >= nextPest)
      return false;
    ids.add(e.id);
  }
  return true;
}

function validObjects(raw: Objects, tick: number, level: FuseLevel) {
  return (
    raw.explosions.every(
      (b) =>
        plain(b) &&
        exact(b, ["column", "row", "age"]) &&
        cell(b) &&
        integer(b.age, 0, 39),
    ) &&
    raw.bumps.every(
      (b) =>
        plain(b) &&
        exact(b, ["column", "row", "until"]) &&
        cell(b) &&
        integer(b.until, tick + 1, tick + 7),
    ) &&
    raw.pickups.every(
      (p) =>
        plain(p) &&
        exact(p, ["column", "row", "type", "y", "vy", "age"]) &&
        cell(p) &&
        integer(p.type, 11, 17) &&
        fixed(p.y, -1024, 496) &&
        fixed(p.vy, -64, 64) &&
        integer(p.age, 0, level.gemDuration),
    )
  );
}

function validRun(raw: Record<string, unknown>): raw is Record<
  string,
  unknown
> & {
  pack: World["pack"];
  levelIndex: number;
  tick: number;
} {
  return (
    (raw.pack === "original" || raw.pack === "bonus") &&
    integer(raw.levelIndex, 0, levelCount(raw.pack) - 1) &&
    integer(raw.tick, 0, 0xffffffff) &&
    integer(raw.rng, 0, 0xffffffff) &&
    integer(raw.tnt, 0, 3) &&
    integer(raw.nextSpawnAt, 0, 0xffffffff) &&
    (raw.outcome === "playing" ||
      raw.outcome === "cleared" ||
      raw.outcome === "lost")
  );
}

function validOutcome(
  outcome: unknown,
  players: World["players"],
  enemies: World["enemies"],
  remaining: number,
) {
  if (outcome === "lost") return !players.some((p) => p.lives > 0);
  if (outcome === "cleared")
    return remaining === 0 && !enemies.some((e) => e.id < 1000);
  return true;
}

/** Validate before restoring. The level owns the roster of creatures: a checkpoint
 * cannot introduce a new kind or reuse a defeated spawn twice. */
export function validWorld(raw: unknown): raw is World {
  if (
    !plain(raw) ||
    !exact(raw, worldFields) ||
    !validRun(raw) ||
    !hasTileState(raw) ||
    !Array.isArray(raw.players) ||
    raw.players.length > 2 ||
    !Array.isArray(raw.enemies)
  )
    return false;
  const level = getLevel(raw.levelIndex + 1, raw.pack);
  if (!integer(raw.nextPest, 0, level.pests.length)) return false;
  if (
    !validPlayers(raw.players) ||
    !validEnemies(raw.enemies, level, raw.nextPest, raw.revealed)
  )
    return false;
  if (
    !validOutcome(
      raw.outcome,
      raw.players,
      raw.enemies,
      level.pests.length - raw.nextPest,
    )
  )
    return false;
  return validObjects(raw, raw.tick, level);
}
