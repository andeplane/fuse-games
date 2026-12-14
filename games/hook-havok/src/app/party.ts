import type { PartyGameResult } from "fuse-ui/party-game";
import { DEFAULT_TUNING, type Tuning } from "../engine/world.js";
import { activityResult } from "../online/activity.js";
import type { View } from "../online/game.js";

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
