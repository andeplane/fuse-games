import { MAX_COUNTER, createWorld, type Tuning } from "./world.js";
import { bonusLive, hazardsLive } from "./zones.js";
import { BONUS, PUSH_TICKS } from "./zone-rules.js";
import { POWER_PADS, type PowerState } from "./power-ups.js";
import {
  CLUSTER_CHARGES,
  PAD_TICKS,
  bonusRefill,
  isPowerKind,
  powerPool,
  powerTicks,
  type PowerKind,
} from "./power-rules.js";
import { decodeWorld } from "./codec.js";
import { parseTuning } from "./snapshot-fields.js";
import { decodeContest } from "./contest.js";
import { type BombKit } from "./bomb.js";
import { COOLDOWN_TICKS, FALL_SHIELD, KO_SHIELD } from "./bomb-rules.js";
import { decodeMind } from "./bot-mind.js";

import {
  inPlay,
  createArena,
  ownedBomb,
  type Arena,
  type Keeper,
} from "./arena-state.js";

import { validId, plain, integer } from "./snapshot-values.js";
import { readEvents } from "./arena-events.js";

export function encodeArena(arena: Arena): unknown {
  return {
    seed: arena.seed,
    pads: arena.pads.map((p) => ({ ...p })),
    pickupEvents: arena.pickupEvents.map((e) => ({ ...e })),
    shieldPops: arena.shieldPops.map((e) => ({ ...e })),
    contest: structuredClone(arena.contest),
    tick: arena.tick,
    tuning: { ...arena.tuning },
    combat: structuredClone(arena.combat),
    hit: arena.hit && { ...arena.hit },
    bombs: arena.bombs.map((b) => ({ ...b })),
    blasts: arena.blasts.map((e) => ({ ...e })),
    knockouts: arena.knockouts.map((e) => ({ ...e })),
    keepers: arena.keepers.map((k) => {
      const {
        tick: _tick,
        tuning: _tuning,
        combat: _combat,
        ...body
      } = k.world;
      return {
        id: k.id,
        slot: k.slot,
        generation: k.generation,
        connected: k.connected,
        spawnGuard: k.spawnGuard,
        power: { ...k.power },
        hits: k.hits,
        bomb: { ...k.bomb },
        pushedBy: k.pushedBy,
        pushed: k.pushed,
        mind: k.mind && { ...k.mind },
        body: structuredClone(body),
      };
    }),
  };
}

function validFate(
  raw: Record<string, unknown>,
): raw is Record<string, unknown> & Pick<BombKit, "fate" | "by"> {
  return !(
    (raw.fate !== "" &&
      raw.fate !== "fall" &&
      raw.fate !== "bomb" &&
      raw.fate !== "self" &&
      raw.fate !== "hazard") ||
    // A bomb has a thrower; a hazard may credit a pusher; nothing else names anyone.
    (raw.fate === "bomb"
      ? !validId(raw.by)
      : raw.fate === "hazard"
        ? raw.by !== "" && !validId(raw.by)
        : raw.by !== "")
  );
}
function enabledStats(
  raw: Record<string, unknown>,
  bombs: boolean,
  hazards: boolean,
): boolean {
  return !(
    (!bombs &&
      (raw.thrown ||
        raw.selfKnockouts ||
        raw.bombed ||
        raw.fate === "bomb" ||
        raw.fate === "self")) ||
    (!hazards && (raw.zapped || raw.fate === "hazard")) ||
    (!bombs && !hazards && raw.knockouts)
  );
}

