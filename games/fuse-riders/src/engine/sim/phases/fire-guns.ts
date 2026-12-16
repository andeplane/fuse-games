import type { TickContext } from "../context.js";
import {
  type GameState,
  type PlayerId,
  type PlayerState,
  type TracerState,
  sortedObstacles,
  sortedPlayers,
} from "../../state.js";
import {
  GUN_HEADSHOT_RADIUS,
  GUN_HOLE_RADIUS,
  GUN_RADIUS,
  cutTrailHole,
  rayAxisLimit,
} from "../../gun.js";
import {
  MAX_PORTAL_PAIRS,
  type PortalPoint,
  type PortalTransit,
  findPortalTransit,
} from "../../portal.js";
import { NO_WRAP, wrapImages } from "../../wrap.js";
import { RIDER_RADIUS, TRAIL_WIDTH } from "../../tuning.js";
import { cutTrail } from "../../trail-lifecycle.js";
import { edgesOpen, segmentObstacleDistanceSquared } from "../../arena-map.js";
import {
  firstContactTime,
  segmentDistanceSquared,
  square,
} from "../../geometry.js";
import { hypot2 } from "../../deterministic-math.js";
import { isClearOfPortalWalls } from "../portals.js";
import { nearestDelta, portalBounds } from "../field.js";

/**
 * Every gun fired this tick is resolved against the same committed board, before any cut or death is applied.
 */
export function fireGuns(ctx: TickContext): void {
  const { state } = ctx;
  ctx.gunHits = resolveGunShots(state);
}

/**
 * The first unspent gate a gun ray meets, as a fraction of the cast segment. A bullet is a point at
 * this scale, so only portal-wall clearance can refuse the exit — a rider or a trail waiting there is
 * exactly what the shooter aimed for.
 */
function findGunPortalEntry(
  state: GameState,
  from: PortalPoint,
  to: PortalPoint,
  spent: ReadonlySet<string>,
): { transit: PortalTransit; time: number } | undefined {
  const transit = findPortalTransit({
    pairs: state.portalPairs.filter((pair) => !spent.has(pair.id)),
    tick: state.tick,
    from,
    to,
    cooldownUntilTick: 0, // A ray lives for one tick, so it has no cooldown of its own.
    bounds: portalBounds(state),
    riderRadius: GUN_RADIUS,
    isSafeExit: (point, radius, pairId) =>
      isClearOfPortalWalls(state, point, radius, pairId),
  });
  if (!transit) return undefined;
  const span = hypot2(to.x - from.x, to.y - from.y);
  if (span === 0) return undefined;
  return {
    transit,
    time:
      hypot2(transit.entryPoint.x - from.x, transit.entryPoint.y - from.y) /
      span,
  };
}

/**
 * One more tracer for the stretch of a ray past a gate, so the renderer keeps drawing every segment as
 * the straight line it is. It records no placement: the trigger was pulled once, and this is still that bullet.
 */
function continueGunTracer(
  state: GameState,
  bullet: TracerState,
  from: PortalPoint,
): TracerState {
  const tracer: TracerState = {
    ...bullet,
    id: state.nextBombId++,
    launchX: from.x,
    launchY: from.y,
    x: from.x,
    y: from.y,
  };
  state.tracers.push(tracer);
  return tracer;
}

/** Edges one bullet can cross inside its range: a board's width of travel spans the board once across and twice down. */
const GUN_WRAP_LEGS = 4;

function shotLeg(
  state: GameState,
  segment: TracerState,
  open: boolean,
  range: number,
) {
  const { vx, vy } = segment;
  const x = segment.launchX,
    y = segment.launchY;
  const inset = open ? 0 : state.boundaryInset + GUN_RADIUS;
  const wallX = rayAxisLimit(x, vx, state.width, inset);
  const wallY = rayAxisLimit(y, vy, state.height, inset);
  const distance = Math.max(0, Math.min(wallX, wallY, range));
  const dx = vx * distance,
    dy = vy * distance;
  const gunReach = RIDER_RADIUS + GUN_RADIUS;
  const legImages = open
    ? wrapImages(state, {
        minX: Math.min(x, x + dx) - gunReach,
        minY: Math.min(y, y + dy) - gunReach,
        maxX: Math.max(x, x + dx) + gunReach,
        maxY: Math.max(y, y + dy) + gunReach,
      })
    : NO_WRAP;
  return { x, y, wallX, wallY, distance, dx, dy, legImages };
}
type Leg = ReturnType<typeof shotLeg>;

