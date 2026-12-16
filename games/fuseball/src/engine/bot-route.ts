import { apart } from "./collide.js";
import { SUB, abs, div } from "./math.js";
import { boxesAt, type Box, type MapDef, type Pt } from "./maps.js";
import { type Rider, type World } from "./world.js";

import * as T from "./tuning.js";
/** How much room it leaves between itself and a platform it is going round. */
export const CLEAR = 5 * SUB;
/** How many points along the straight line to its target it checks for a solid in the way. */
const LOOKS = 16;
type Way = { dx: number; dy: number };
function routeChecks(world: World, rider: Rider, map: MapDef) {
  const boxes = boxesAt(map, world.clock),
    snug = T.RIDER_R - SUB;
  const solidAt = ({ x, y }: Pt) =>
    boxes.find((box) => {
      const at = apart(x, y, box.cx, box.cy, map);
      return abs(at.dx) < box.hw + snug && abs(at.dy) < box.hh + snug;
    });
  const fits = ({ x, y }: Pt) =>
    (map.wrapX || (x >= T.RIDER_R && x <= map.w * SUB - T.RIDER_R)) &&
    (map.wrapY || (y >= T.RIDER_R && y <= map.h * SUB - T.RIDER_R)) &&
    !solidAt({ x, y });
  /** The first solid on the straight line from the rider along `(dx, dy)`, but for `skip`. */
  const blocks = ({ dx, dy }: Way, skip?: Box) => {
    for (let i = 1; i < LOOKS; i++) {
      const box = solidAt({
        x: rider.x + div(dx * i, LOOKS),
        y: rider.y + div(dy * i, LOOKS),
      });
      if (box && box !== skip) return box;
    }
    return undefined;
  };
  return { solidAt, fits, blocks };
}
type RouteChecks = ReturnType<typeof routeChecks>;
function landing(
  rider: Rider,
  map: MapDef,
  to: Way,
  ball: { x: number; y: number },
  { solidAt }: RouteChecks,
) {
  // A spot hard against a solid (a ball lying on the floor) is as near as it gets: that solid is not in the way.
  // Unless the ball is on its far face: a ball on a ledge is not reached through the ledge from below.
  let resting = solidAt({ x: rider.x + to.dx, y: rider.y + to.dy });
  if (resting) {
    const mine = apart(rider.x, rider.y, resting.cx, resting.cy, map),
      its = apart(ball.x, ball.y, resting.cx, resting.cy, map);
    if (
      (mine.dy >= resting.hh && its.dy <= -resting.hh) ||
      (mine.dy <= -resting.hh && its.dy >= resting.hh)
    )
      resting = undefined;
  }
  return resting;
}
function bestCorner(
  rider: Rider,
  map: MapDef,
  to: Way,
  box: Box,
  { blocks, fits }: RouteChecks,
) {
  const body = T.RIDER_R + CLEAR;
  const straight = abs(to.dx) + abs(to.dy);
  const at = apart(box.cx, box.cy, rider.x, rider.y, map);
  // With no corner to go round by, it presses on, and the trip counts as longer than any other way.
  let best = {
      ...to,
      clear: false,
      trip: straight + map.w * SUB + map.h * SUB,
    },
    open = false,
    behind = false;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const dx = at.dx + sx * (box.hw + body),
        dy = at.dy + sy * (box.hh + body);
      // A corner it already stands at leads nowhere.
      if (abs(dx) <= CLEAR && abs(dy) <= CLEAR) continue;
      if (!fits({ x: rider.x + dx, y: rider.y + dy })) continue;
      // A corner behind something else (a kerb hanging beside the roof's end) is a longer trip than it looks.
      const shut = blocks({ dx, dy }, box) !== undefined,
        trip =
          abs(dx) +
          abs(dy) +
          abs(to.dx - dx) +
          abs(to.dy - dy) +
          (shut ? map.w * SUB : 0);
      if (!open || trip < best.trip) {
        best = { dx, dy, clear: false, trip };
        open = true;
        behind = shut;
      }
    }
  return { behind, best };
}
/**
 * The way to a spot `to` away, round whatever solid stands on the straight line there: the first one the line meets
 * is passed by its corner that makes the shortest trip, among the corners a rider fits at. `ball` is where the ball
 * it is after will be.
 */
function route(
  world: World,
  rider: Rider,
  map: MapDef,
  to: { dx: number; dy: number },
  ball: { x: number; y: number },
  depth = 0,
): { dx: number; dy: number; clear: boolean; trip: number } {
  const checks = routeChecks(world, rider, map);
  const resting = landing(rider, map, to, ball, checks);
  const box = checks.blocks(to, resting),
    straight = abs(to.dx) + abs(to.dy);
  if (!box) return { ...to, clear: true, trip: straight };
  const { best, behind } = bestCorner(rider, map, to, box, checks);
  if (behind && depth < 2) {
    // The corner to make for is itself behind something: that is gone round first.
    const via = route(world, rider, map, best, ball, depth + 1);
    return { dx: via.dx, dy: via.dy, clear: false, trip: best.trip };
  }
  return best;
}

/**
 * The way to a spot: the short way when nothing stands on it. When something does and the arena wraps, the long
 * way round a seam is taken instead if that makes the shorter trip, going round whatever stands on it: a roof between
 * it and a ball just the other side of the seam is not flown into for ever.
 */
export function path(
  world: World,
  rider: Rider,
  map: MapDef,
  to: { dx: number; dy: number },
  ball: { x: number; y: number },
): { dx: number; dy: number } {
  const short = route(world, rider, map, to, ball);
  if (short.clear || !(map.wrapX || map.wrapY)) return short;
  const otherX = to.dx > 0 ? to.dx - map.w * SUB : to.dx + map.w * SUB,
    otherY = to.dy > 0 ? to.dy - map.h * SUB : to.dy + map.h * SUB;
  let best = short;
  for (const dx of map.wrapX ? [to.dx, otherX] : [to.dx])
    for (const dy of map.wrapY ? [to.dy, otherY] : [to.dy]) {
      if (dx === to.dx && dy === to.dy) continue;
      const round = route(world, rider, map, { dx, dy }, ball);
      if (round.trip < best.trip) best = round;
    }
  return best;
}
