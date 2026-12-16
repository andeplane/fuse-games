import { decisionConfirmed } from "./reports.js";
import { type DocksideCallbacks } from "./runtime.js";
import { NOT_OPEN, roomFailure } from "fuse-ui/room-session";
import type { GameRoom } from "./dockside-room.js";
import { endpoints, GAME } from "./page-services.js";

export function createRoomEvents(game: GameRoom) {
  const callbacks: DocksideCallbacks = {
    state(frame, settings) {
      game.history.recordPlay(frame, settings);
      game.access.viewer.host =
        !game.access.display && game.network.runtime.managing;
      const confirmed = game.network.runtime.confirmedFrame();
      game.history.reportReceipts(confirmed);
      const pendingResult =
        frame.stage === "over" && !decisionConfirmed(frame, confirmed);
      game.access.viewer.shared = settings.display;
      game.network.roomSettings = settings;
      const seats = frame.seats.filter((s) => !s.watcher),
        mine = seats.find((s) => s.id === game.access.viewer.me);
      const inLobby = frame.stage === "lobby",
        liveMatch = frame.stage === "running";
      game.layout.ownSeat = inLobby ? mine : undefined;
      const askName = inLobby && !game.access.display && !mine;
      const touch =
        game.access.viewer.shared || matchMedia("(pointer: coarse)").matches;
      const slot = game.access.display
          ? -1
          : frame.roster.findIndex((p) => p.id === game.access.viewer.me),
        w = frame.world;
      game.screens.syncControls(frame, liveMatch, slot);
      game.screens.showMenus(frame, { slot, touch, pendingResult });
      game.layout.main.dataset.phase = frame.stage;
      game.lobby.element.hidden = !inLobby;
      game.table.element.hidden = !liveMatch;
      game.screens.joinRememberedSeat(askName, mine);
      game.screens.showLobby(frame, seats, inLobby);
      if (w && liveMatch) {
        const { rig, expandedMap } = game.hud.drawArena(w, slot);
        game.hud.showRigStatus(w, slot, rig);
        game.hud.showPilotHint(rig, { slot, expandedMap, touch });
        game.table.controls.pad.hidden = !game.table.playing || !touch;
        game.network.runtime.flush();
      }
      game.results.showResults(frame, w, pendingResult);
    },
    event() {},
    status(text) {
      const shown = roomFailure(text);
      game.menu.say(shown, shown === text ? "info" : "error");
    },
    ready(id) {
      game.access.viewer.me = id;
    },
    ended() {
      game.menu.say("Room ended", "error", true);
      // A service that does not host this game closes the socket the same way: its game routes say which it was.
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          const text = roomFailure(String(body.error ?? ""));
          if (text === NOT_OPEN) {
            game.menu.status.show(text, "error");
            game.menu.live.show(text, "error");
          }
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
  return { callbacks };
}
