import type { PartyGameResult } from "fuse-ui/party-game";
import { STEPS_PER_SECOND } from "../engine/index.js";
import { DEFAULT_SETTINGS, type Settings, type View } from "../online/game.js";

export function partySettings(preset: string, display: boolean): Settings {
  return {
    ...DEFAULT_SETTINGS,
    display,
    seconds: 60,
    pace: preset === "frantic" ? 2 : preset === "chill" ? 0 : 1,
    target: 1,
  };
}

/** One round per assignment. The engine stops its play clock during the break. */
export function partyResult(
  confirmed: View | undefined,
): PartyGameResult | undefined {
  const world = confirmed?.world;
  if (confirmed?.stage !== "over" || world?.round !== 1) return;
  return {
    elapsedMs: Math.round((world.elapsed * 1000) / STEPS_PER_SECOND),
    places: world.riders.map(({ id, wins }) => ({
      id,
      place: 1 + world.riders.filter((rider) => rider.wins > wins).length,
    })),
  };
}
