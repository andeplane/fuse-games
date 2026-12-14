import type { PartyGameResult } from "fuse-ui/party-game";
import {
  trackNames,
  type FuseDriversSettings,
  type FuseDriversView,
} from "../game/index.js";
import { campaignVariant, isCampaignIndex } from "../game/offroad/campaign.js";
import { TICK_RATE } from "../game/sim/config.js";

const DRAW_AFTER_SECONDS = 5 * 60;

/** Each race starts from an equal garage, progressing through the normal campaign. */
export function partySettings(
  preset: string,
  display: boolean,
  round: number,
): FuseDriversSettings {
  const index = round - 1;
  return {
    display,
    mode: preset === "battle" ? "battle" : "classic",
    track: trackNames()[campaignVariant(isCampaignIndex(index) ? index : 0)]!,
    races: 1,
  };
}

export function partyResult(
  confirmed: FuseDriversView | undefined,
): PartyGameResult | undefined {
  const race = confirmed?.race;
  if (!race || confirmed.seriesRace !== 1) return;
  // The countdown's last tick is also the first tick that drives the trucks.
  const steps = (race.raceEndTick || race.tick) - race.countdownEndTick + 1;
  const limit = DRAW_AFTER_SECONDS * TICK_RATE;
  // The native race waits indefinitely for a finisher. Confirmed snapshots can
  // skip ticks, so a late finish must agree with a peer that saw the deadline.
  if (steps > limit || (steps === limit && !race.raceEndTick)) {
    return {
      elapsedMs: DRAW_AFTER_SECONDS * 1000,
      places: confirmed.drivers
        .filter((driver) => driver.truck >= 0)
        .map(({ id }) => ({ id, place: 1 })),
    };
  }
  if (
    confirmed.phase !== "over" ||
    race.phase !== "finished" ||
    !confirmed.finishers
  )
    return;
  return {
    elapsedMs: Math.round((steps * 1000) / TICK_RATE),
    places: confirmed.finishers.map(({ id, place }) => ({ id, place })),
  };
}
