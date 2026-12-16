import { uint32 } from "fuse-netcode";
import { CAPACITY, MAX_WAGONS, places, trainId } from "../engine/index.js";
import { playerKey, validName } from "./names.js";
import type { Placing, RoundResult } from "./standings.js";
const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const PLACING_KEYS = 8;
function decodePlacing(raw: unknown): Placing | undefined {
  if (!plain(raw) || Object.keys(raw).length !== PLACING_KEYS) return;
  const { id, name, slot, bot } = raw;

  if (
    !trainId(id) ||
    !playerKey(id) ||
    !validName(name) ||
    !uint32(slot) ||
    slot >= CAPACITY ||
    typeof bot !== "boolean"
  )
    return;
  const details = decodeScore(raw);
  if (!details) return;
  return { id, name, slot, bot, ...details };
}
function decodeScore({
  score,
  place,
  stolen,
  stranded,
}: Record<string, unknown>) {
  if (
    !uint32(score) ||
    !uint32(place) ||
    place < 1 ||
    place > CAPACITY ||
    !uint32(stolen) ||
    !uint32(stranded) ||
    stranded > MAX_WAGONS
  )
    return;
  return { score, place, stolen, stranded };
}

/** A result's placings are best first, with places that follow from the scores, and its winners the top scorers. */
function consistent(result: RoundResult): boolean {
  const { placings: placed, winners } = result;
  const ranks = places(placed.map((p) => p.score));
  if (
    placed.some((p, i) => p.place !== ranks[i]) ||
    placed.some((p, i) => i > 0 && p.place < placed[i - 1]!.place) ||
    new Set(placed.map((p) => p.id)).size !== placed.length
  )
    return false;
  const top = placed[0]?.score ?? 0;
  const expected =
    top > 0 ? placed.filter((p) => p.score === top).map((p) => p.id) : [];
  return (
    winners.length === expected.length &&
    winners.every((id, i) => id === expected[i])
  );
}

export const ids = (raw: unknown, max: number): string[] | undefined =>
  Array.isArray(raw) &&
  raw.length <= max &&
  raw.every((id) => playerKey(id)) &&
  new Set(raw).size === raw.length
    ? [...(raw as string[])]
    : undefined;

function decodeResult(raw: unknown, tick: number): RoundResult | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 5 ||
    !uint32(raw.round) ||
    !uint32(raw.tick) ||
    raw.tick > tick ||
    !Array.isArray(raw.placings) ||
    raw.placings.length > CAPACITY
  )
    return;
  const placed = raw.placings.map(decodePlacing),
    roundWinners = ids(raw.winners, CAPACITY),
    finishers = ids(raw.finishers, CAPACITY);
  if (
    placed.some((p) => !p) ||
    !roundWinners ||
    !finishers ||
    finishers.some((id) => !placed.some((p) => p?.id === id && !p.bot))
  )
    return;
  const result = {
    round: raw.round,
    tick: raw.tick,
    finishers,
    winners: roundWinners,
    placings: placed as Placing[],
  };
  if (!consistent(result)) return;

  return result;
}
export function decodeResults(
  rows: unknown[],
  tick: number,
  wins: Record<string, number>,
): RoundResult[] | undefined {
  const results: RoundResult[] = [];
  for (const raw of rows) {
    const result = decodeResult(raw, tick);
    if (!result) return;
    results.push(result);
  }
  // Every round win comes from a result: the wins are the results' winners, counted.
  const counted: Record<string, number> = {};
  for (const result of results)
    for (const id of result.winners) counted[id] = (counted[id] ?? 0) + 1;
  if (
    Object.keys(counted).length !== Object.keys(wins).length ||
    Object.entries(counted).some(([id, count]) => wins[id] !== count)
  )
    return;

  return results;
}
