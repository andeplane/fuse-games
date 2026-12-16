import { OUTER_MS, PHYSICS_MS } from "./classic-clock.js";
import {
  MAX_CLASSIC_PROJECTILES,
  type ClassicProjectileState,
  type CombatEffect,
  type PreparedShot,
} from "./combat-types.js";
import { parseSettings } from "./match.js";
import type { ClassicBonus } from "./match-types.js";
import type { World, Worm } from "./model.js";
import { decodeTerrain } from "./terrain.js";
import {
  record,
  keys,
  integer,
  clock,
  memberId,
  type WorldBounds,
} from "./checkpoint-fields.js";
import { worm } from "./checkpoint-worm.js";
import {
  projectile,
  pendingShot,
  PROJECTILE_KEYS,
} from "./checkpoint-projectile.js";
import { effect, bonus } from "./checkpoint-effects.js";
import {
  decodeNativeAiShared,
  encodeNativeAi,
  encodeNativeAiShared,
} from "./ai-codec.js";

export type WormView = Omit<Worm, "ai">;
export type WorldView = Omit<World, "worms" | "aiShared"> & {
  worms: WormView[];
};

const WORLD_KEYS = [
  "seed",
  "step",
  "phase",
  "winner",
  "settings",
  "terrain",
  "worms",
  "bonuses",
  "nextBonusAtMs",
  "elapsedMs",
  "nextId",
  "rng",
  "projectiles",
  "effects",
  "lastClientPhysicsMs",
  "pendingShots",
  "aiShared",
] as const;

/** Independent presentation/checkpoint copies cannot mutate the authoritative world or its nested arrays. */
function cloneSharedState(world: World): WorldView {
  const { aiShared, ...visible } = world;
  void aiShared;
  return {
    ...visible,
    settings: { ...world.settings },
    terrain: { ...world.terrain, rows: [...world.terrain.rows] },
    worms: world.worms.map((value) => {
      const { ai, ...visibleWorm } = value;
      void ai;
      return {
        ...visibleWorm,
        rope: value.rope ? { ...value.rope } : null,
        slots: value.slots.map((slot) => ({ ...slot })),
        positionRecordings: {
          ...value.positionRecordings,
          positions: value.positionRecordings.positions.map((position) => ({
            ...position,
          })),
        },
      };
    }),
    projectiles: world.projectiles,
    effects: world.effects.map((value) => ({ ...value })),
    bonuses: world.bonuses.map((value) => ({ ...value })),
    pendingShots: world.pendingShots.map((value) => ({ ...value })),
  };
}
export function toView(world: World): WorldView {
  return {
    ...cloneSharedState(world),
    projectiles: world.projectiles.map((value) => ({ ...value })),
  };
}
export function encodeWorld(world: World): unknown {
  const view = cloneSharedState(world);
  return {
    ...view,
    aiShared: encodeNativeAiShared(world.aiShared),
    worms: view.worms.map((value, index) => ({
      ...value,
      ai: encodeNativeAi(world.worms[index]!.ai),
    })),
    projectiles: world.projectiles.map((value) =>
      PROJECTILE_KEYS.map((key) => value[key]),
    ),
  };
}

function worldHeader(raw: Record<string, unknown>) {
  const {
    seed,
    rng,
    step,
    elapsedMs,
    phase,
    winner,
    nextId,
    nextBonusAtMs,
    lastClientPhysicsMs,
  } = raw;
  if (
    !integer(seed) ||
    !integer(rng) ||
    !integer(step) ||
    !clock(elapsedMs) ||
    elapsedMs !== step * OUTER_MS ||
    !clock(lastClientPhysicsMs) ||
    lastClientPhysicsMs !==
      Math.floor(Math.max(0, elapsedMs - OUTER_MS) / PHYSICS_MS) * PHYSICS_MS ||
    (phase !== "play" && phase !== "done") ||
    !integer(nextId, 1) ||
    !clock(nextBonusAtMs)
  )
    return;
  return {
    seed,
    rng,
    step,
    elapsedMs,
    phase,
    winner,
    nextId,
    nextBonusAtMs,
    lastClientPhysicsMs,
  } as const;
}
function entityTables(raw: Record<string, unknown>) {
  if (
    !Array.isArray(raw.worms) ||
    raw.worms.length < 1 ||
    raw.worms.length > 5 ||
    !Array.isArray(raw.projectiles) ||
    raw.projectiles.length > MAX_CLASSIC_PROJECTILES ||
    !Array.isArray(raw.effects) ||
    raw.effects.length > 12_000 ||
    !Array.isArray(raw.bonuses) ||
    raw.bonuses.length > 32 ||
    !Array.isArray(raw.pendingShots) ||
    raw.pendingShots.length > 5
  )
    return;
  return {
    worms: raw.worms,
    projectiles: raw.projectiles,
    effects: raw.effects,
    bonuses: raw.bonuses,
    pendingShots: raw.pendingShots,
  };
}
type Tables = NonNullable<ReturnType<typeof entityTables>>;
type Header = NonNullable<ReturnType<typeof worldHeader>>;
type Within = (x: number, y: number) => boolean;

function validReferences(
  worms: Worm[],
  memberIds: Set<string>,
  { phase, winner }: Header,
) {
  if (
    (phase === "play"
      ? winner !== null
      : !memberId(winner) || !memberIds.has(winner)) ||
    worms.some(
      (value) =>
        value.rope?.state === "worm" &&
        (!memberIds.has(value.rope.attachedId!) ||
          value.rope.attachedId === value.id),
    ) ||
    worms.some(
      (value) =>
        value.ai?.targetWormId !== null &&
        value.ai?.targetWormId !== undefined &&
        !memberIds.has(value.ai.targetWormId),
    )
  )
    return false;
  return true;
}

