import type { PartyGameResult, PartySeat } from "fuse-ui/party-game";
import { DEFAULT_TUNING, type Tuning } from "../engine/world.js";
import { activityResult } from "../online/activity.js";
import type { View } from "../online/game.js";

/** The Cup counts code points. A keeper's log entry has 24 UTF-16 units. */
export function keeperName(name: string): string {
  let short = "";
  for (const point of name) {
    if (short.length + point.length > 24) break;
    short += point;
  }
  return short.trimEnd();
}

/** The contest freezes its entrants when the countdown ends. A keeper who
 * disconnects later is still an entrant and can receive a placement. */
export function missingKeeper(
  confirmed: View | undefined,
  seats: readonly Pick<PartySeat, "peerId">[],
): boolean {
  const contest = confirmed?.contest;
  return (
    contest?.rules === "score" &&
    (contest.phase === "active" || contest.phase === "over") &&
    seats.some(({ peerId }) => !contest.entries.some(({ id }) => id === peerId))
  );
}

export function partySettings(preset: string): Tuning {
  return {
    ...DEFAULT_TUNING,
    rules: "score",
    map: preset === "spire" || preset === "belfry" ? preset : "crossroads",
  };
}

export function partyResult(frame?: View): PartyGameResult | undefined {
  if (frame?.round !== 1 || frame.contest.rules !== "score") return;
  const result = activityResult(frame);
  if (!result) return;
  // The arena advances three simulation steps per 50 ms room tick. Its contest
  // clock resets after the countdown and freezes at the deciding step.
  return {
    elapsedMs: Math.round((frame.contest.elapsed * 1000) / 60),
    places: result.players.map(({ playerId, matchPlacement }) => ({
      id: playerId,
      place: matchPlacement,
    })),
  };
}
