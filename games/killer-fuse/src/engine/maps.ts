import { S } from "./tuning.js";
import {
  WIDTH,
  MAPS,
  type GateDef,
  type PileDef,
  type Point,
  type Rect,
  type MapId,
  type MapDef,
} from "./map-layouts.js";
export * from "./map-layouts.js";

/** A map in subpixels, as the step reads it. */
export interface Arena {
  id: MapId;
  solids: readonly Rect[];
  holes: readonly [readonly Point[], readonly Point[]];
  gates: readonly GateDef[];
  piles: readonly PileDef[];
  snail: { y: number; start: number; goals: readonly [number, number] };
  spawns: readonly Point[];
  /** Per team, where each spare egg stands: a Queen respawns on the next one. */
  eggSpots: readonly [readonly Point[], readonly Point[]];
}

const scalePoint = <T extends Point>(p: T): T => ({
  ...p,
  x: p.x * S,
  y: p.y * S,
});

function compile(map: MapDef): Arena {
  return {
    id: map.id,
    solids: map.platforms.map((r) => ({
      x: r.x * S,
      y: r.y * S,
      w: r.w * S,
      h: r.h * S,
    })),
    holes: [map.holes[0].map(scalePoint), map.holes[1].map(scalePoint)],
    gates: map.gates.map(scalePoint),
    piles: map.piles.map(scalePoint),
    snail: {
      y: map.snail.y * S,
      start: map.snail.start * S,
      goals: [map.snail.goals[0] * S, map.snail.goals[1] * S],
    },
    spawns: map.spawns.map(scalePoint),
    eggSpots: [
      map.eggSpots[0].map(scalePoint),
      map.eggSpots[1].map(scalePoint),
    ],
  };
}

const ARENAS: Readonly<Record<MapId, Arena>> = {
  1: compile(MAPS[1]),
  2: compile(MAPS[2]),
  3: compile(MAPS[3]),
};

export const arenaOf = (id: MapId): Arena => ARENAS[id];
export const isMapId = (value: unknown): value is MapId =>
  value === 1 || value === 2 || value === 3;

/** Signed shortest horizontal way from `from` to `to` across the wrap, in the unit both are given in. */
export function wrapDelta(to: number, from: number, width = WIDTH): number {
  let d = (to - from) % width;
  if (d > width / 2) d -= width;
  else if (d < -width / 2) d += width;
  return d;
}

/** `x` folded into [0, width). */
export function wrapX(x: number, width = WIDTH): number {
  const m = x % width;
  return m < 0 ? m + width : m;
}

/** The platform whose top a unit with its feet at (x, y) stands on, or -1 when it is in the air. */
export function standingOn(arena: Arena, x: number, y: number): number {
  return arena.solids.findIndex(
    (solid) => solid.y === y && x >= solid.x && x <= solid.x + solid.w,
  );
}
