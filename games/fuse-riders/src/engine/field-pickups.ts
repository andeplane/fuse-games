import type { Collection } from "./pickups.js";
import { sortedPlayers } from "./state.js";
import { cos, hypot2, sin } from "./deterministic-math.js";
import {
  GRAVITY_CORE_SPAWN_CLEARANCE,
  GRAVITY_FIELD_TICKS,
  GRAVITY_MAX_HOLES_PER_PICKUP,
  GRAVITY_MAX_RADIUS,
  GRAVITY_MIN_RADIUS,
  MAX_GRAVITY_FIELDS,
  RIDER_RADIUS,
} from "./tuning.js";
import { MAX_PORTAL_PAIRS, createPortalPair } from "./portal.js";
import { isClearOfPortalWalls, isSafePortalPosition } from "./sim/portals.js";
import { nextRandom } from "./rng.js";
import { portalBounds } from "./sim/field.js";

export function openPortals({ state, pickup, movements }: Collection) {
  // Safety disks conservatively cover the entire portal wall plus rider clearance.
  const pair = createPortalPair({
    id: `${state.round}:${pickup.id}:${state.tick}`,
    tick: state.tick,
    bounds: portalBounds(state),
    riderRadius: RIDER_RADIUS,
    random: () => nextRandom(state),
    isSafe: (point, radius) =>
      isSafePortalPosition(state, point, radius, movements) &&
      isClearOfPortalWalls(state, point, radius),
  });
  if (!pair) return false;
  // Pairs accumulate and expire on their own schedules; only the cap retires one early.
  state.portalPairs = [
    ...state.portalPairs.slice(
      Math.max(0, state.portalPairs.length + 1 - MAX_PORTAL_PAIRS),
    ),
    pair,
  ];
}

type Bounds = ReturnType<typeof portalBounds>;

/** Place a core along the requested axis, reversing direction if it would cross a wall. */
function clearCoordinate(
  origin: number,
  direction: number,
  min: number,
  max: number,
) {
  const shift = direction * GRAVITY_CORE_SPAWN_CLEARANCE;
  const position = origin + shift;
  return position < min || position > max ? origin - shift : position;
}

function placeHole({ state, movements }: Collection, bounds: Bounds) {
  const radius =
    GRAVITY_MIN_RADIUS +
    nextRandom(state) * (GRAVITY_MAX_RADIUS - GRAVITY_MIN_RADIUS);
  let x = bounds.minX + nextRandom(state) * (bounds.maxX - bounds.minX);
  let y = bounds.minY + nextRandom(state) * (bounds.maxY - bounds.minY);
  // The core kills, so it never opens under a rider: slide the hole straight away from anyone too close, in seat order.
  for (const { id, alive, angle } of sortedPlayers(state)) {
    // Riders have moved this tick but not yet landed in the state: measure from where they are about to be.
    const player = movements.get(id);
    if (!alive || !player) continue;
    const awayX = x - player.x,
      awayY = y - player.y,
      distance = hypot2(awayX, awayY);
    if (distance >= GRAVITY_CORE_SPAWN_CLEARANCE) continue;
    const ux = distance === 0 ? cos(angle + Math.PI) : awayX / distance,
      uy = distance === 0 ? sin(angle + Math.PI) : awayY / distance;
    x = clearCoordinate(player.x, ux, bounds.minX, bounds.maxX);
    y = clearCoordinate(player.y, uy, bounds.minY, bounds.maxY);
  }
  x = Math.max(bounds.minX, Math.min(bounds.maxX, x));
  y = Math.max(bounds.minY, Math.min(bounds.maxY, y));
  return {
    x,
    y,
    radius,
    expiresAtTick: state.tick + GRAVITY_FIELD_TICKS,
  };
}

/** One to three holes anywhere on the field. Every hole costs the same three draws, so replicas stay in step whatever the sizes. */
export function openBlackHoles(collection: Collection): void {
  const { state } = collection;
  const bounds = portalBounds(state);
  const count =
    1 + Math.floor(nextRandom(state) * GRAVITY_MAX_HOLES_PER_PICKUP);
  for (let hole = 0; hole < count; hole += 1) {
    state.gravityFields.push(placeHole(collection, bounds));
  }
  state.gravityFields = state.gravityFields.slice(
    Math.max(0, state.gravityFields.length - MAX_GRAVITY_FIELDS),
  );
}