function riderContact(
  state: GameState,
  bullet: TracerState,
  { x, y, dx, dy, legImages }: Leg,
) {
  let contact = 1;
  let hit: PlayerState | undefined;
  // Slot order is stable even when a checkpoint was decoded with another Map insertion order.
  for (const player of sortedPlayers(state)) {
    if (player.id === bullet.ownerId) continue;
    const consider = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      radius: number,
    ): void => {
      const touches = (t: number): boolean =>
        segmentDistanceSquared(
          { x1: x, y1: y, x2: x + dx * t, y2: y + dy * t },
          { x1, y1, x2, y2 },
        ) <= square(radius);
      if (!touches(contact)) return;
      const time = firstContactTime(touches);
      if (time < contact || !hit) {
        contact = time;
        hit = player;
      }
    };
    // A leg along an open edge also meets what overhangs that edge from the far side.
    for (const image of legImages) {
      if (player.alive)
        consider(
          player.x - image.dx,
          player.y - image.dy,
          player.x - image.dx,
          player.y - image.dy,
          RIDER_RADIUS + GUN_RADIUS,
        );
      for (const trail of player.trail)
        consider(
          trail.x1 - image.dx,
          trail.y1 - image.dy,
          trail.x2 - image.dx,
          trail.y2 - image.dy,
          TRAIL_WIDTH / 2 + GUN_RADIUS,
        );
    }
  }
  return { contact, hit };
}
function firstImpact(state: GameState, bullet: TracerState, leg: Leg) {
  const { x, y, dx, dy, legImages } = leg;
  let { contact, hit } = riderContact(state, bullet, leg);
  // Scenery stops a bullet without taking damage from it: only a blast clears an obstacle. Whatever stood
  // behind it was never in this ray's line, so an earlier obstacle contact also drops the rider it found.
  // Id order: each bisection starts from the contact before it, so the order decides its low bits. Along an
  // open edge a piece is also met where the far side puts it, like a trail overhanging that edge.
  for (const obstacle of sortedObstacles(state))
    for (const image of legImages) {
      const piece =
        image.dx === 0 && image.dy === 0
          ? obstacle
          : {
              ...obstacle,
              x: obstacle.x - image.dx,
              y: obstacle.y - image.dy,
            };
      const touches = (t: number): boolean =>
        segmentObstacleDistanceSquared(piece, {
          x1: x,
          y1: y,
          x2: x + dx * t,
          y2: y + dy * t,
        }) <= square(GUN_RADIUS);
      if (!touches(contact)) continue;
      contact = firstContactTime(touches, contact);
      hit = undefined;
    }
  return { contact, hit };
}

interface ShotResults {
  hits: TickContext["gunHits"];
  impacts: { x: number; y: number }[];
}

function recordImpact(
  state: GameState,
  bullet: TracerState,
  segment: TracerState,
  hit: PlayerState,
  { hits, impacts }: ShotResults,
) {
  const open = edgesOpen(state);
  // The hole is cut wherever the impact reaches, which near an open edge includes the trail on the far side.
  for (const { dx: shiftX, dy: shiftY } of open
    ? wrapImages(state, {
        minX: segment.x - GUN_HOLE_RADIUS,
        minY: segment.y - GUN_HOLE_RADIUS,
        maxX: segment.x + GUN_HOLE_RADIUS,
        maxY: segment.y + GUN_HOLE_RADIUS,
      })
    : NO_WRAP)
    impacts.push({ x: segment.x + shiftX, y: segment.y + shiftY });
  // A body hit is only lethal near that body's own living head, never through splash.
  if (
    hit.alive &&
    square(nearestDelta(open, hit.x - segment.x, state.width)) +
      square(nearestDelta(open, hit.y - segment.y, state.height)) <=
      square(GUN_HEADSHOT_RADIUS)
  ) {
    const previous = hits.get(hit.id) ?? [];
    previous.push({
      bombId: bullet.id,
      ownerId: bullet.ownerId,
      shot: bullet.shot,
    });
    hits.set(hit.id, previous);
  }
}

