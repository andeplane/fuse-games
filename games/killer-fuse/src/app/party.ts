import { partyTeamResult, type PartyGameResult } from "fuse-ui/party-game";
import { MAP_IDS, TICK_HZ } from "../engine/index.js";
import { teamOfSlot } from "../online/basics.js";
import { DEFAULT_SETTINGS, type Settings, type View } from "../online/game.js";

export function partySettings(
  round: number,
  preset: string,
  display: boolean,
): Settings {
  // Each Cup game gets a fresh room, so rotate by the Cup round instead of the native set.
  const maps = { day: 1, dusk: 2, night: 3 } as const;
  const map =
    preset === "day" || preset === "dusk" || preset === "night"
      ? maps[preset]
      : MAP_IDS[(round - 1) % MAP_IDS.length]!;
  return { ...DEFAULT_SETTINGS, display, wins: 1, map };
}

export function partyResult(confirmed?: View): PartyGameResult | undefined {
  const game = confirmed?.results[0];
  if (!game) return;
  return partyTeamResult(
    Math.round((game.steps * 1000) / TICK_HZ),
    game.crew.flatMap((id, slot) =>
      id ? [{ id, won: teamOfSlot(slot) === game.team }] : [],
    ),
  );
}
