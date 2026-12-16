import { readFile, writeFile } from "node:fs/promises";
import {
  advance,
  decodeState,
  encodeState,
  hashState,
  RULES,
  type Action,
  type Match,
  type Vector,
} from "fuse-birds-game";

import {
  findDirect,
  excavationRoute,
  type Entry,
} from "./lib/fuse-birds-shots.js";

interface Case {
  seed: number;
  count: number;
  tick: number;
  turn: number;
  target: string;
  checkpoint: Record<string, unknown> & {
    terrain: { bits: string; revisions: Record<string, number> };
  };
}
const input = JSON.parse(
  await readFile("/tmp/fuse-birds-continuing-check.json", "utf8"),
) as { rules: string; failures: Case[] };
if (input.rules !== RULES)
  throw new Error("Counterexamples use a different rules version");
function restore(item: Case): Match {
  const state = decodeState({
    ...item.checkpoint,
    terrain: {
      ...item.checkpoint.terrain,
      bits: Uint8Array.from(
        Buffer.from(item.checkpoint.terrain.bits, "base64"),
      ),
      revisions: Object.values(item.checkpoint.terrain.revisions),
    },
  });
  if (!state) throw new Error("Invalid counterexample checkpoint");
  return state;
}
const results: { verified?: unknown }[] = [];

interface Witness {
  initial: Match;
  targetId: string;
  state: Match;
}

function advanceWitness(
  { initial, state, targetId }: Witness,
  actions: Action[],
) {
  const target = state.players.find((p) => p.id === targetId)!;
  const hp = target.hp,
    water = state.water,
    feet = target.y / 256 + 6;
  const facts = advance(state, actions);
  if (process.env.FUSE_BIRDS_WITNESS_TRACE && target.hp < hp)
    console.log(
      JSON.stringify({
        initialTurn: initial.turn,
        target: targetId,
        tick: state.tick,
        hp,
        after: target.hp,
        water,
        afterWater: state.water,
        feet,
        afterFeet: target.y / 256 + 6,
        facts,
      }),
    );
  // A shot may remove support and drop the target into existing water. Only
  // automatic water-rise damage is excluded from an excavation witness.
  if (
    target.hp < hp &&
    feet < Math.min(water, state.water) &&
    (state.water === water || target.y / 256 + 6 < state.water)
  )
    return true;
  return false;
}

function validateActions(state: Match, entry: Entry) {
  if (state.phase !== "aiming") throw new Error("Witness acts outside aiming");
  for (const action of entry.actions) {
    const actor = state.players[state.active]!;
    if (
      action.actor !== actor.id ||
      action.round !== state.round ||
      action.turn !== state.turn ||
      action.ordinal !== actor.ordinal + 1 ||
      (action.type !== "pass" &&
        (action.type !== "launch" || action.weapon !== "pebble"))
    )
      throw new Error("Witness contains an invalid or non-Pebble action");
  }
}

function verifyRoute(initial: Match, targetId: string, entries: Entry[]) {
  const state = decodeState(encodeState(initial))!;
  const owner = state.players[state.active]!.id;
  const before = state.players.find((p) => p.id === targetId)!.hp;
  let damageBeforeWaterRise = false;
  const witness = { initial, targetId, state };
  function step(actions: Action[] = []) {
    if (advanceWitness(witness, actions)) damageBeforeWaterRise = true;
  }
  let previous = state.tick;
  for (const entry of entries) {
    if (entry.tick <= previous || entry.tick > initial.tick + 20_000)
      throw new Error("Invalid witness tick order or length");
    while (state.tick < entry.tick - 1) step();
    validateActions(state, entry);
    step(entry.actions);
    previous = entry.tick;
  }
  const lastTurn = state.turn;
  for (
    let tick = 0;
    tick < 400 && state.turn === lastTurn && state.phase !== "over";
    tick++
  )
    step();
  const actor = state.players.find((p) => p.id === owner)!;
  const target = state.players.find((p) => p.id === targetId)!;
  if (actor.hp <= 0 || target.hp >= before || !damageBeforeWaterRise)
    throw new Error(
      `Replayed witness does not establish damage before water rise with a surviving shooter: turn ${initial.turn}, target ${targetId}, hp ${before}->${target.hp}, water ${initial.water}->${state.water}`,
    );
  return {
    hash: hashState(state),
    tick: state.tick,
    ownerHp: actor.hp,
    targetHp: target.hp,
  };
}

