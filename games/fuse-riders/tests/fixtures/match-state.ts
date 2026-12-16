import assert from "node:assert/strict";
import { BOMB_FLIGHT_TICKS } from "../../src/engine/bomb-launch.ts";
import { COUNTDOWN_TICKS, RIDER_COLORS } from "../../src/engine/tuning.ts";
import {
  addPlayer,
  createGame,
  startMatch,
  step,
} from "../../src/engine/game.ts";
import { type GameState, type InputIntent } from "../../src/engine/state.ts";
import { classicSettings } from "./classic-settings.ts";

export const neutral: InputIntent = { left: false, right: false, bomb: false };
export const fixedFlightPath = ({ x, y }: { x: number; y: number }) =>
  Array.from({ length: BOMB_FLIGHT_TICKS + 1 }, () => ({ x, y, angle: 0 }));

export function gameWithPlayers(
  count = 2,
  matchId = "match",
  seed?: number,
): GameState {
  const state = createGame(matchId, classicSettings(), seed);
  for (let slot = 0; slot < count; slot += 1) {
    addPlayer(state, {
      id: `p${slot}`,
      name: `Player ${slot + 1}`,
      slot,
      color: RIDER_COLORS[slot]!,
    });
  }
  return state;
}

export function enterPlaying(state: GameState): void {
  startMatch(state);
  // The open arena: obstacles are their own tests, and the rules here are about walls, trails, bombs and rounds.
  state.obstacles = [];
  for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1) step(state, new Map());
  assert.equal(state.phase, "playing");
}

export function inputs(
  ...pairs: Array<[string, Partial<InputIntent>]>
): Map<string, InputIntent> {
  return new Map(pairs.map(([id, value]) => [id, { ...neutral, ...value }]));
}
