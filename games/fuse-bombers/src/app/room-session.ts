import { createPartyGame } from "fuse-ui/party-game";
import { partyResult } from "./party.js";
import { createResultsHistory } from "fuse-ui/results-history";
import { historyReceipts } from "../online/history.js";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import type Phaser from "phaser";
import type { Settings } from "../online/game.js";
import type { BombersCallbacks, BombersRuntime } from "../online/runtime.js";
import type { GameAudio } from "./audio/index.js";
import { createBrowserInput } from "./input/index.js";
import type { Viewer } from "./presenter.js";
import type { Session, Store } from "./session.js";
import {
  GAME,
  assignment,
  reportPlay,
  endpoints,
  social,
  flags,
  go,
} from "./room-environment.js";

export interface RoomOptions {
  store: Store;
  audio: GameAudio;
  game: Phaser.Game;
}
export type RoomRoute = Extract<Session, { kind: "room" | "solo" }>;
export type RoomSession = ReturnType<typeof prepareRoom>;
export function prepareRoom(
  session: RoomRoute,
  options: RoomOptions,
  runtime: () => BombersRuntime,
) {
  const solo = session.kind === "solo",
    code = solo ? "SOLO" : session.code;
  const party = createPartyGame(assignment);
  const input = createBrowserInput(window, {
    forceTouch: flags.has("touch"),
    singleKeyboard: true,
  });
  const touch = input.touchEnabled,
    display = !solo && session.role === "display";
  const history = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code: session.code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => viewer.me,
    now: () => performance.now(),
  });
  const leaveRoom = () => {
    if (party) return;
    runtime().input(0);
    history.close(
      () => {
        const state = runtime().roomState();
        return {
          receipts: state ? historyReceipts(state) : [],
          confirmedTick: runtime().confirmedFrame()?.logTick ?? -1,
        };
      },
      () => {
        runtime().stop();
        go();
      },
    );
  };
  document.body.classList.toggle("fb-display", display);
  const viewer: Viewer = {
    me: "",
    host: solo,
    hostPresent: true,
    touch,
    display,
    tvWaiting: true, // until the runtime says a display is here
  };

  function trackConfirmed(
    next: Parameters<BombersCallbacks["state"]>[0],
    roomSettings: Settings,
  ) {
    const confirmed = runtime().confirmedFrame();
    const cupResult = party && partyResult(confirmed);
    party?.tick(runtime(), cupResult);
    if (!display && !party && confirmed)
      history.observe(historyReceipts(confirmed), confirmed.logTick);
    observeConfirmedPlay(
      reportPlay,
      next,
      () => confirmed,
      (next) => ({
        matchId: next.matchId,
        roundActive:
          next.stage === "running" &&
          next.logTick >= next.startAt &&
          next.world?.phase !== "over",
        roundEnded: next.stage === "between" || next.stage === "over",
        active: next.stage === "running",
        ended: party ? !!cupResult : next.stage === "over",
        round: next.round,
        playerCount: next.seats.filter((seat) => !seat.watcher).length,
        botCount: next.seats.filter((seat) => seat.bot).length,
        seated: next.seats.some(
          (seat) => seat.id === viewer.me && !seat.watcher,
        ),
        mode: solo ? "solo" : roomSettings.display ? "shared" : "online",
      }),
    );
  }

  return {
    ...options,
    runtime,
    solo,
    code,
    party,
    input,
    touch,
    display,
    history,
    leaveRoom,
    viewer,
    trackConfirmed,
  };
}
