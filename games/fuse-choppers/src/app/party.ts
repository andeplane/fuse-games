import type { PartyGameResult } from "fuse-ui/party-game";
import {
  DEFAULT_SETTINGS,
  STEPS_PER_SECOND,
  type Settings,
} from "../engine/index.js";
import type { View } from "../online/game.js";

export function partySettings(preset: string, display: boolean): Settings {
  return {
    ...DEFAULT_SETTINGS,
    display,
    powerUps: preset !== "no-power-ups",
    wins: 1,
  };
}

export function partyResult(
  confirmed: View | undefined,
): PartyGameResult | undefined {
  const round = confirmed?.results[0];
  if (!confirmed || round?.round !== 1) return;
  // A surviving pilot flies through the outro. Use the decision step, not that
  // pilot's final time. After a draw every crash time survives in the receipt.
  const steps = round.winner
    ? confirmed.decidedAfter
    : Math.max(...round.placings.map((pilot) => pilot.lasted));
  if (steps === undefined) return;
  let place = 1;
  return {
    elapsedMs: Math.round((steps * 1000) / STEPS_PER_SECOND),
    places: round.placings.map((pilot, index) => {
      const previous = round.placings[index - 1];
      // The native recap uses seat order to display simultaneous crashes.
      // Those crashes share the same place for Cup points.
      if (
        pilot.state !== "crashed" ||
        previous?.state !== "crashed" ||
        previous.lasted !== pilot.lasted
      )
        place = index + 1;
      return { id: pilot.id, place };
    }),
  };
}
