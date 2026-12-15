import type { PartyGameResult } from "fuse-ui/party-game";
import { TICK_HZ } from "../engine/index.js";
import { DEFAULT_SETTINGS, type Settings, type View } from "../online/game.js";

export function partySettings(display: boolean): Settings {
  return { ...DEFAULT_SETTINGS, display, wins: 1 };
}

export function partyResult(
  confirmed: View | undefined,
): PartyGameResult | undefined {
  const round = confirmed?.results[0];
  const decision = confirmed?.world?.result;
  if (confirmed?.round !== 1 || round?.round !== 1 || !decision) return;
  return {
    // The decision tick is zero based. Later aftermath ticks are cosmetic.
    elapsedMs: Math.round(((decision.tick + 1) * 1000) / TICK_HZ),
    places: round.players.map(({ playerId, matchPlacement }) => ({
      id: playerId,
      place: matchPlacement,
    })),
  };
}
