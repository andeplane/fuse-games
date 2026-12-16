// Pure trajectory prediction for the aiming guide and for bots. It replays exactly the physics a
// rocket fired right now would get (same integrator, same sub-steps, gates at their future
// positions, rock along every sub-step's path), minus the per-rocket random spread. It never mutates the state.

import {
  CRATE_BOB,
  crateYAt,
  gatePositionAt,
  ghostPositionAt,
  insideGate,
  launcherPivot,
  launchState,
} from "./geometry.js";
import { advanceRocket } from "./rocket-contact.js";
import { segmentHit, solidAt } from "./grid.js";
import { SUBSTEPS, type Card } from "./tuning.js";
import type { RoundView, Vec2 } from "./types.js";

export type ImpactKind =
  "terrain" | "castle" | "shield" | "offscreen" | "gate" | "timeout";

export interface TrajectoryImpact {
  kind: ImpactKind;
  x: number;
  y: number;
  /** Ticks after launch. */
  tick: number;
  /** Castle hit (for "castle" and "shield"), otherwise null. */
  castleId: number | null;
}

export interface Trajectory {
  /** Launch point followed by one point per tick until impact (inclusive). */
  points: Vec2[];
  impact: TrajectoryImpact;
  /** Gates the rocket would pass through (in order), with their multiplier. */
  gates: {
    gateId: number;
    multiplier: number;
    tick: number;
    x: number;
    y: number;
  }[];
  /** Crates the rocket would collect. */
  crates: { crateId: number; card: Card; tick: number }[];
}

export interface PredictOptions {
  /** Stop after this many ticks (default 360 = 6 s). */
  maxTicks?: number;
  /** Stop at the first gate crossing (cheap for bots that only want the gate). Default false. */
  stopAtGate?: boolean;
}

type Pickups = Pick<Trajectory, "gates" | "crates"> & {
  passed: Set<number>;
  taken: Set<number>;
};

/** Record crossings in encounter order. A gate-only prediction stops before collecting crates. */
function recordGates(
  state: RoundView,
  r: Vec2,
  { gates, passed }: Pickups,
  k: number,
  options: PredictOptions,
): boolean {
  const tick = state.tick + k;
  for (const g of state.gates) {
    if (passed.has(g.id) || tick >= g.expireTick) continue;
    // Only work out where the gate is when the rocket is inside the box it sweeps (most of the time it is not).
    const reachX = (g.maxX - g.minX + g.width) / 2 + 1;
    if (Math.abs(r.x - (g.minX + g.maxX) / 2) > reachX) continue;
    if (Math.abs(r.y - g.baseY) > g.height / 2 + g.bobAmp + 1) continue;
    const p = gatePositionAt(g, tick);
    if (!insideGate(p.x, p.y, g, r.x, r.y)) continue;
    passed.add(g.id);
    gates.push({
      gateId: g.id,
      multiplier: g.multiplier,
      tick: k,
      x: r.x,
      y: r.y,
    });
    if (options.stopAtGate === true) return true;
  }

  return false;
}
function recordCrates(
  state: RoundView,
  r: Vec2,
  { crates, taken }: Pickups,
  k: number,
) {
  const tick = state.tick + k;
  const crateR = state.tuning.crateRadius + state.tuning.rocketRadius;
  for (const crate of state.crates) {
    if (taken.has(crate.id)) continue;
    const dx = r.x - crate.x;
    if (Math.abs(dx) >= crateR) continue;
    if (Math.abs(r.y - crate.baseY) >= crateR + CRATE_BOB + 1) continue;
    const dy =
      r.y - crateYAt(crate.baseY, crate.bobPhase, crate.spawnTick, tick);
    if (dx * dx + dy * dy < crateR * crateR) {
      taken.add(crate.id);
      crates.push({ crateId: crate.id, card: crate.card, tick: k });
    }
  }
}

