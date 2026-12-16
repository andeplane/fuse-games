import {
  advance,
  candidateVector,
  decodeState,
  encodeState,
  legalVector,
  traceShot,
  type Action,
  type Match,
  type Vector,
} from "fuse-birds-game";

export type Entry = { tick: number; actions: Action[] };

type Player = Match["players"][number];
interface Turn {
  actor: Player;
  target: Player;
  state: Match;
  owner: string;
  targetId: string;
}
interface Branch {
  state: Match;
  entries: Entry[];
  score: number;
  key: string;
}

function choices({ state, actor, target }: Turn, local: boolean) {
  const vectors: Vector[] = [];
  for (let candidate = 0; candidate < 281; candidate += 5) {
    const vector = candidateVector(actor, target, state.wind, candidate);
    if (vector) vectors.push(vector);
  }
  const toward = Math.sign(target.x - actor.x) || 1;
  if (local)
    for (const vx of [64, 128, 256, 512, 768, 1024])
      for (const vy of [-2560, -1920, -1280, -768, -384])
        vectors.push({ vx: vx * toward, vy });
  return vectors;
}

function passOtherTurns(copy: Match, owner: string, route: Entry[]) {
  for (
    let ticks = 0;
    ticks < 1500 &&
    !["over", "fault"].includes(copy.phase) &&
    copy.players[copy.active]!.id !== owner;
    ticks++
  ) {
    const other = copy.players[copy.active]!;
    const actions: Action[] =
      copy.phase === "aiming"
        ? [
            {
              type: "pass",
              actor: other.id,
              round: copy.round,
              turn: copy.turn,
              ordinal: other.ordinal + 1,
            },
          ]
        : [];
    if (actions.length) route.push({ tick: copy.tick + 1, actions });
    advance(copy, actions);
  }
}

function simulateTurn({ state, actor, owner, target }: Turn, vector: Vector) {
  const copy = decodeState(encodeState(state))!;
  const shot: Action = {
    type: "launch",
    actor: owner,
    round: copy.round,
    turn: copy.turn,
    ordinal: actor.ordinal + 1,
    weapon: "pebble",
    ...vector,
  };
  const route: Entry[] = [{ tick: copy.tick + 1, actions: [shot] }];
  const direct = traceShot(
    state.terrain,
    state.players,
    actor,
    vector,
    state.wind,
    target.id,
  ).hit;
  const facts = advance(copy, [shot]);
  for (
    let ticks = 0;
    ticks < 400 && copy.turn === state.turn && copy.phase !== "over";
    ticks++
  )
    facts.push(...advance(copy));
  return { facts, copy, direct, route };
}

function tryTurn(turn: Turn, vector: Vector, branches: Branch[]) {
  const { state, actor, owner, target, targetId } = turn;
  const { facts, copy, direct, route } = simulateTurn(turn, vector);
  if (copy.players.find((p) => p.id === owner)!.hp <= 0) return;
  if (
    (direct ||
      (copy.water === state.water &&
        copy.terrain.version > state.terrain.version)) &&
    copy.players.find((p) => p.id === targetId)!.hp < target.hp
  )
    return route;
  if (copy.phase === "over" || copy.terrain.version === state.terrain.version)
    return;
  const blasts = facts.filter(
    (f) => f.type === "blast" && f.x !== undefined && f.y !== undefined,
  );
  if (!blasts.length) return;
  // Prefer excavation toward the target, then retain health. Every candidate is an ordinary live shot.
  const distance = Math.min(
    ...blasts.map((f) =>
      Math.hypot(f.x! - target.x / 256, f.y! - target.y / 256),
    ),
  );
  const score =
    distance + (actor.hp - copy.players.find((p) => p.id === owner)!.hp) * 2;
  passOtherTurns(copy, owner, route);
  if (
    copy.phase !== "aiming" ||
    copy.players.find((p) => p.id === owner)!.hp <= 0
  )
    return;
  const blast = blasts[0]!;
  const key = `${Math.round(blast.x! / 8)}:${Math.round(blast.y! / 8)}:${copy.players.find((p) => p.id === owner)!.hp}`;
  if (!branches.some((branch) => branch.key === key))
    branches.push({ state: copy, entries: route, score, key });
}

export function excavationRoute(
  initial: Match,
  targetId: string,
  local = false,
  firstChoice = 0,
): Entry[] | undefined {
  let state = decodeState(encodeState(initial))!;
  const owner = state.players[state.active]!.id,
    entries: Entry[] = [];
  for (let depth = 0; depth < 12; depth++) {
    const actor = state.players.find((p) => p.id === owner)!,
      target = state.players.find((p) => p.id === targetId)!;
    if (
      actor.hp <= 0 ||
      target.hp <= 0 ||
      state.phase !== "aiming" ||
      state.players[state.active]!.id !== owner
    )
      return;
    const turn = { state, actor, target, owner, targetId };
    const branches: Branch[] = [];
    for (const vector of choices(turn, local)) {
      const route = tryTurn(turn, vector, branches);
      if (route) return [...entries, ...route];
    }
    const best = branches.sort((a, b) => a.score - b.score)[
      depth === 0 ? firstChoice : 0
    ];
    if (!best) return;
    entries.push(...best.entries);
    state = best.state;
  }
}

function testDirect(
  state: Match,
  actor: Player,
  target: Player,
  vector: Vector,
) {
  if (
    !traceShot(
      state.terrain,
      state.players,
      actor,
      vector,
      state.wind,
      target.id,
    ).hit
  )
    return false;
  const shot: Action = {
    type: "launch",
    actor: actor.id,
    round: state.round,
    turn: state.turn,
    ordinal: actor.ordinal + 1,
    weapon: "pebble",
    ...vector,
  };
  const copy = decodeState(encodeState(state))!;
  advance(copy, [shot]);
  for (
    let tick = 0;
    tick < 400 && copy.turn === state.turn && copy.phase !== "over";
    tick++
  )
    advance(copy);
  if (
    copy.players.find((p) => p.id === actor.id)!.hp > 0 &&
    copy.players.find((p) => p.id === target.id)!.hp < target.hp
  ) {
    return true;
  }
  return false;
}

export function findDirect(state: Match, actor: Player, target: Player) {
  let found: Vector | undefined,
    tried = 0;
  const seen = new Set<string>();
  for (let index = 0; index < 281 && !found; index++) {
    const candidate = candidateVector(actor, target, state.wind, index);
    if (!candidate) continue;
    for (const dx of [0, -16, 16, -32, 32])
      for (const dy of [0, -16, 16, -32, 32]) {
        const vector = { vx: candidate.vx + dx, vy: candidate.vy + dy },
          key = `${vector.vx}:${vector.vy}`;
        if (seen.has(key) || !legalVector(vector.vx, vector.vy)) continue;
        seen.add(key);
        tried++;
        if (testDirect(state, actor, target, vector)) {
          found = vector;
          break;
        }
      }
  }
  return { found, tried };
}
