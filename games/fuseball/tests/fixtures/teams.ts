import {
  createWorld,
  mapOf,
  stepWorld,
  type TeamArenaId,
  type World,
} from "../../src/engine/index.js";
import { SUB } from "../../src/engine/math.js";
export const ids = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => `r${i}`);
/** A match of `count` riders on a team arena, past its countdown, nothing held. */
export function playing(
  count: number,
  mapId: TeamArenaId = "mainframe",
): World {
  const world = createWorld(mapId, ids(count));
  while (world.phase === "countdown") stepWorld(world, new Map());
  return world;
}
/** Puts the ball, at rest, in `team`'s goal: the next step scores. */
export function ballInGoal(world: World, team: 0 | 1): void {
  const goal = mapOf(world.mapId).goals.find((each) => each.team === team)!;
  const [x, y] =
    "r" in goal ? [goal.x, goal.y] : [goal.x + goal.w / 2, goal.y + goal.h / 2];
  Object.assign(world.ball, { x: x * SUB, y: y * SUB, vx: 0, vy: 0 });
}
