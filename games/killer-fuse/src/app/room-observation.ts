import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import type { Frame } from "fuse-netcode";
import type { View, Settings } from "../online/index.js";
import { SOLO_SETUP_TRIES } from "./solo-seat.js";
import { present } from "./presenter.js";
import type { GameRoom } from "./room.js";
import { reportPlay, reportGame } from "./page-services.js";

export function isOpeningSolo(game: GameRoom, frame: Frame<View>): boolean {
  // The match a solo room opens in is sent back to the lobby: it is not play, so it is neither reported nor drawn.
  return (
    game.access.solo &&
    !game.access.lesson &&
    !game.admission.soloSteer.done &&
    game.admission.soloSteer.tries < SOLO_SETUP_TRIES &&
    frame.stage !== "lobby"
  );
}

export function reportConfirmedMatch(
  game: GameRoom,
  frame: Frame<View>,
  roomSettings: Settings,
) {
  const mode = game.access.solo
    ? "solo"
    : roomSettings.display
      ? "shared"
      : "online";

  observeConfirmedPlay(
    reportPlay,
    frame,
    () => game.network.runtime.confirmedFrame(),
    (frame) => {
      const observed = present(frame, game.access.viewer);
      return {
        matchId: frame.matchId,
        roundActive:
          frame.stage === "running" &&
          !!frame.world &&
          frame.logTick >= frame.startAt &&
          frame.world.winner === null,
        roundEnded: frame.results.some(
          (record) => record.round === frame.round,
        ),
        active: frame.stage === "running" || frame.stage === "between",
        ended: frame.stage === "over",
        round: Math.max(1, frame.round),
        playerCount: observed.humans + observed.bots,
        botCount: observed.bots,
        seated: observed.seated,
        mode,
      };
    },
  );

  reportGame(
    frame,
    game.access.viewer.me,
    game.network.runtime.confirmedTick(),
    mode,
  );
}
