import type { PartyGameResult } from "fuse-ui/party-game";
import { ROTATION_MAPS } from "../engine/arena-map.js";
import {
  defaultRoomSettings,
  type RoomSettings,
} from "../engine/room-settings.js";
import type { DecidedRound } from "../engine/shot-log.js";
import { TICK_HZ } from "../engine/tuning.js";

export function partySettings(
  preset: string,
  shared: boolean,
  round: number,
): RoomSettings {
  // Every assignment starts a fresh native match, so rotate by Cup round.
  return {
    ...defaultRoomSettings(),
    length: 1,
    mode: shared ? "shared" : "devices",
    map:
      preset === "classic" || preset === "wrap"
        ? preset
        : ROTATION_MAPS[(round - 1) % ROTATION_MAPS.length]!,
  };
}

export function partyResult(
  decision?: DecidedRound,
): PartyGameResult | undefined {
  if (decision?.round !== 1 || !decision.rating?.durationTicks) return;
  return {
    elapsedMs: Math.round((decision.rating.durationTicks * 1000) / TICK_HZ),
    places: decision.rating.standings.map(({ playerId, place }) => ({
      id: playerId,
      place,
    })),
  };
}