interface Flight {
  segment: TracerState;
  range: number;
  hop: number;
}
function wrapTracer(
  state: GameState,
  bullet: TracerState,
  segment: TracerState,
  { wallX, wallY }: Leg,
) {
  const { vx, vy } = bullet;
  const throughX = wallX <= wallY,
    throughY = wallY <= wallX;
  if (throughX) segment.x = vx > 0 ? state.width : 0;
  if (throughY) segment.y = vy > 0 ? state.height : 0;
  return continueGunTracer(state, bullet, {
    x: throughX ? (vx > 0 ? 0 : state.width) : segment.x,
    y: throughY ? (vy > 0 ? 0 : state.height) : segment.y,
  });
}

function traceLeg(
  state: GameState,
  bullet: TracerState,
  flight: Flight,
  spent: Set<string>,
  result: ShotResults,
): Flight | undefined {
  const { segment, range, hop } = flight;
  const open = edgesOpen(state);
  const path = shotLeg(state, segment, open, range);
  const { x, y, dx, dy, distance } = path;
  const { contact, hit } = firstImpact(state, bullet, path);
  const gate = findGunPortalEntry(
    state,
    { x, y },
    { x: x + dx, y: y + dy },
    spent,
  );
  // A gate reached before anything solid takes the bullet; whatever stood beyond it never saw this ray.
  if (gate && gate.time < contact && hop < MAX_PORTAL_PAIRS) {
    segment.x = gate.transit.entryPoint.x;
    segment.y = gate.transit.entryPoint.y;
    spent.add(gate.transit.pairId);
    return {
      segment: continueGunTracer(state, bullet, gate.transit.exitPoint),
      range: range - distance * gate.time,
      hop: hop + 1,
    };
  }
  segment.x = x + dx * contact;
  segment.y = y + dy * contact;
  // Nothing in the way and range to spare: the ray reached an open edge, and carries on from the one opposite.
  // The edge it reached is set exactly rather than computed, so the next leg starts on the board.
  if (
    !hit &&
    contact === 1 &&
    open &&
    range > distance &&
    distance < Infinity
  ) {
    return {
      segment: wrapTracer(state, bullet, segment, path),
      range: range - distance,
      hop,
    };
  }
  if (hit) recordImpact(state, bullet, segment, hit, result);
}

function traceShot(state: GameState, bullet: TracerState, result: ShotResults) {
  // Each pair carries a ray once, so two gates facing each other cannot hold a bullet in a loop.
  const spent = new Set<string>();
  // Over open edges a bullet flies on from the opposite side, for one board's width in all: far enough to shoot
  // through any edge at anything on screen, and an end to a ray that would otherwise circle an empty board for ever.
  const open = edgesOpen(state);
  let flight: Flight | undefined = {
    segment: bullet,
    range: open ? state.width : Infinity,
    hop: 0,
  };
  for (
    let leg = 0;
    flight &&
    flight.hop <= MAX_PORTAL_PAIRS &&
    leg <= MAX_PORTAL_PAIRS + GUN_WRAP_LEGS;
    leg++
  ) {
    flight = traceLeg(state, bullet, flight, spent, result);
  }
}

/** Raycast against heads, trails and walls. All shots see the same board, including simultaneous volleys. */
function resolveGunShots(
  state: GameState,
): Map<PlayerId, { bombId: number; ownerId: PlayerId; shot?: number }[]> {
  const hits = new Map<
    PlayerId,
    { bombId: number; ownerId: PlayerId; shot?: number }[]
  >();
  const impacts: { x: number; y: number }[] = [];
  // Snapshot first: a ray that crosses a gate adds tracers for the segments past it, and those are
  // already resolved — re-reading them here would cast the same bullet twice.
  const fired = [...state.tracers]
    .filter((tracer) => tracer.launchedTick === state.tick)
    .sort((a, b) => a.id - b.id);
  const result = { hits, impacts };
  for (const bullet of fired) traceShot(state, bullet, result);
  for (const impact of impacts)
    for (const player of sortedPlayers(state)) {
      player.trail = cutTrail(
        player.trail,
        state.tick,
        (trail) => cutTrailHole(trail, impact.x, impact.y, GUN_HOLE_RADIUS),
        () => state.nextTrailPieceId++,
      );
    }
  return hits;
}
