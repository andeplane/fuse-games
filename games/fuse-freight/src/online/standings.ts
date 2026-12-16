import { CAPACITY, type Settings } from "../engine/index.js";

/** Log ticks the scoreboard shows between two rounds. */
export const BETWEEN_TICKS = 100;
export const MAX_WATCHERS = 5;

export interface Placing {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  /** Wagons delivered. */
  score: number;
  /** 1 for the most; equal scores share a place. */
  place: number;
  /** Rival wagons it cut loose, and wagons it still pulled at the whistle (never banked). */
  stolen: number;
  stranded: number;
}
export interface RoundResult {
  round: number;
  tick: number;
  finishers: string[];
  /** Everyone on the top score, sharing the round; none when nobody delivered. */
  winners: string[];
  /** Best first. */
  placings: Placing[];
}

/** The most rounds a match plays: past it the leaders win. */
export const maxRounds = (settings: Settings): number =>
  settings.wins * CAPACITY + 3;
/** Rounds in a row with no delivery at all that end a match: a room of absent drivers does not run on for ever. */
export const EMPTY_ROUNDS = 3;

/** Whether the match is decided after its latest result: a win target reached, the round limit, or a dead room. */
export function decided(
  wins: Record<string, number>,
  results: readonly RoundResult[],
  play: Settings,
): boolean {
  const empty = results.slice(-EMPTY_ROUNDS);
  return (
    Object.values(wins).some((w) => w >= play.wins) ||
    results.length >= maxRounds(play) ||
    (empty.length === EMPTY_ROUNDS && empty.every((r) => !r.winners.length))
  );
}

/** Wagons each member delivered over the match's finished rounds. */
export function totals(
  results: readonly RoundResult[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const result of results)
    for (const placing of result.placings)
      out[placing.id] = (out[placing.id] ?? 0) + placing.score;
  return out;
}

/** Everyone level on the most round wins, then on the most wagons delivered over the match. */
export function leaders(
  wins: Record<string, number>,
  results: readonly RoundResult[],
): string[] {
  const ids = Object.keys(wins);
  if (!ids.length) return [];
  const delivered = totals(results);
  const best = Math.max(...ids.map((id) => wins[id]!));
  const level = ids.filter((id) => wins[id] === best);
  const most = Math.max(...level.map((id) => delivered[id] ?? 0));
  return level.filter((id) => (delivered[id] ?? 0) === most).sort();
}
