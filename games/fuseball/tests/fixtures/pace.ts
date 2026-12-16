import {
  paceTick,
  stepWorld,
  arenaOf,
  mapOf,
  type MapId,
  type World,
} from "../../src/engine/index.js";
import { ballAt } from "./world.js";
/** One log tick with the ball pinned at `(x, y)`: returns the steps it ran. */
export function tickAt(world: World, x: number, y: number): number {
  ballAt(world, x, y);
  const count = paceTick(world);
  for (let left = count; left > 0; left--) {
    ballAt(world, x, y);
    stepWorld(world, new Map());
  }
  ballAt(world, x, y);
  return count;
}

/** A point clear of every cloud, goal and solid of the map, where a pinned ball slows nothing. */
export const clearOf = (mapId: MapId) => mapOf(mapId).ballAnchor;

export function scoreFor(world: World, team: 0 | 1): void {
  const goal = arenaOf(world).goals.find((each) => each.team === team)!;
  if ("r" in goal) ballAt(world, goal.x, goal.y);
  else ballAt(world, goal.x + goal.w / 2, goal.y + goal.h / 2);
}
