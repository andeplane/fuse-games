import {
  MAP_IDS,
  RANDOM,
  RANDOM_INDEX,
  TEAM_INDEX,
  TEAM_MAP_IDS,
  type MapId,
} from "./maps.js";
import { type Slot } from "./world.js";

import * as T from "./tuning.js";
export const VERSION = 5;
export const RIDER_FIELDS = 14,
  BUBBLE_FIELDS = 5,
  BALL_FIELDS = 7,
  WORLD_FIELDS = 16,
  PACE_FIELDS = 4;

export const int = (
  value: unknown,
  low: number,
  high: number,
): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  !Object.is(value, -0) &&
  value >= low &&
  value <= high;
export const side = (value: unknown): value is -1 | Slot =>
  value === -1 || value === 0 || value === 1;
export const flag = (value: unknown): value is 0 | 1 =>
  value === 0 || value === 1;
export const tuple = (value: unknown, length: number): value is unknown[] =>
  Array.isArray(value) && value.length === length;
export const counter = (value: unknown): value is number =>
  int(value, 0, T.COUNTER - 1);
/** A map's place in a checkpoint: the duel arenas first, the team arenas from `TEAM_INDEX`, the random one last. */
export const indexOf = (mapId: MapId): number => {
  if (mapId === RANDOM) return RANDOM_INDEX;
  const team = (TEAM_MAP_IDS as readonly string[]).indexOf(mapId);
  return team >= 0
    ? TEAM_INDEX + team
    : (MAP_IDS as readonly string[]).indexOf(mapId);
};
export const mapAt = (index: unknown): MapId | undefined =>
  index === RANDOM_INDEX
    ? RANDOM
    : int(index, 0, MAP_IDS.length - 1)
      ? MAP_IDS[index]
      : int(index, TEAM_INDEX, TEAM_INDEX + TEAM_MAP_IDS.length - 1)
        ? TEAM_MAP_IDS[index - TEAM_INDEX]
        : undefined;

export function worldFields(raw: unknown[]) {
  const [
    version,
    mapIndex,
    step,
    phaseIndex,
    phaseSteps,
    score0,
    score1,
    lastScorer,
    suddenDeath,
    rawRiders,
    rawBubbles,
    rawBall,
    rawPace,
    rawBarriers,
    seed,
    clock,
  ] = raw;
  return {
    version,
    mapIndex,
    step,
    phaseIndex,
    phaseSteps,
    score0,
    score1,
    lastScorer,
    suddenDeath,
    rawRiders,
    rawBubbles,
    rawBall,
    rawPace,
    rawBarriers,
    seed,
    clock,
  };
}
export type WorldFields = ReturnType<typeof worldFields>;
