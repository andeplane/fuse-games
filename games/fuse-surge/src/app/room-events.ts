import { requestedRoomSlot } from "fuse-ui";
import { partyResult } from "./party.js";
import { observeConfirmedPlay, type PlayFrame } from "fuse-ui/play-metrics";
import { type View, type Settings } from "../online/game.js";
import { seatName } from "../online/names.js";
import { type FuseSurgeCallbacks } from "../online/runtime.js";
import { autopilotBits } from "./controls.js";
import { createRoundWatch, present, type Model } from "./presenter.js";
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
  party,
  reportPlay,
  analytics,
  autopilot,
} from "./page-services.js";

function receiptReporter(game: GameRoom) {
  return createReceiptReporter({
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
}

function closeRoom(game: GameRoom) {
  if (party) return party.error("The Fuse Surge room closed.");
  game.page.status.show("Room ended", "error");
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
  void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
    .then(async (response) => {
      const body = (await response.json()) as { error?: unknown };
      if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
        game.page.status.show(NOT_OPEN, "error");
    })
    .catch(() => {
      /* offline: "Room ended" stands */
    });
}

function playObservation(
  each: View,
  {
    viewer,
    display,
    cupDecided,
  }: {
    viewer: GameRoom["access"]["viewer"];
    display: boolean;
    cupDecided: boolean;
  },
): PlayFrame {
  const players =
    each.stage === "lobby"
      ? each.seats.filter((seat) => !seat.watcher)
      : each.roster;
  const phase = each.stage === "lobby" ? undefined : each.world?.phase;
  return {
    matchId: each.matchId,
    active: each.stage === "running",
    ended: party ? cupDecided : each.stage === "over",
    round: each.world?.round ?? 1,
    roundActive: each.stage === "running" && phase === "play",
    roundEnded: phase === "break" || phase === "over",
    playerCount: players.length,
    botCount: players.filter((player) => player.bot).length,
    seated: players.some((player) => player.id === viewer.me),
    mode: viewer.solo ? "solo" : display ? "shared" : "online",
  };
}

export function createRoomEvents(game: GameRoom) {
  // ---- the runtime ----
  const reportReceipts = receiptReporter(game);
  const rounds = createRoundWatch();
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  let lastFrame: View | undefined;
  function reportRound(frame: View, roomSettings: Settings) {
    const confirmed = game.network.runtime.confirmedFrame();
    const cupResult = party && partyResult(confirmed);
    party?.tick(game.network.runtime, cupResult);
    // A round is the engine's: it is played while surges run (not in the countdown or the break), and it is
    // complete once the break after it is in confirmed history, so a rolled-back ending is never counted.
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => confirmed,
      (each) =>
        playObservation(each, {
          viewer: game.access.viewer,
          display: roomSettings.display,
          cupDecided: !!cupResult,
        }),
    );
    // How each round was decided, for the game's own questions (which ending is common, how often the clock runs out).
    for (const round of rounds(frame, game.access.viewer.me))
      analytics.track("Round Decided", { ...round });
  }

  function syncSeat(next: Model) {
    if (
      !party &&
      next.askName &&
      remembered &&
      !joinSent &&
      !game.access.viewer.host
    ) {
      joinSent = true;
      game.network.runtime.command({
        type: "join",
        slot: requestedRoomSlot(game.lobby.nameEntry.form),
        name: remembered,
      });
    }
    if (next.seated) joinSent = false;
  }

  const callbacks: FuseSurgeCallbacks = {
    state(frame, roomSettings) {
      lastFrame = frame;
      reportRound(frame, roomSettings);
      game.lobby.settings = roomSettings;
      const next = present(frame, game.access.viewer);
      syncSeat(next);
      game.views.render(next, frame);
      const state = game.network.runtime.roomState();
      if (autopilot)
        game.page.controls.hold(
          "autopilot",
          autopilotBits(state, game.access.viewer.me),
        );
      game.network.runtime.flush();
      if (!party) reportReceipts(state);
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      game.page.status.show(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      game.access.viewer.me = id;
      game.access.viewer.host = host;
    },
    kicked() {
      party?.error("You lost your seat in Fuse Surge.");
      game.page.status.show("The host removed you from the room", "error");
    },
    ended() {
      closeRoom(game);
    },
  };
  return {
    callbacks,
    get lastFrame() {
      return lastFrame;
    },
  };
}
