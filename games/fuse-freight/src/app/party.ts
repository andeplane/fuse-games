import type { PartyGameResult } from "fuse-ui/party-game";
import type { Settings } from "../engine/index.js";
import type { View } from "../online/game.js";

export function partySettings(preset: string, display: boolean): Settings {
  return {
    display,
    seconds: preset === "short" ? 60 : preset === "long" ? 90 : 75,
    wins: 1,
  };
}

/** A zero-delivery draw records a round even though it does not end the native match. */
export function partyResult(
  confirmed: View | undefined,
): PartyGameResult | undefined {
  const round = confirmed?.results[0];
  if (!confirmed || round?.round !== 1) return;
  return {
    elapsedMs: confirmed.play.seconds * 1000,
    places: round.placings.map(({ id, place }) => ({ id, place })),
  };
}
