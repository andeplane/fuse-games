import type { PartyGameDriver, PartyGameResult } from "fuse-ui/party-game";
import { RACE_GRACE, RACE_LIMIT, STEPS_PER_SECOND } from "../engine/index.js";
import type { Settings, View } from "../online/game.js";
import type { ElastoFuseRuntime } from "../online/runtime.js";

export function partySettings(
  preset: string,
  display: boolean,
  round: number,
): Settings {
  return {
    display,
    count: 1,
    order: preset === "random" ? "random" : "consecutive",
    level: preset === "random" ? 0 : (round - 1) % 5,
  };
}

/** A consecutive start is clamped to the room's applied progress. Open this
 * track only in the child room, then wait for the unlock before starting. */
export function tickParty(
  party: PartyGameDriver,
  runtime: ElastoFuseRuntime,
  view: View,
): void {
  if (
    view.stage === "lobby" &&
    view.settings.order === "consecutive" &&
    view.unlockedLevel < view.settings.level &&
    view.seats.some((seat) => seat.id === runtime.self && !seat.watcher)
  ) {
    runtime.shareProgress(view.settings.level);
    return;
  }
  party.tick(runtime, partyResult(runtime.confirmedFrame()));
}

export function partyResult(
  confirmed: View | undefined,
): PartyGameResult | undefined {
  const world = confirmed?.world;
  if (
    confirmed?.stage !== "over" ||
    confirmed.round !== 0 ||
    world?.phase !== "over"
  )
    return;
  // Riders race on their own clocks. Exclude the countdown and the grace period
  // the room spends waiting for delayed inputs after the race has closed.
  const { riders } = world;
  const close = Math.min(
    RACE_LIMIT,
    ...riders
      .filter((rider) => rider.finish > 0)
      .map((rider) => rider.finish + RACE_GRACE),
  );
  const steps = Math.min(
    close,
    Math.max(...riders.map((rider) => rider.step), world.step),
  );
  return {
    elapsedMs: Math.round((steps * 1000) / STEPS_PER_SECOND),
    // Keep the native finish-time and apple ordering, sharing equal places
    // instead of breaking a tie by the player's seat.
    places: riders.map(({ id, finish, apples }) => ({
      id,
      place:
        1 +
        riders.filter((other) =>
          other.finish > 0
            ? finish === 0 || other.finish < finish
            : finish === 0 && other.apples > apples,
        ).length,
    })),
  };
}
