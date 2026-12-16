import {
  RULES,
  PRACTICE_RULES,
  SHOT_STEPS,
  START_AMMO,
  TURN_TICKS,
  UNIT,
  WINDS,
  integer,
  legalVector,
  nextRandom,
  type Action,
  type Fact,
  type Match,
  type PlayerSpec,
} from "./types.js";
import { projectileOrigin } from "./physics.js";
import { environmentStep, projectilesStep } from "./flight.js";
import { generateTerrain } from "./terrain.js";
import { prepareLevel } from "./level.js";
import { scheduleCrate, searchCrate } from "./crate-search.js";

export function createMatch(
  id: string,
  seed: number,
  players: readonly PlayerSpec[],
  round = 1,
): Match {
  if (
    !/^[\w:.-]{1,96}$/.test(id) ||
    !integer(seed, 0, 0xffffffff) ||
    !integer(round, 1, 1_000_000) ||
    players.length < 1 ||
    players.length > 5 ||
    new Set(players.map((p) => p.id)).size !== players.length ||
    new Set(players.map((p, i) => p.slot ?? i)).size !== players.length ||
    players.some((p) => p.slot !== undefined && !integer(p.slot, 0, 4)) ||
    players.some(
      (p) =>
        !/^[\w:.-]{1,96}$/.test(p.id) || !p.name.trim() || p.name.length > 48,
    )
  )
    throw new Error("Invalid match configuration");
  const level = generateTerrain(seed, players.length);
  return {
    rules: players.length === 1 ? PRACTICE_RULES : RULES,
    id,
    seed,
    rng: (seed ^ 0x736b891d) >>> 0,
    round,
    tick: 0,
    step: 0,
    phase: "preparing",
    terrain: level.terrain,
    players: players.map((p, i) => ({
      ...p,
      slot: p.slot ?? i,
      ...level.spawns[i]!,
      hp: 100,
      ammo: START_AMMO,
      ordinal: 0,
    })),
    projectiles: [],
    crates: [],
    crateSearch: null,
    active: (round - 1) % players.length,
    turn: 1,
    deadline: TURN_TICKS,
    water: 705,
    wind: 0,
    cycle: 0,
    remaining: players.map((p) => p.id),
    nextEntity: 1,
    shot: 0,
    preparation: {
      attempt: 0,
      pair: 0,
      wind: 0,
      candidate: 0,
      work: 0,
      witnesses: [],
    },
    winner: null,
    fault: null,
  };
}
export function isAction(raw: unknown): raw is Action {
  if (!raw || typeof raw !== "object") return false;
  const a = raw as Record<string, unknown>;
  if (
    typeof a.actor !== "string" ||
    a.actor.length > 96 ||
    !integer(a.round, 1, 1_000_000) ||
    !integer(a.turn, 1, 1_000_000) ||
    !integer(a.ordinal, 1, 0x7fffffff)
  )
    return false;
  if (a.type === "pass") return true;
  return (
    a.type === "launch" &&
    (a.weapon === "pebble" || a.weapon === "scatter") &&
    legalVector(a.vx, a.vy)
  );
}
function beginSettling(state: Match): void {
  state.phase = "settling";
}
function applyAction(state: Match, action: Action, facts: Fact[]): void {
  const p = state.players[state.active]!;
  if (
    !isAction(action) ||
    state.phase !== "aiming" ||
    action.actor !== p.id ||
    action.turn !== state.turn ||
    action.round !== state.round ||
    action.ordinal <= p.ordinal
  )
    return;
  p.ordinal = action.ordinal;
  if (action.type === "pass") {
    beginSettling(state);
    return;
  }
  if (p.hp <= 0) return;
  if (action.weapon === "scatter" && p.ammo === 0) {
    facts.push({
      type: "rejected",
      actor: p.id,
      reason: "No Scatter Bombs left. Select Pebble.",
    });
    return;
  }
  if (action.weapon === "scatter") p.ammo--;
  state.shot++;
  state.projectiles.push({
    id: state.nextEntity++,
    shot: state.shot,
    owner: p.id,
    kind: action.weapon,
    ...projectileOrigin(p, action, state.terrain, state.players, state.crates),
    vx: action.vx,
    vy: action.vy,
    expires: state.step + SHOT_STEPS,
    cleared: false,
  });
  state.phase = "flight";
  facts.push({ type: "shot", actor: p.id, x: p.x / UNIT, y: p.y / UNIT });
}

function resolveTurn(state: Match, facts: Fact[]): void {
  const alive = state.players.filter((p) => p.hp > 0);
  if (alive.length <= 1 && state.rules !== PRACTICE_RULES) {
    state.phase = "over";
    state.crateSearch = null;
    state.winner = alive[0]?.id ?? null;
    facts.push({ type: "result", actor: state.winner ?? undefined });
    return;
  }
  const previous = state.players[state.active]!;
  state.remaining = state.remaining.filter(
    (id) => id !== previous.id && alive.some((p) => p.id === id),
  );
  if (!state.remaining.length) {
    state.cycle++;
    state.remaining = alive.map((p) => p.id);
    state.wind = WINDS[nextRandom(state) % WINDS.length]!;
    if (state.cycle >= 8 && state.rules !== PRACTICE_RULES)
      state.water = Math.max(300, state.water - 28);
    scheduleCrate(state);
  }
  for (let i = 1; i <= state.players.length; i++) {
    const index = (state.active + i) % state.players.length;
    if (state.players[index]!.hp > 0) {
      state.active = index;
      break;
    }
  }
  state.turn++;
  state.deadline = state.tick + TURN_TICKS;
  state.phase = "aiming";
  facts.push({ type: "turn", actor: state.players[state.active]!.id });
}
function simulationStep(state: Match, facts: Fact[]) {
  state.step++;
  if (state.phase === "flight") projectilesStep(state, facts);
  environmentStep(state, facts);
  if (state.phase === "flight" && !state.projectiles.length)
    beginSettling(state);
  if (state.phase === "aiming" && state.players[state.active]!.hp === 0)
    beginSettling(state);
  if (state.phase === "settling") resolveTurn(state, facts);
}

/** Caller-driven, synchronous, UI-free. One call is one 50 ms logical tick. */
export function advance(state: Match, actions: readonly Action[] = []): Fact[] {
  const facts: Fact[] = [];
  state.tick++;
  if (state.phase === "preparing") {
    state.step += 3;
    prepareLevel(state);
    return facts;
  }
  if (state.phase === "over" || state.phase === "fault") {
    state.step += 3;
    return facts;
  }
  if (
    state.rules !== PRACTICE_RULES &&
    state.phase === "aiming" &&
    state.tick >= state.deadline
  )
    beginSettling(state);
  for (const action of actions.slice(0, 32)) {
    if (isAction(action)) applyAction(state, action, facts);
  }
  for (let i = 0; i < 3; i++) simulationStep(state, facts);
  searchCrate(state);
  return facts;
}
