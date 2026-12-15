import { TICK_MS } from "fuse-netcode";
import type { PartyGameResult } from "fuse-ui/party-game";
import { activityResult } from "../online/activity.js";
import type { RoomView, Settings } from "../online/game.js";

export function partySettings(preset: string, shared: boolean): Settings {
  return {
    display: shared,
    mapId: preset === "classic" || preset === "ricochet" ? preset : "crossfire",
  };
}

/** Use the same shared places as the arena's result, including timeouts. */
export function partyResult(frame?: RoomView): PartyGameResult | undefined {
  if (!frame?.arena) return;
  const result = activityResult(frame);
  if (!result) return;
  return {
    elapsedMs: (frame.arena.tick - frame.rules.countdown) * TICK_MS,
    places: result.players.map(({ playerId, matchPlacement }) => ({
      id: playerId,
      place: matchPlacement,
    })),
  };
}
