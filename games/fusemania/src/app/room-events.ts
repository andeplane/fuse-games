import type { SongRoom } from "./room-screen.js";
import { type FusemaniaCallbacks } from "../online/runtime.js";
import { partySongResult } from "./party.js";
import { present } from "./presenter.js";
import { roomFailure, NOT_OPEN } from "./session.js";
import { endpoints, GAME } from "./page-services.js";
import { roomHistory, chooseSeat, observeSong } from "./room-tracking.js";

export function createRoomEvents(roomApp: SongRoom) {
  // ---- the runtime ----
  const { history, historySnapshot, observeScores } = roomHistory(
    roomApp.connection,
    () => roomApp.runtime,
    roomApp.stage.rankedRun,
    roomApp.stage.refreshRankedStatus,
  );

  const seat = chooseSeat(roomApp.connection, roomApp.lobby.nameEntry.form);

  const callbacks: FusemaniaCallbacks = {
    state(frame, roomSettings) {
      const mode = observeSong(
        frame,
        roomSettings,
        roomApp.connection,
        roomApp.runtime,
      );
      roomApp.lobby.settings = roomSettings;
      const next = present(
        roomApp.library,
        frame,
        roomApp.connection.viewer,
        observeScores(frame, mode),
      );
      if (roomApp.connection.party) {
        roomApp.runtime.acceptPartySong(roomApp.connection.display);
        roomApp.connection.party.tick(
          roomApp.runtime,
          partySongResult(roomApp.runtime),
        );
        roomApp.view.render(next, frame);
        return;
      }
      seat(next, roomApp.runtime);
      roomApp.view.render(next, frame);
      const snapshot = historySnapshot();
      history.observe(snapshot.receipts, snapshot.confirmedTick);
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      roomApp.page.say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      roomApp.connection.viewer.me = id;
      roomApp.connection.viewer.host = host;
    },
    kicked() {
      roomApp.connection.party?.error("Your seat was removed from the song.");
      roomApp.page.say("The host removed you from the room", "error");
    },
    ended() {
      roomApp.lobby.lobbyBar.menu.close();
      roomApp.page.say("Room ended", "error");
      roomApp.layout.over = true;
      roomApp.layout.playScreen.destroy();
      roomApp.pads.songClock.stop();
      roomApp.preview.stop();
      for (const part of [
        roomApp.layout.connecting,
        roomApp.lobby.nameEntry.form,
        roomApp.lobby.element,
        roomApp.stage.element,
        roomApp.layout.controller,
      ])
        part.hidden = true;
      if (roomApp.connection.party)
        return roomApp.connection.party.error("The song room closed.");
      roomApp.layout.closed.hidden = false;
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
            roomApp.page.say(NOT_OPEN, "error");
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };

  return { history, historySnapshot, callbacks };
}
