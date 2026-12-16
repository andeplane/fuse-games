import { historyOnlyRegistration, type MatchResult } from "fuse-platform";
import {
  parseBallHistoryPlayer,
  type BallHistoryPlayer,
} from "./online/activity.js";
/** History is shared across games; this experiment awards no rating or progression. */
export const ballBrosRegistration = {
  ...historyOnlyRegistration({
    id: "ball-bros",
    isBot: (id) => /^bot-[1-9][0-9]*$/.test(id),
  }),
  parseStats: parseBallHistoryPlayer,
  validField: (players: readonly BallHistoryPlayer[]) =>
    players.length <= 5 &&
    players.every((player) => player.mapId === players[0]?.mapId),
  activity: (result: MatchResult<BallHistoryPlayer>) => ({
    context: { map: result.players[0]?.mapId ?? "classic" },
  }),
  activityPlayer: (player: BallHistoryPlayer) => ({
    stats: { saves: player.saves, broken: player.broken, armor: player.armor },
  }),
};
