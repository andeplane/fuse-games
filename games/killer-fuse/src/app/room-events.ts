import { createRoomPresence, prepareSoloLobby } from "./room-presence.js";
import { syncLesson } from "./lesson-progress.js";
import { createArenaFeedback } from "./arena-feedback.js";
import { isOpeningSolo, reportConfirmedMatch } from "./room-observation.js";
import { type KillerFuseCallbacks } from "../online/index.js";
import { present } from "./presenter.js";
import { NOT_OPEN, roomFailure } from "./session.js";
import type { GameRoom } from "./room.js";
import { party, endpoints, GAME } from "./page-services.js";
import { render } from "./room-views.js";

export function createRoomEvents(game: GameRoom) {
  const presence = createRoomPresence(game);
  const feedback = createArenaFeedback(game);
  const callbacks: KillerFuseCallbacks = {
    state(frame, roomSettings) {
      game.match.lastFrame = frame;
      game.lobby.settings = roomSettings;
      const next = present(frame, game.access.viewer);
      const opening = isOpeningSolo(game, frame);
      if (!opening) reportConfirmedMatch(game, frame, roomSettings);
      presence.syncArenaMenu(frame, roomSettings, next);
      presence.joinRememberedSeat(next);
      prepareSoloLobby(game, frame, next);
      if (!opening) render(game, next);
      syncLesson(game, frame, roomSettings, next);
      feedback.showLocalUnit(frame, next);
      feedback.syncArenaAudio(frame, next);
      presence.reportOutcome();
    },
    event(event, matchId, round, tick) {
      // Every tick's events reach the arena this way, folded-together and rolled-back ticks included; the arena
      // plays nothing loud until the tick is confirmed, since a rollback can undo what an event said.
      game.layout.driver.event(event, matchId, round, tick);
    },
    status(text) {
      const shown = roomFailure(text);
      game.menu.say(shown, shown === text ? "info" : "error");
    },
    ready(id) {
      game.access.viewer.me = id;
    },
    ended() {
      if (party) return party.error("The Killer Fuse room closed.");
      game.menu.say("Room ended", "error");
      game.layout.playScreen.destroy();
      // A service that does not host this game closes the socket the same way: its game routes say which it was.
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          const text = roomFailure(String(body.error ?? ""));
          if (text === NOT_OPEN) game.menu.say(text, "error");
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
  return callbacks;
}
