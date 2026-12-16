import { requestedRoomSlot } from "fuse-ui";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { partyResult } from "./party.js";
import { seatName } from "../online/names.js";
import { type FuseballCallbacks } from "../online/runtime.js";
import { autopilotBits } from "./controls.js";
import { createGoalWatch, playRound, present } from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { NOT_OPEN, roomFailure } from "./session.js";
import type { GameRoom } from "./game-room.js";
import {
  GAME,
  social,
  endpoints,
  store,
  names,
  reportPlay,
  analytics,
  party,
  autopilot,
} from "./page-services.js";

type StateArgs = Parameters<FuseballCallbacks["state"]>;
function metricsFor(
  game: GameRoom,
  frame: StateArgs[0],
  roomSettings: StateArgs[1],
) {
  const riders =
    frame.stage === "lobby"
      ? frame.seats.filter((seat) => !seat.watcher)
      : frame.roster;
  return {
    matchId: frame.matchId,
    roundKey: 1,
    roundActive: frame.world?.phase === "play",
    roundEnded: frame.stage === "over",
    active: frame.stage === "running",
    ended: frame.stage === "over",
    round: playRound(frame),
    playerCount: riders.length,
    botCount: riders.filter((rider) => rider.bot).length,
    seated: riders.some((rider) => rider.id === game.access.viewer.me),
    mode: game.access.solo
      ? "solo"
      : roomSettings.display
        ? "shared"
        : "online",
  };
}

function rememberJoin(game: GameRoom) {
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;

  return (next: ReturnType<typeof present>) => {
    // A page that loads into a room with a name remembered from before joins under it once; a name typed on this
    // page joins only through JOIN.
    // The host is seated like anyone else who has a name: opening a room is taking its first seat.
    if (!party && next.askName && remembered && !joinSent) {
      joinSent = true;
      game.network.runtime.command({
        type: "join",
        slot: requestedRoomSlot(game.lobby.nameEntry.form),
        name: remembered,
      });
    }
    if (next.seated) joinSent = false;
  };
}
export function createRoomEvents(game: GameRoom) {
  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display: game.access.display,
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
    playerId: () => game.network.runtime.self,
    confirmedTick: () => game.network.runtime.confirmedTick(),
  });
  const goals = createGoalWatch();
  const joinOnce = rememberJoin(game);
  const callbacks: FuseballCallbacks = {
    state(frame, roomSettings) {
      observeConfirmedPlay(
        reportPlay,
        frame,
        () => game.network.runtime.confirmedFrame(),

        (frame) => metricsFor(game, frame, roomSettings),
      );
      for (const goal of goals(frame, game.access.viewer.me))
        analytics.track("Goal Scored", { ...goal });
      game.lobby.settings = roomSettings;
      const next = present(frame, game.access.viewer);
      joinOnce(next);
      game.views.render(next, frame);
      const state = game.network.runtime.roomState();
      // The autopilot lets go when the match is not running, as a thumb would.
      if (autopilot)
        game.page.controls.hold(
          "autopilot",
          autopilotBits(state, game.access.viewer.me),
        );
      // Keys still down when a match starts or the log is reset are logged again.
      game.network.runtime.flush();
      if (party)
        party.tick(
          game.network.runtime,
          partyResult(game.network.runtime.confirmedFrame()),
        );
      else reportReceipts(state);
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      game.page.say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      game.access.viewer.me = id;
      game.access.viewer.host = host;
    },
    kicked() {
      party?.error("The host removed you from the room");
      game.page.say("The host removed you from the room", "error");
    },
    ended() {
      if (party) return party.error("The Fuseball room closed.");
      game.page.say("Room ended", "error");
      game.layout.over = true;
      game.page.controls.clear();
      game.stage.playScreen.destroy();
      for (const part of [
        game.layout.connecting,
        game.lobby.nameEntry.form,
        game.lobby.lobby,
        game.stage.stage,
        game.stage.controller,
      ])
        part.hidden = true;
      game.layout.closed.hidden = false;
      // A service that does not host this game closes the socket the same way: its game routes say which it was.
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
            game.page.say(NOT_OPEN, "error");
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
  return { callbacks };
}
