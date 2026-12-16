import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { seatName } from "../game/index.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { type DocksideCallbacks } from "./runtime.js";
import type { GameRoom } from "./dockside-room.js";
import {
  GAME,
  social,
  endpoints,
  store,
  names,
  reportPlay,
} from "./page-services.js";

export type RoomFrame = Parameters<DocksideCallbacks["state"]>[0];
export function createPlayHistory(game: GameRoom) {
  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display: game.access.role === "display",
    scope:
      game.access.session.kind === "room"
        ? {
            kind: "room",
            code: game.access.code,
            token: game.access.session.token,
          }
        : { kind: "solo", signedIn: () => social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => game.access.viewer.me,
    confirmedTick: () => game.network.runtime.confirmedTick(),
  });
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;

  function recordPlay(
    frame: RoomFrame,
    settings: Parameters<DocksideCallbacks["state"]>[1],
  ) {
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => game.network.runtime.confirmedFrame(),
      (frame) => ({
        matchId: frame.matchId,
        roundActive: frame.stage === "running",
        roundEnded: frame.stage === "over",
        active: frame.stage === "running",
        ended: frame.stage === "over",
        round: 1,
        playerCount: frame.seats.filter((s) => !s.watcher).length,
        botCount: frame.seats
          .filter((s) => !s.watcher)
          .filter((seat) => seat.bot).length,
        seated: frame.seats
          .filter((s) => !s.watcher)
          .some((seat) => seat.id === game.access.viewer.me),
        mode: game.access.solo
          ? "solo"
          : settings.display
            ? "shared"
            : "online",
      }),
    );
  }
  return {
    remembered,
    get joinSent() {
      return joinSent;
    },
    set joinSent(value: typeof joinSent) {
      joinSent = value;
    },
    recordPlay,
    reportReceipts,
  };
}
