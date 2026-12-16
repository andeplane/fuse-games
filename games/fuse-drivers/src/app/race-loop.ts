import { installRoomLifecycle } from "fuse-network-fe";
import { dueReports } from "./reports.js";
import { playFrame, confirmedPlayFrame } from "./play-metrics.js";
import type { GameRoom } from "./driving-room.js";
import {
  observePlay,
  party,
  social,
  audio,
  unbindAudio,
  audioControl,
} from "./page-services.js";

export function createRaceLoop(game: GameRoom) {
  function reportRace(
    room: NonNullable<ReturnType<typeof game.network.runtime.roomState>>,
  ) {
    const final = game.network.runtime.confirmedFrame();
    const mode = game.access.solo
      ? "solo"
      : game.access.display
        ? "display"
        : game.access.viewer.shared
          ? "controller"
          : "online";
    observePlay(playFrame(room, game.network.runtime.self, mode), {
      frame:
        final && confirmedPlayFrame(final, game.network.runtime.self, mode),
    });
    if (
      !party &&
      final &&
      (game.access.session.kind === "room" || social.isSignedIn())
    )
      game.presentation.reports.tick(
        dueReports(
          final,
          game.network.runtime.self,
          final.tick,
          game.presentation.reports.completed,
        ),
      );
  }

  const frame = () => {
    if (game.presentation.stopped) return;
    requestAnimationFrame(frame);
    if (!game.events.latest) return;
    const drawArena =
      !game.access.viewer.shared || game.access.display || game.access.solo;
    game.draw.ensureArena(drawArena);
    game.input.drive();
    const room = game.network.runtime.roomState();
    const timing = game.network.runtime.frameTiming();
    game.draw.syncRaceAudio(room, timing, drawArena);
    if (drawArena) game.draw.drawRace(room, timing, game.events.latest);
    if (room) reportRace(room);
  };
  requestAnimationFrame(frame);

  installRoomLifecycle(window, {
    stop: () => {
      game.presentation.stopped = true;
      game.presentation.raceAudio.stop();
      audio.setHidden(true);
      unbindAudio();
      audioControl.destroy();
      game.input.modalInput.dispose();
      game.input.stopPlaytestInput();
      game.input.board.stop();
      game.network.runtime.stop();
    },
    destroy: () => game.presentation.arena?.destroy(),
    reload: () => location.reload(),
  });
}