function decodeRoster(
  raw: Tables,
  header: Header,
  terrain: WorldBounds,
  within: Within,
) {
  const worms: Worm[] = [];
  for (const value of raw.worms) {
    const decoded = worm(value, header.elapsedMs, terrain);
    if (!decoded) return;
    worms.push(decoded);
  }
  const memberIds = new Set(worms.map((value) => value.id));
  if (
    memberIds.size !== worms.length ||
    worms.some(
      (value, index) => index > 0 && value.slot <= worms[index - 1]!.slot,
    ) ||
    worms.some(
      (value) =>
        !within(value.x, value.y) ||
        (value.rope && !within(value.rope.x, value.rope.y)) ||
        value.positionRecordings.positions.some(
          (position) => !within(position.x, position.y),
        ),
    ) ||
    !validReferences(worms, memberIds, header)
  )
    return;
  return { worms, memberIds };
}
type Frame = { elapsedMs: number; memberIds: Set<string>; within: Within };
function decodeProjectiles(
  raw: Tables,
  { elapsedMs, memberIds, within }: Frame,
) {
  const projectiles: ClassicProjectileState[] = [];
  for (const value of raw.projectiles) {
    const decoded = projectile(value, elapsedMs);
    if (
      !decoded ||
      !memberIds.has(decoded.owner) ||
      !within(decoded.x, decoded.y) ||
      !within(decoded.oldX, decoded.oldY)
    )
      return;
    projectiles.push(decoded);
  }
  return projectiles;
}
function decodeEffects(raw: Tables, { memberIds }: Frame) {
  const effects: CombatEffect[] = [];
  for (const value of raw.effects) {
    const decoded = effect(value);
    if (
      !decoded ||
      (decoded.owner !== undefined && !memberIds.has(decoded.owner))
    )
      return;
    effects.push(decoded);
  }
  return effects;
}
function decodeBonuses(raw: Tables, { elapsedMs, within }: Frame) {
  const bonuses: ClassicBonus[] = [];
  for (const value of raw.bonuses) {
    const decoded = bonus(value, elapsedMs);
    if (!decoded || !within(decoded.x, decoded.y)) return;
    bonuses.push(decoded);
  }
  return bonuses;
}
function decodePending(raw: Tables, { elapsedMs, memberIds, within }: Frame) {
  const pendingShots: PreparedShot[] = [];
  for (const value of raw.pendingShots) {
    const decoded = pendingShot(value, elapsedMs);
    if (
      !decoded ||
      !memberIds.has(decoded.owner) ||
      !within(decoded.x, decoded.y)
    )
      return;
    pendingShots.push(decoded);
  }
  return pendingShots;
}
function decodeEntities(raw: Tables, frame: Frame) {
  const projectiles = decodeProjectiles(raw, frame);
  if (!projectiles) return;
  const effects = decodeEffects(raw, frame);
  if (!effects) return;
  const bonuses = decodeBonuses(raw, frame);
  if (!bonuses) return;
  const pendingShots = decodePending(raw, frame);
  if (!pendingShots) return;
  return { projectiles, effects, bonuses, pendingShots };
}
function validOrder(
  worms: Worm[],
  {
    projectiles,
    effects,
    bonuses,
    pendingShots,
  }: NonNullable<ReturnType<typeof decodeEntities>>,
  nextId: number,
) {
  const ids = [...projectiles, ...effects].map((value) => value.id);
  const slotsById = new Map(worms.map((value) => [value.id, value.slot]));
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => id >= nextId) ||
    new Set(projectiles.map((value) => value.slot)).size !==
      projectiles.length ||
    new Set(bonuses.map((value) => value.id)).size !== bonuses.length ||
    pendingShots.some(
      (value, index) =>
        index > 0 &&
        slotsById.get(value.owner)! <=
          slotsById.get(pendingShots[index - 1]!.owner)!,
    )
  )
    return false;
  return true;
}

/** Validate the complete candidate before returning a fresh state; failed recovery never modifies a healthy world. */
export function decodeWorld(raw: unknown): World | undefined {
  if (!record(raw) || !keys(raw, WORLD_KEYS)) return;

  const header = worldHeader(raw);
  if (!header) return;
  const tables = entityTables(raw);
  if (!tables) return;
  const {
    seed,
    rng,
    step,
    elapsedMs,
    phase,
    winner,
    nextId,
    nextBonusAtMs,
    lastClientPhysicsMs,
  } = header;
  const settings = parseSettings(raw.settings),
    terrain = decodeTerrain(raw.terrain),
    aiShared = decodeNativeAiShared(raw.aiShared, elapsedMs);
  if (!settings || !terrain || !aiShared) return;
  const within = (x: number, y: number) =>
    x >= -32 && y >= -32 && x <= terrain.width + 32 && y <= terrain.height + 32;
  const roster = decodeRoster(tables, header, terrain, within);
  if (!roster) return;
  const { worms, memberIds } = roster;
  const entities = decodeEntities(tables, { elapsedMs, memberIds, within });
  if (!entities || !validOrder(worms, entities, nextId)) return;
  const { projectiles, effects, bonuses, pendingShots } = entities;
  return {
    seed,
    rng,
    step,
    elapsedMs,
    phase,
    winner: winner as string | null,
    nextId,
    nextBonusAtMs,
    settings,
    terrain,
    worms,
    projectiles,
    effects,
    bonuses,
    lastClientPhysicsMs,
    pendingShots,
    aiShared,
  };
}
