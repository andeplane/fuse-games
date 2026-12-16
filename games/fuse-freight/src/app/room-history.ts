import { createResultsHistory } from "fuse-ui/results-history";
import { historyReceipts } from "../online/history.js";
import type { GameRoom } from "./depot-room.js";
import { social, endpoints, GAME, party, withFlags } from "./page-services.js";

export function createRoomHistory(game: GameRoom) {
  const history = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(game.access.session.kind === "room"
      ? {
          room: {
            code: game.access.session.code,
            token: game.access.session.token,
          },
        }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => game.access.viewer.me,
    now: () => performance.now(),
  });
  const leaveRoom = () => {
    if (party) return;
    game.input.controls.clear();
    history.close(
      () => {
        const state = game.network.runtime.roomState();
        return {
          receipts: state ? historyReceipts(state) : [],
          confirmedTick: game.network.runtime.confirmedFrame()?.logTick ?? -1,
        };
      },
      () => {
        game.network.runtime.stop();
        location.href = withFlags(endpoints.appUrl());
      },
    );
  };
  return { leaveRoom, history };
}
