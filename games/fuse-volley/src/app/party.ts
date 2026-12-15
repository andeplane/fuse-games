import { partyTeamResult, type PartyGameResult } from "fuse-ui/party-game";
import { DEAD_STEPS, STEPS_PER_SECOND } from "../engine/tuning.js";
import {
  DEFAULT_SETTINGS,
  teamOfSlot,
  type Settings,
  type View,
} from "../online/game.js";

export function partySettings(
  players: number,
  preset: string,
  display: boolean,
): Settings {
  return {
    ...DEFAULT_SETTINGS,
    display,
    scoring: preset === "classic" ? "classic" : "rally",
    format: players === 4 ? "2v2" : "1v1",
  };
}

/** One whole match. Classic can have more rallies than scored points. */
export function partyResult(confirmed?: View): PartyGameResult | undefined {
  if (confirmed?.stage !== "over" || !confirmed.world) return;
  const { step, pointCounter, format, winner } = confirmed.world;
  if (winner === -1) return;
  return partyTeamResult(
    Math.round(((step - pointCounter * DEAD_STEPS) * 1000) / STEPS_PER_SECOND),
    confirmed.roster
      .filter((blob) => !blob.bot)
      .map(({ id, slot }) => ({
        id,
        won: teamOfSlot(slot, format) === winner,
      })),
  );
}
