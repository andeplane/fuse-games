import type { Arena, Keeper } from "./arena.js";
import { splitBall } from "./combat.js";
import { type MapId } from "./maps.js";
import {
  CHEST_OFFSET,
  incrementCounter,
  BALL_RADII,
  BODY,
  S,
} from "./world.js";
import { knockout } from "./knockout.js";
import { clearPower } from "./power-ups.js";
import {
  firstBombId,
  BLAST_RADIUS,
  BOMB_RADIUS,
  BOMBLET_BLAST,
  CHAIN_TICKS,
  CHARGE_TICKS,
  COOLDOWN_TICKS,
  EVENT_TICKS,
  FUSE_TICKS,
  MAX_BOMBS,
  MAX_EVENTS,
} from "./bomb-rules.js";

import {
  bombSpawn,
  bombLaunch,
  touches,
  type BombFlight,
  flight,
  fly,
  split,
} from "./bomb-flight.js";

/** A live bomb. Position is its centre; velocity is subunits per tick. */
export interface Bomb {
  /**
   * Tick × 32 + owner slot × 4: a throw adds 0, the bomblets of a split 1–3.
   * Unique and ascending in creation order.
   */
  id: number;
  owner: string;
  /** A cluster bomb splits into bomblets on its first contact (11D). */
  kind: "plain" | "cluster" | "bomblet";
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Ticks left; a blast nearby shortens it to CHAIN_TICKS. */
  fuse: number;
}
export interface Blast {
  tick: number;
  id: number;
  owner: string;
  kind: Bomb["kind"];
  x: number;
  y: number;
}
/** Blast radius in world units: a bomblet's is 0.6× a bomb's. */
export const blastRadius = (kind: Bomb["kind"]): number =>
  kind === "bomblet" ? BOMBLET_BLAST : BLAST_RADIUS;
export interface Knockout {
  tick: number;
  /** The thrower, or the rival credited with a hazard push; "" for nobody. */
  by: string;
  target: string;
  /** The victim's chest where the blast or hazard caught them. */
  x: number;
  y: number;
  cause: "bomb" | "hazard";
}
/** Per keeper supply and round tally; `fate` is how they last went down. */
export interface BombKit {
  cooldown: number;
  thrown: number;
  /** Knockouts credited to this keeper: bombs and hazard pushes. */
  knockouts: number;
  selfKnockouts: number;
  bombed: number;
  /** Times knocked out by a hazard (12B). */
  zapped: number;
  fate: "" | "fall" | "bomb" | "self" | "hazard";
  /** The rival whose bomb it was, or who pushed them into a hazard; otherwise "". */
  by: string;
}
export function freshKit(): BombKit {
  return {
    cooldown: 0,
    thrown: 0,
    knockouts: 0,
    selfKnockouts: 0,
    bombed: 0,
    zapped: 0,
    fate: "",
    by: "",
  };
}

/** Target tests shared by impact contact and blast resolution. */
function blastCanReach(
  k: Keeper,
  bomb: Bomb,
  radius: number,
  canPlay: (keeper: Keeper) => boolean,
): boolean {
  return (
    canPlay(k) &&
    !k.world.respawn &&
    !k.spawnGuard &&
    touches(k.world, bomb.x, bomb.y, radius)
  );
}

function detonate(
  arena: Arena,
  bomb: Bomb,
  canPlay: (k: Keeper) => boolean,
  fresh: Set<number>,
  sheltered: Set<string>,
): void {
  arena.blasts.push({
    tick: arena.tick,
    id: bomb.id,
    owner: bomb.owner,
    kind: bomb.kind,
    x: bomb.x,
    y: bomb.y,
  });
  const r = blastRadius(bomb.kind) * S;
  // Stable slot order; a keeper already down this tick is not knocked out twice.
  for (const k of arena.keepers) {
    if (!blastCanReach(k, bomb, r, canPlay)) continue;
    // A Shield absorbs the blast, the thrower's own included, and pops. It
    // shelters its keeper from the rest of that tick's blasts (a cluster's
    // bomblets go off together); a later blast knocks them out.
    if (k.power.kind === "shield") {
      clearPower(k);
      sheltered.add(k.id);
      arena.shieldPops.push({
        tick: arena.tick,
        target: k.id,
        x: k.world.x,
        y: k.world.feet - BODY / 2,
      });
      continue;
    }
    if (!sheltered.has(k.id)) knockout(arena, k, bomb.owner, "bomb");
  }
  blastOrbs(arena, bomb, r, fresh);
  const chain = r + BOMB_RADIUS * S;
  for (const other of arena.bombs) {
    const dx = other.x - bomb.x,
      dy = other.y - bomb.y;
    if (other.fuse > 0 && dx * dx + dy * dy <= chain * chain)
      other.fuse = Math.min(other.fuse, CHAIN_TICKS);
  }
}
/** Affect only the orbs that were present before this tick's blasts. */
function blastOrbs(
  arena: Arena,
  bomb: Bomb,
  r: number,
  fresh: Set<number>,
): void {
  const holder = arena.keepers[0]?.world,
    c = arena.combat;
  if (!holder) return;
  for (const ball of [...c.balls]) {
    // Children from an earlier blast this tick wait for the next one.
    if (fresh.has(ball.id)) continue;
    const reach = r + BALL_RADII[ball.tier]! * S,
      dx = ball.x - bomb.x,
      dy = ball.y - bomb.y;
    if (dx * dx + dy * dy > reach * reach) continue;
    c.hits = incrementCounter(c.hits);
    c.impact = { tick: arena.tick, x: ball.x, y: ball.y };
    holder.combat = c;
    splitBall(holder, ball);
    for (const child of c.balls)
      if (child.id >> 1 === ball.id) fresh.add(child.id);
  }
}

