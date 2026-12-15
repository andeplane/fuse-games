import { TICK_MS } from "fuse-netcode";
import type { PartyGameResult } from "fuse-ui/party-game";
import type { View } from "../online/game.js";
import { shiftResult } from "./result-report.js";

export function partyResult(confirmed?: View): PartyGameResult | undefined {
  if (confirmed?.stage !== "over" || !confirmed.world) return;
  const result = shiftResult(confirmed, { self: "", host: false, solo: false });
  if (!result) return;
  return {
    elapsedMs: confirmed.world.tick * TICK_MS,
    places: result.rows
      .filter((row) => !row.bot)
      .map(({ id, place }) => ({ id, place })),
  };
}