async function verifySaved() {
  const saved = JSON.parse(
    await readFile(
      new URL(
        "../games/fuse-birds/tests/fixtures/continuing-play-witnesses.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as {
    rules: string;
    results: {
      seed: number;
      count: number;
      tick: number;
      target: string;
      direct?: Vector;
      excavation?: Entry[];
      initialHash: string;
      verified?: ReturnType<typeof verifyRoute>;
    }[];
  };
  if (saved.rules !== RULES)
    throw new Error("Saved witnesses use different rules");
  const key = (item: {
    seed: number;
    count: number;
    tick: number;
    target: string;
  }) => `${item.seed}:${item.count}:${item.tick}:${item.target}`;
  if (
    saved.results.length !== input.failures.length ||
    new Set(saved.results.map(key)).size !== input.failures.length ||
    input.failures.some(
      (item) => !saved.results.some((result) => key(result) === key(item)),
    )
  )
    throw new Error(
      "Saved witnesses must cover every current counterexample exactly once",
    );
  const verified = saved.results.map((result) => {
    const item = input.failures.find(
      (item) =>
        item.seed === result.seed &&
        item.count === result.count &&
        item.tick === result.tick &&
        item.target === result.target,
    );
    if (!item) throw new Error("Unknown saved counterexample");
    const state = restore(item),
      actor = state.players[state.active]!;
    if (hashState(state) !== result.initialHash)
      throw new Error("Counterexample hash differs from retained witness");
    const route =
      result.excavation ??
      (result.direct
        ? [
            {
              tick: state.tick + 1,
              actions: [
                {
                  type: "launch" as const,
                  actor: actor.id,
                  round: state.round,
                  turn: state.turn,
                  ordinal: actor.ordinal + 1,
                  weapon: "pebble" as const,
                  ...result.direct,
                },
              ],
            },
          ]
        : undefined);
    const replayed = route
      ? verifyRoute(state, result.target, route)
      : undefined;
    if (result.verified && replayed?.hash !== result.verified.hash)
      throw new Error("Witness replay differs from retained final hash");
    return {
      ...result,
      verified: replayed,
    };
  });
  await writeFile(
    "/tmp/fuse-birds-escape-verified.json",
    JSON.stringify({ rules: RULES, results: verified }, null, 2),
  );
  const unresolved = verified.filter((item) => !item.verified).length;
  console.log(
    JSON.stringify({ verified: verified.length - unresolved, unresolved }),
  );
  process.exitCode = unresolved ? 1 : 0;
}

async function findWitnesses() {
  for (const item of input.failures) {
    const state = restore(item),
      actor = state.players[state.active]!,
      target = state.players.find((p) => p.id === item.target)!;
    const { found, tried } = findDirect(state, actor, target);
    let route: Entry[] | undefined;
    if (!found)
      for (const local of [false, true])
        for (let choice = 0; choice < 6 && !route; choice++)
          route = excavationRoute(state, target.id, local, choice);
    const result = {
      seed: item.seed,
      count: item.count,
      tick: item.tick,
      turn: item.turn,
      target: item.target,
      tried,
      initialHash: hashState(state),
      direct: found,
      excavation: route,
      verified:
        route || found
          ? verifyRoute(
              state,
              target.id,
              route ?? [
                {
                  tick: state.tick + 1,
                  actions: [
                    {
                      type: "launch",
                      actor: actor.id,
                      round: state.round,
                      turn: state.turn,
                      ordinal: actor.ordinal + 1,
                      weapon: "pebble",
                      ...found!,
                    },
                  ],
                },
              ],
            )
          : undefined,
    };
    results.push(result);
    console.log(JSON.stringify(result));
  }
  await writeFile(
    "/tmp/fuse-birds-escape-check.json",
    JSON.stringify({ rules: RULES, results }, null, 2),
  );
  const unresolved = results.filter((result) => !result.verified).length;
  console.log(
    JSON.stringify({ verified: results.length - unresolved, unresolved }),
  );
  process.exitCode = unresolved ? 1 : 0;
}
if (process.argv.includes("--verify-saved")) await verifySaved();
else await findWitnesses();