const count = (v: unknown): v is number => integer(v, 0, MAX_COUNTER);
function decodeKit(raw: unknown, tuning: Tuning): BombKit | undefined {
  const bombs = tuning.bomb !== "off",
    hazards = hazardsLive(tuning);
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 8 ||
    !integer(raw.cooldown, 0, bombs ? COOLDOWN_TICKS : 0) ||
    !count(raw.thrown) ||
    !count(raw.knockouts) ||
    !count(raw.selfKnockouts) ||
    !count(raw.bombed) ||
    !count(raw.zapped) ||
    !validFate(raw) ||
    !enabledStats(raw, bombs, hazards)
  )
    return;
  return {
    cooldown: raw.cooldown,
    thrown: raw.thrown,
    knockouts: raw.knockouts,
    selfKnockouts: raw.selfKnockouts,
    bombed: raw.bombed,
    zapped: raw.zapped,
    fate: raw.fate,
    by: raw.by,
  };
}
/** Only a kind in the room's pool, with its own duration and charges. */
function decodePower(
  raw: unknown,
  pool: readonly PowerKind[],
): PowerState | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 4 ||
    !count(raw.taken) ||
    (!pool.length && raw.taken)
  )
    return;
  if (raw.kind === "") {
    if (raw.ticks !== 0 || raw.charges !== 0) return;
  } else if (
    !isPowerKind(raw.kind) ||
    !pool.includes(raw.kind) ||
    !integer(raw.ticks, 1, powerTicks(raw.kind)) ||
    (raw.kind === "cluster"
      ? !integer(raw.charges, 1, CLUSTER_CHARGES)
      : raw.charges !== 0)
  )
    return;
  return {
    kind: raw.kind,
    ticks: raw.ticks as number,
    charges: raw.charges as number,
    taken: raw.taken,
  };
}

type Snapshot = Record<string, unknown>;
type Pool = readonly PowerKind[];

function setPads(raw: Snapshot, arena: Arena, pool: Pool): boolean {
  const layout = POWER_PADS[arena.tuning.map];
  if (
    !Array.isArray(raw.pads) ||
    raw.pads.length !== layout.length ||
    !Array.isArray(raw.pickupEvents) ||
    raw.pickupEvents.length > layout.length
  )
    return false;
  arena.pads = [];
  for (const p of raw.pads) {
    if (
      !plain(p) ||
      Object.keys(p).length !== 2 ||
      !integer(p.cooldown, 0, pool.length ? PAD_TICKS : 0) ||
      !integer(p.cycle, 0, MAX_COUNTER)
    )
      return false;
    arena.pads.push({ cooldown: p.cooldown, cycle: p.cycle });
  }

  for (const e of raw.pickupEvents) {
    if (!validPickup(e, arena, pool, layout.length)) return false;
    arena.pickupEvents.push({
      tick: e.tick,
      by: e.by,
      pad: e.pad,
      kind: e.kind,
    });
  }

  return true;
}

function validPickup(
  e: unknown,
  arena: Arena,
  pool: Pool,
  length: number,
): e is Arena["pickupEvents"][number] {
  return !(
    !plain(e) ||
    Object.keys(e).length !== 4 ||
    !integer(e.tick, 1, arena.tick) ||
    !validId(e.by) ||
    !integer(e.pad, 0, length - 1) ||
    !isPowerKind(e.kind) ||
    !pool.includes(e.kind) ||
    arena.pickupEvents.some(
      (old) => old.pad >= (e.pad as number) || old.tick !== e.tick,
    )
  );
}

type Seat = Snapshot &
  Pick<
    Keeper,
    "id" | "slot" | "generation" | "connected" | "pushed" | "pushedBy"
  >;

function validSeat(k: unknown): k is Seat {
  return !(
    !plain(k) ||
    Object.keys(k).length !== 12 ||
    !validId(k.id) ||
    !integer(k.pushed, 0, PUSH_TICKS) ||
    // A push names another keeper for exactly as long as it lasts. The
    // pusher may have left since (the push still credits them), so the name
    // need not be a keeper or, in free play, an entry.
    (k.pushed
      ? !validId(k.pushedBy) || k.pushedBy === k.id
      : k.pushedBy !== "") ||
    !integer(k.slot, 0, 4) ||
    !integer(k.generation, 0, MAX_COUNTER) ||
    typeof k.connected !== "boolean"
  );
}

