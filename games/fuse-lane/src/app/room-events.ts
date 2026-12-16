import { setPhoneGamePlaying } from "fuse-ui/embedded";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { seatName } from "../game/index.js";
import { present } from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { type FuseLaneCallbacks } from "./runtime.js";
import { NOT_OPEN, roomFailure } from "./session.js";
import type { GameRoom } from "./online-session.js";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  reportPlay,
} from "./page-services.js";

function closeRoom(game: GameRoom): void {
  setPhoneGamePlaying(document, false);
  game.stage.connecting.hidden = true;
  // A room that ended is not one to go back to.
  if (store.getItem(names.last) === game.access.code)
    store.removeItem(names.last);
  game.notice.say("Room ended", "error", true);
  void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
    .then(async (response) => {
      const body = (await response.json()) as { error?: unknown };
      const shown = roomFailure(String(body.error ?? ""));
      if (shown === NOT_OPEN) {
        game.notice.status.show(shown, "error");
        game.notice.live.show(shown, "error");
        game.notice.live.element.classList.remove("quiet");
      }
    })
    .catch(() => {
      /* offline: "Room ended" stands */
    });
}
export function createRoomEvents(game: GameRoom) {
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display: game.access.role === "display",
    scope: {
      kind: "room",
      code: game.access.code,
      token: game.access.session.token,
    },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => game.settings.viewer.me,
    confirmedTick: () => game.network.runtime.confirmedTick(),
  });
  // Prefer the shared account name; otherwise reuse this device's previous room name and face.
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  const callbacks: FuseLaneCallbacks = {
    state(frame, roomSettings) {
      observeConfirmedPlay(
        reportPlay,
        frame,
        () => game.network.runtime.confirmedFrame(),
        (frame) => ({
          matchId: frame.matchId,
          roundActive: frame.phase === "running",
          roundEnded: frame.phase === "over",
          active: frame.phase === "running",
          ended: frame.phase === "over",
          playerCount: frame.players.length,
          botCount: frame.players.filter((seat) => seat.bot).length,
          seated: frame.players.some(
            (seat) => seat.id === game.settings.viewer.me,
          ),
          mode: roomSettings.display ? "shared" : "online",
        }),
      );
      game.settings.applySettings(roomSettings);
      const model = present(frame, game.settings.viewer);
      game.stage.gameMenu.update({
        canLobby: game.settings.viewer.host && frame.phase !== "lobby",
        spectator: !model.seated,
        display: model.layout === "tv",
      });
      game.stage.main.dataset.phase = frame.phase;
      setPhoneGamePlaying(
        document,
        frame.phase === "running" && model.layout === "board",
      );
      game.stage.main.dataset.week = String(frame.week);
      game.stage.main.dataset.part = frame.part;
      game.stage.main.dataset.layout = model.layout;
      game.stage.connecting.hidden = true;
      game.lobby.element.hidden = model.screen !== "lobby";
      game.stage.screen.game.hidden = model.screen === "lobby";
      game.join.joinCard.hidden = !model.askName || model.screen === "lobby";
      game.join.nameEntry.form.hidden = !model.askName;
      game.lobby.render(model.lobby, frame.managerId);
      game.notice.live.element.classList.toggle(
        "in-lobby",
        model.screen === "lobby",
      );
      if (
        model.askName &&
        remembered &&
        !joinSent &&
        !game.settings.viewer.host
      ) {
        joinSent = true;
        game.join.submit(remembered);
      }
      if (model.seated) joinSent = false;
      game.stage.screen.render(model);
      const state = game.network.runtime.roomState();
      reportReceipts(state);
    },
    event() {
      // Everything shown comes from the view: a rollback can undo a hire after its event was emitted.
    },
    status(message) {
      const shown = roomFailure(message);
      game.notice.say(shown, shown === message ? "info" : "error");
      if (shown !== message) game.stage.connecting.hidden = true;
    },
    ready(id, host) {
      game.settings.viewer.me = id;
      game.settings.viewer.host = host;
    },
    ended() {
      closeRoom(game);
    },
  };
  return { callbacks };
}
