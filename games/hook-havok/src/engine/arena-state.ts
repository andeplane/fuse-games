import {
  createWorld,
  createCombat,
  cancel,
  type World,
  type Tuning,
  type Combat,
} from "./world.js";
import {
  clearPower,
  freshPads,
  freshPower,
  type Pad,
  type PickupEvent,
  type PowerState,
  type ShieldPop,
} from "./power-ups.js";
import { createContest, type Contest } from "./contest.js";
import {
  freshKit,
  type Blast,
  type Bomb,
  type BombKit,
  type Knockout,
} from "./bomb.js";
import {
  slotOfBomb,
  BOMBLET_FUSE,
  COOLDOWN_TICKS,
  FALL_SHIELD,
  FUSE_TICKS,
} from "./bomb-rules.js";
import { freshMind, type Mind } from "./bot-mind.js";

export interface Keeper {
  id: string;
  slot: number;
  generation: number;
  connected: boolean;
  /** An AI keeper's memory (11C); null for a person. */
  mind: Mind | null;
  /** Spawn protection ticks: hooks, dashes and blasts pass through. */
  spawnGuard: number;
  power: PowerState;
  hits: number;
  bomb: BombKit;
  /** The rival whose hook tip last hit this keeper, while `pushed` > 0. */
  pushedBy: string;
  /** Ticks left to credit `pushedBy` with a hazard knockout (12B). */
  pushed: number;
  world: World;
}
export interface HitEvent {
  tick: number;
  by: string;
  target: string;
  x: number;
  y: number;
}
export interface Arena {
  /** Mixed into every pad draw; fixed for the arena's life. */
  seed: number;
  pads: Pad[];
  pickupEvents: PickupEvent[];
  shieldPops: ShieldPop[];
  contest: Contest;
  tick: number;
  tuning: Tuning;
  combat: Combat;
  keepers: Keeper[];
  hit: HitEvent | null;
  bombs: Bomb[];
  blasts: Blast[];
  knockouts: Knockout[];
}
export interface Member {
  id: string;
  slot: number;
  generation: number;
  connected: boolean;
  /** An AI seat: the fold drives it (11C). */
  bot?: boolean;
}
/** Whether a keeper is playing right now: connected, and an entrant still in during a competitive round. */
export function inPlay(arena: Arena, k: Keeper): boolean {
  const c = arena.contest;
  return (
    k.connected &&
    (arena.tuning.rules === "free" ||
      (c.phase === "active" && c.entries.some((e) => e.id === k.id && !e.out)))
  );
}
export function createArena(tuning: Tuning, tick = 0, seed = 0): Arena {
  return {
    seed: seed >>> 0,
    pads: freshPads(tuning.map),
    pickupEvents: [],
    shieldPops: [],
    contest: createContest(tuning.rules),
    tick,
    tuning: { ...tuning },
    combat: createCombat(tuning.experiment, tuning.map),
    keepers: [],
    hit: null,
    bombs: [],
    blasts: [],
    knockouts: [],
  };
}
/**
 * A bomb outlives neither its owner's seat nor its owner's cooldown. The
 * throw sets the cooldown to the fuse plus 60 ticks and both then count down
 * together (a keeper out of play keeps their cooldown, a chain only shortens
 * the fuse), so a live bomb's owner always has at least that much left. A
 * cluster splits on contact with at least one fuse tick left, so the owner has
 * at least 60 left when its bomblets start their 36-tick fuse: a bomblet's
 * owner keeps at least 24 more than its fuse. The id carries the owner's slot
 * (tick × 32 + slot × 4 + 0–3), which keeps a split's bomblet ids unique.
 */
export const ownedBomb = (arena: Arena, b: Bomb) =>
  arena.keepers.some(
    (k) =>
      k.id === b.owner &&
      slotOfBomb(b.id) === k.slot &&
      k.bomb.cooldown >=
        b.fuse +
          COOLDOWN_TICKS -
          FUSE_TICKS -
          (b.kind === "bomblet" ? BOMBLET_FUSE : 0),
  );
export function syncKeepers(arena: Arena, members: readonly Member[]): void {
  arena.keepers = [...members]
    .sort((a, b) => a.slot - b.slot)
    .map(({ bot = false, ...member }) => {
      const old = arena.keepers.find(
        (k) => k.id === member.id && k.slot === member.slot,
      );
      if (old) {
        if (
          arena.tuning.rules !== "free" &&
          arena.contest.phase === "active" &&
          old.generation !== member.generation
        ) {
          const entry = arena.contest.entries.find((e) => e.id === member.id);
          if (entry) entry.out = true;
        }
        if (!member.connected || old.generation !== member.generation) {
          cancel(old.world);
          clearPower(old);
        }
        return {
          ...old,
          ...member,
          mind: bot ? (old.mind ?? freshMind()) : null,
        };
      }
      const world = createWorld(arena.tuning, member.slot);
      world.tick = arena.tick;
      world.combat = arena.combat;
      return {
        ...member,
        mind: bot ? freshMind() : null,
        world,
        spawnGuard: FALL_SHIELD,
        power: freshPower(),
        hits: 0,
        bomb: freshKit(),
        pushedBy: "",
        pushed: 0,
      };
    });
  if (!arena.bombs.every((b) => ownedBomb(arena, b)))
    arena.bombs = arena.bombs.filter((b) => ownedBomb(arena, b));
}
