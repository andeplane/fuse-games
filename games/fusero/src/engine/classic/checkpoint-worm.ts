import { OUTER_MS } from "./classic-clock.js";
import { CLASSIC_WEAPONS } from "./catalog.js";
import type { WeaponSlot } from "./combat-types.js";
import { POSITION_RECORDS, type PositionRecorder } from "./history.js";
import type { Worm } from "./model.js";
import { INPUT_MASK, type ClassicRope } from "./physics-types.js";
import { decodeNativeAi } from "./ai-codec.js";
import {
  record,
  keys,
  integer,
  native,
  clock,
  memberId,
  weaponId,
  motion,
  type WorldBounds,
} from "./checkpoint-fields.js";

const WORM_KEYS = [
  "id",
  "slot",
  "x",
  "y",
  "vx",
  "vy",
  "aim",
  "facing",
  "moveFacing",
  "aimSpeed",
  "onGround",
  "input",
  "health",
  "alive",
  "rope",
  "weapon",
  "slots",
  "kills",
  "deaths",
  "suicides",
  "damageScore",
  "lives",
  "respawnAtMs",
  "spawnedOnce",
  "respawnRequested",
  "weaponsReady",
  "positionRecordings",
  "lastInputTimeMs",
  "canRespawnNow",
  "ai",
] as const;
const MAX_ROF = Math.max(
  ...CLASSIC_WEAPONS.map((weapon) => Math.fround(weapon.rofMs / 1000)),
);
function rope(raw: unknown): ClassicRope | null | undefined {
  if (raw === null) return null;
  if (!record(raw) || !keys(raw, ["x", "y", "vx", "vy", "state", "attachedId"]))
    return;
  const { x, y, vx, vy, state, attachedId } = raw;
  if (
    !native(x) ||
    !native(y) ||
    !native(vx) ||
    !native(vy) ||
    (state !== "shooting" &&
      state !== "falling" &&
      state !== "terrain" &&
      state !== "worm") ||
    (state === "worm" ? !memberId(attachedId) : attachedId !== null)
  )
    return;
  return {
    x,
    y,
    vx,
    vy,
    state,
    attachedId: state === "worm" ? (attachedId as string) : null,
  };
}

function slots(raw: unknown): WeaponSlot[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 5) return;
  const result: WeaponSlot[] = [];
  for (const value of raw) {
    if (
      !record(value) ||
      !keys(value, ["weaponId", "charge", "reloading", "lastFire"])
    )
      return;
    const { weaponId: id, charge, reloading, lastFire } = value;
    if (
      !weaponId(id) ||
      !native(charge) ||
      charge < 0 ||
      charge > 1 ||
      typeof reloading !== "boolean" ||
      !native(lastFire) ||
      lastFire < -Math.fround(0.011) ||
      lastFire > MAX_ROF
    )
      return;
    result.push({ weaponId: id, charge, reloading, lastFire });
  }
  return result;
}

function positionRecorder(raw: unknown): PositionRecorder | undefined {
  if (!record(raw) || !keys(raw, ["cursor", "count", "positions"])) return;
  const { cursor, count, positions } = raw;
  if (
    !integer(cursor, 0, POSITION_RECORDS - 1) ||
    !integer(count, 0, POSITION_RECORDS) ||
    !Array.isArray(positions) ||
    positions.length !== POSITION_RECORDS
  )
    return;
  const decoded: PositionRecorder["positions"] = [];
  for (const value of positions) {
    if (!record(value) || !keys(value, ["x", "y"])) return;
    const { x, y } = value;
    if (!native(x) || !native(y)) return;
    decoded.push({ x, y });
  }
  return { cursor, count, positions: decoded };
}

function orientation(raw: Record<string, unknown>) {
  const { aim, facing, moveFacing, aimSpeed, onGround, input } = raw;
  if (
    !native(aim) ||
    aim < -90 ||
    aim > 60 ||
    (facing !== -1 && facing !== 1) ||
    (moveFacing !== -1 && moveFacing !== 1) ||
    !native(aimSpeed) ||
    typeof onGround !== "boolean" ||
    !integer(input, 0, INPUT_MASK)
  )
    return;
  return { aim, facing, moveFacing, aimSpeed, onGround, input } as const;
}
function score(raw: Record<string, unknown>) {
  const { kills, deaths, suicides, damageScore, lives } = raw;
  if (
    !integer(kills) ||
    !integer(deaths) ||
    !integer(suicides) ||
    !native(damageScore) ||
    !(lives === -2 || integer(lives, -1, 150))
  )
    return;
  return { kills, deaths, suicides, damageScore, lives } as const;
}
function respawn(raw: Record<string, unknown>, elapsedMs: number) {
  const {
    respawnAtMs,
    spawnedOnce,
    respawnRequested,
    weaponsReady,
    lastInputTimeMs,
    canRespawnNow,
  } = raw;
  if (
    !(respawnAtMs === null || clock(respawnAtMs)) ||
    typeof spawnedOnce !== "boolean" ||
    typeof respawnRequested !== "boolean" ||
    typeof weaponsReady !== "boolean" ||
    !clock(lastInputTimeMs) ||
    lastInputTimeMs > Math.max(0, elapsedMs - OUTER_MS) ||
    typeof canRespawnNow !== "boolean"
  )
    return;
  return {
    respawnAtMs,
    spawnedOnce,
    respawnRequested,
    weaponsReady,
    lastInputTimeMs,
    canRespawnNow,
  };
}
function vitals(raw: Record<string, unknown>) {
  const { health, alive, weapon } = raw;
  if (
    !native(health) ||
    health < 0 ||
    health > 100 ||
    typeof alive !== "boolean" ||
    !integer(weapon, 0, 4)
  )
    return;
  return { health, alive, weapon };
}
function checkpointSeat({ id, slot }: Record<string, unknown>) {
  if (!memberId(id) || !integer(slot, 0, 4)) return;
  return { id, slot };
}
export function worm(
  raw: unknown,
  elapsedMs: number,
  { width, height }: WorldBounds,
): Worm | undefined {
  if (!record(raw) || !keys(raw, WORM_KEYS)) return;
  const seat = checkpointSeat(raw);
  const movement = motion(raw),
    heading = orientation(raw),
    status = vitals(raw);
  const stats = score(raw),
    life = respawn(raw, elapsedMs);
  const decodedRope = rope(raw.rope),
    decodedSlots = slots(raw.slots);
  const decodedPositions = positionRecorder(raw.positionRecordings);
  const ai = decodeNativeAi(raw.ai, elapsedMs, width, height);
  if (
    !seat ||
    !movement ||
    !heading ||
    !status ||
    !stats ||
    !life ||
    decodedRope === undefined ||
    !decodedSlots ||
    !decodedPositions ||
    ai === undefined ||
    (status.alive && stats.lives === -1)
  )
    return;
  return {
    ...seat,
    ...movement,
    ...heading,
    health: status.health,
    alive: status.alive,
    rope: decodedRope,
    weapon: status.weapon,
    slots: decodedSlots,
    ...stats,
    ...life,
    positionRecordings: decodedPositions,
    ai,
  };
}
