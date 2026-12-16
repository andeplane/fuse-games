import {
  SUBSTEPS,
  createArena,
  placeFormation,
  type ArenaState,
} from "../src/engine/state.js";

const players = Array.from({ length: 5 }, (_, slot) => ({
  id: `p${slot}`,
  name: `Player ${slot}`,
  slot,
  bot: true,
}));
export function atTick(tick: number, count = 2): ArenaState {
  const state = createArena(players.slice(0, count));
  state.tick = tick;
  state.formationStep = tick * SUBSTEPS;
  state.phase = "playing";
  placeFormation(state);
  for (const ball of state.balls) {
    const base = state.bases.find((candidate) => candidate.id === ball.held)!;
    ball.x = base.x + Math.cos(base.angle) * (base.radius + 13);
    ball.y = base.y + Math.sin(base.angle) * (base.radius + 13);
    ball.heldUntil = tick + 40;
  }
  return state;
}