/**
 * Predicts the path of a rocket fired by `castleId` at `angle` (default: its current launcher
 * angle) if its button were pressed on the next `step`.
 */
export function predictTrajectory(
  state: RoundView,
  castleId: number,
  angle?: number,
  options: PredictOptions = {},
): Trajectory {
  const castle = state.castles[castleId];
  if (!castle) throw new RangeError(`no castle ${castleId}`);
  const t = state.tuning;
  const maxTicks = options.maxTicks ?? 360;
  const r = launchState(castle, t, angle ?? castle.angle);
  const points: Vec2[] = [{ x: r.x, y: r.y }];
  const pickups: Pickups = {
    gates: [],
    crates: [],
    passed: new Set(),
    taken: new Set(),
  };
  const { gates, crates } = pickups;
  const terrain = state.terrain;
  const done = (
    kind: ImpactKind,
    k: number,
    castleHit: number | null = null,
  ): Trajectory => {
    points.push({ x: r.x, y: r.y });
    return {
      points,
      impact: { kind, x: r.x, y: r.y, tick: k + 1, castleId: castleHit },
      gates,
      crates,
    };
  };
  // Rock on the barrel blows the rocket up where the barrel enters it, as `step` does: the path is that point alone.
  const pivot = launcherPivot(castle, t);
  const wall = segmentHit(terrain, pivot.x, pivot.y, r.x, r.y);
  if (wall) {
    [r.x, r.y] = [wall.x, wall.y];
    points.pop();
    return done("terrain", -1);
  }

  for (let k = 0; k < maxTicks; k++) {
    for (let s = 0; s < SUBSTEPS; s++) {
      const contact = advanceRocket(state, r, castleId);
      if (contact) return done(contact.kind, k, contact.castle?.id ?? null);
      if (recordGates(state, r, pickups, k, options)) return done("gate", k);
      recordCrates(state, r, pickups, k);
    }
    points.push({ x: r.x, y: r.y });
  }
  return {
    points,
    impact: { kind: "timeout", x: r.x, y: r.y, tick: maxTicks, castleId: null },
    gates,
    crates,
  };
}

/**
 * Predicts where player `owner`'s ghost bomb would land if fire were pressed `ticks` steps from now (0 = on the next
 * `step`), with the current terrain and castles where they are. The blimp is assumed to coast without input until
 * then (`ghostPositionAt`), and the bomb leaves with its velocity plus `ghostBombSpeed` down. Bombs ignore gates and
 * crates, so `gates` and `crates` are always empty. Returns null when the player has no ghost, and when the blimp
 * would be inside rock at that tick (a press there drops nothing: see `isGhostLoaded`). The drop does not wait for
 * the reload; only the path is predicted.
 */
export function predictGhostBomb(
  state: RoundView,
  owner: number,
  ticks = 0,
  maxTicks = 300,
): Trajectory | null {
  const g = state.ghosts.find((h) => h.owner === owner);
  if (!g) return null;
  const t = state.tuning;
  const p = ghostPositionAt(g, ticks);
  if (solidAt(state.terrain, p.x, p.y)) return null;
  const r = { x: p.x, y: p.y, vx: p.vx, vy: p.vy + t.ghostBombSpeed };
  const points: Vec2[] = [{ x: r.x, y: r.y }];
  const done = (kind: ImpactKind, k: number, castleId: number | null) => {
    points.push({ x: r.x, y: r.y });
    const impact = { kind, x: r.x, y: r.y, tick: k, castleId };
    return { points, impact, gates: [], crates: [] };
  };
  for (let k = 1; k <= maxTicks; k++) {
    for (let s = 0; s < SUBSTEPS; s++) {
      const contact = advanceRocket(state, r, owner);
      if (contact) return done(contact.kind, k, contact.castle?.id ?? null);
    }
    points.push({ x: r.x, y: r.y });
  }
  return done("timeout", maxTicks, null);
}