/** Fly all existing bombs before the id-ordered blast pass. */
function advanceBombs(arena: Arena, course: BombFlight): boolean {
  const flown: Bomb[] = [],
    born: Bomb[] = [];
  arena.bombs.forEach((bomb, i) => {
    if (fly(bomb, course) && bomb.kind === "cluster") {
      // Bomblets start their own fuse this tick; the parent is gone.
      const others = flown.length + born.length + arena.bombs.length - 1 - i;
      born.push(...split(bomb, arena.tick, MAX_BOMBS - others));
      return;
    }
    bomb.fuse--;
    flown.push(bomb);
  });
  // Out of the bottom of the arena: it fizzles. Blasts resolve in id order.
  arena.bombs = [...flown, ...born]
    .filter((b) => b.y <= course.floor)
    .sort(byId);
  return born.length > 0;
}

function markImpactBombs(arena: Arena, canPlay: (k: Keeper) => boolean): void {
  for (const bomb of arena.bombs) {
    const hit = arena.keepers.some(
      (k) =>
        k.id !== bomb.owner && blastCanReach(k, bomb, BOMB_RADIUS * S, canPlay),
    );
    if (hit) bomb.fuse = 0;
  }
}

function resolveBombs(arena: Arena, canPlay: (k: Keeper) => boolean): void {
  const due = arena.bombs.filter((bomb) => bomb.fuse <= 0);
  if (!due.length) return;
  const fresh = new Set<number>();
  const sheltered = new Set<string>();
  for (const bomb of due) detonate(arena, bomb, canPlay, fresh, sheltered);
  arena.bombs = arena.bombs.filter((bomb) => bomb.fuse > 0);
}

function chargeAndThrow(
  arena: Arena,
  map: MapId,
  canPlay: (k: Keeper) => boolean,
): void {
  for (const keeper of arena.keepers) {
    if (!canPlay(keeper)) continue;
    const kit = keeper.bomb,
      w = keeper.world;
    kit.cooldown = Math.max(0, kit.cooldown - 1);
    if (w.respawn || w.input.cancelBomb) {
      w.charge = 0;
      continue;
    }
    if (w.input.bomb) {
      // Holding through the end of a cooldown starts the charge then.
      if (!kit.cooldown) w.charge = Math.min(CHARGE_TICKS, w.charge + 1);
      continue;
    }
    if (!w.charge) continue;
    const charge = w.charge;
    w.charge = 0;
    if (
      arena.bombs.length >= MAX_BOMBS ||
      arena.bombs.some((b) => b.owner === keeper.id)
    )
      continue;
    // Cluster bomb: this throw is one of the next three.
    const power = keeper.power,
      cluster = power.kind === "cluster";
    if (cluster && --power.charges <= 0) clearPower(keeper);
    // Aimed from the chest; it enters flight outside any stone the chest is in.
    const sx = w.x,
      sy = w.feet - CHEST_OFFSET,
      start = bombSpawn(sx, sy, map),
      v = bombLaunch(
        charge,
        sx,
        sy,
        w.vx,
        w.vy,
        w.input.aimX,
        w.input.aimY,
        w.facing,
      );
    arena.bombs.push({
      id: firstBombId(arena.tick, keeper.slot),
      owner: keeper.id,
      kind: cluster ? "cluster" : "plain",
      x: start.x,
      y: start.y,
      vx: v.vx,
      vy: v.vy,
      fuse: FUSE_TICKS,
    });
    kit.cooldown = COOLDOWN_TICKS;
    kit.thrown = incrementCounter(kit.thrown);
  }
}

/**
 * Runs after keepers move, hooks hit and orbs step. Live bombs fly and burn
 * first, blasts resolve in bomb id order, then keepers in slot order charge
 * and throw, so a keeper knocked out this tick throws nothing and a new bomb
 * first moves next tick.
 */
export function stepBombs(arena: Arena, canPlay: (k: Keeper) => boolean): void {
  const tuning = arena.tuning;
  if (tuning.bomb === "off") return;
  let split = false;
  if (arena.bombs.length) {
    split = advanceBombs(arena, flight(tuning, tuning.gravity));
    // Only a rival the blast could reach sets an impact bomb off.
    if (tuning.bomb === "impact") markImpactBombs(arena, canPlay);
    resolveBombs(arena, canPlay);
  }
  chargeAndThrow(arena, tuning.map, canPlay);
  // Throws this tick can land between bomblets born this tick.
  if (split) arena.bombs.sort(byId);
  arena.blasts = arena.blasts.slice(-MAX_EVENTS);
  arena.knockouts = arena.knockouts.slice(-MAX_EVENTS);
  arena.shieldPops = arena.shieldPops.slice(-MAX_EVENTS);
}
const byId = (a: Bomb, b: Bomb) => a.id - b.id;
/** Drop presentation events once they are EVENT_TICKS old. */
export function pruneBombEvents(arena: Arena): void {
  const fresh = (e: { tick: number }) => arena.tick - e.tick < EVENT_TICKS;
  if (!arena.blasts.every(fresh)) arena.blasts = arena.blasts.filter(fresh);
  if (!arena.knockouts.every(fresh))
    arena.knockouts = arena.knockouts.filter(fresh);
  if (!arena.shieldPops.every(fresh))
    arena.shieldPops = arena.shieldPops.filter(fresh);
}

export {
  bombLaunch,
  bombSpawn,
  bombFloor,
  bombPath,
  predictedBlast,
  touches,
  bombArc,
} from "./bomb-flight.js";
