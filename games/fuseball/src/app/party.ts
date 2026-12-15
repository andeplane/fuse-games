import { partyTeamResult, type PartyGameResult } from "fuse-ui/party-game";
import {
  COUNTDOWN_STEPS,
  GOAL_STEPS,
  STEPS_PER_SECOND,
} from "../engine/index.js";
import type { Settings, View } from "../online/game.js";

export function partySettings(
  players: number,
  preset: string,
  display: boolean,
): Settings {
  const alternate = preset === "alternate";
  return {
    display,
    seed: 0,
    size: players / 2,
    mapId:
      players === 2
        ? alternate
          ? "downlink"
          : "gridlock"
        : alternate
          ? "backbone"
          : "mainframe",
  };
}

/** Only the confirmed match counts. The clock for a single point resets on every goal. */
export function partyResult(confirmed?: View): PartyGameResult | undefined {
  if (
    confirmed?.stage !== "over" ||
    !confirmed.world ||
    confirmed.winnerSide === -1
  )
    return;
  const { step, score } = confirmed.world;
  const played = step - (score[0] + score[1]) * (COUNTDOWN_STEPS + GOAL_STEPS);
  return partyTeamResult(
    Math.round((played * 1000) / STEPS_PER_SECOND),
    confirmed.roster
      .filter((rider) => !rider.bot)
      .map(({ id, slot }) => ({ id, won: slot === confirmed.winnerSide })),
  );
}