function validBody(
  k: Seat,
  arena: Arena,
): k is Seat & Pick<Keeper, "spawnGuard" | "hits"> & { body: Snapshot } {
  const tuning = arena.tuning;
  return !(
    // Only a bomb or hazard knockout's return protects for longer than a fall's.
    !integer(
      k.spawnGuard,
      0,
      tuning.bomb === "off" && !hazardsLive(tuning) ? FALL_SHIELD : KO_SHIELD,
    ) ||
    !integer(k.hits, 0, MAX_COUNTER) ||
    !plain(k.body) ||
    Object.hasOwn(k.body, "tick") ||
    Object.hasOwn(k.body, "tuning") ||
    Object.hasOwn(k.body, "combat") ||
    arena.keepers.some(
      (old) => old.id === k.id || old.slot >= (k.slot as number),
    )
  );
}
function compatible(
  k: Seat,
  world: Keeper["world"],
  power: PowerState,
  kit: BombKit,
) {
  const tuning = world.tuning;
  return !(
    // A power ends with the keeper's connection or life.
    (power.kind && (!k.connected || world.respawn)) ||
    // Extra air actions and dashes only come from the power that grants them.
    world.bonusJumps > bonusRefill(power.kind, tuning.jumpMode) ||
    (world.dash && power.kind !== "dash") ||
    // Charging needs an armed keeper; tallies and fate follow the deaths.
    (world.charge && kit.cooldown) ||
    kit.bombed + kit.selfKnockouts + kit.zapped > world.deaths ||
    !world.deaths !== (kit.fate === "") ||
    // A push dies with the keeper.
    (world.respawn && k.pushed)
  );
}

function readKeeper(k: unknown, arena: Arena, pool: Pool, raw: Snapshot) {
  if (!validSeat(k) || !validBody(k, arena)) return;
  const tuning = arena.tuning;
  const kit = decodeKit(k.bomb, tuning),
    power = decodePower(k.power, pool);
  const mind = k.mind === null ? null : decodeMind(k.mind, tuning);
  if (mind === undefined) return;
  const world = decodeWorld({
    ...k.body,
    tick: arena.tick,
    tuning,
    combat: raw.combat,
  });

  if (
    !kit ||
    !power ||
    !world ||
    world.slot !== k.slot ||
    !compatible(k, world, power, kit)
  )
    return;
  world.combat = arena.combat;
  arena.keepers.push({
    id: k.id,
    slot: k.slot,
    generation: k.generation,
    connected: k.connected,
    mind,
    spawnGuard: k.spawnGuard,
    power,
    hits: k.hits,
    bomb: kit,
    pushedBy: k.pushedBy,
    pushed: k.pushed,
    world,
  });

  return true;
}

function validateRound(arena: Arena) {
  const tuning = arena.tuning;
  if (!arena.bombs.every((b) => ownedBomb(arena, b))) return;
  if (arena.contest.elapsed > arena.tick) return;
  // Bombs fly and charges grow only in play. A round's start clears bomb
  // state and its end clears bombs and cancels charges, so outside an active
  // round there are no bombs or charges, and before one no bomb events either
  // (the last blasts of a round stay briefly for presentation).
  const competitive = tuning.rules !== "free",
    phase = arena.contest.phase;
  if (
    (competitive && phase !== "active" && arena.bombs.length) ||
    (competitive &&
      (phase === "waiting" || phase === "countdown") &&
      (arena.blasts.length || arena.knockouts.length)) ||
    arena.keepers.some((k) => k.world.charge && !inPlay(arena, k))
  )
    return;
  return validEntrants(arena);
}
function validEntrants(arena: Arena) {
  const tuning = arena.tuning;
  if (
    arena.contest.phase === "active" &&
    tuning.rules !== "free" &&
    arena.contest.entries.some(
      (e) =>
        !e.out &&
        !arena.keepers.some(
          (k) => k.id === e.id && k.slot === e.slot && k.connected,
        ),
    )
  )
    return;
  return arena;
}

export function decodeArena(raw: unknown): Arena | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 13 ||
    !integer(raw.tick, 0, MAX_COUNTER * 3) ||
    !integer(raw.seed, 0, MAX_COUNTER) ||
    !Array.isArray(raw.keepers) ||
    raw.keepers.length > 5
  )
    return;
  const tuning = parseTuning(raw.tuning);
  if (!tuning) return;
  const probe = decodeWorld({
    ...createWorld(tuning),
    tick: raw.tick,
    combat: raw.combat,
  });
  if (!probe) return;
  const arena = createArena(tuning, raw.tick, raw.seed);

  const contest = decodeContest(
    raw.contest,
    tuning.rules,
    bonusLive(tuning) ? BONUS : 1,
  );
  if (!contest) return;
  arena.contest = contest;
  arena.combat = probe.combat;

  const pool = powerPool(tuning);
  if (!setPads(raw, arena, pool) || !readEvents(raw, arena, pool)) return;
  for (const k of raw.keepers) if (!readKeeper(k, arena, pool, raw)) return;
  return validateRound(arena);
}
