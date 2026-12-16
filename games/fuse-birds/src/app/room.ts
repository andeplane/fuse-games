import { installRoomLifecycle } from "fuse-network-fe";
import type { Callbacks, Frame } from "fuse-netcode";
import { createResultsHistory } from "fuse-ui/results-history";
import { createPlayMetrics, observeConfirmedPlay } from "fuse-ui/play-metrics";
import type { Fact, WorldView } from "../engine/view.js";
import type { BirdsSettings, BirdsView } from "../online/game.js";
import { createArena } from "../render/arena.js";
import { roomToken, roomFailure } from "./session.js";
import {
  GAME,
  audio,
  store,
  analytics,
  secret,
  social,
  endpoints,
} from "./site.js";
import { mountRoom, type RoomOptions } from "./room-layout.js";
import { openSession } from "./room-session.js";
import { birdsPlayFrame } from "./play-metrics.js";
import { BattleControls, type RoomState } from "./battle-controls.js";
import { RoomDisplay } from "./room-display.js";

function roomHistory(
  { display, practice, solo, code }: RoomOptions,
  state: RoomState,
) {
  const historyToken =
    practice || solo ? undefined : roomToken(store, code, display, secret);
  const resultsHistory = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(historyToken ? { room: { code, token: historyToken } } : {}),
    signedIn: () => social.isSignedIn(),
    playerId: () => state.me,
    now: () => performance.now(),
  });
  const metricsScope = practice || solo ? crypto.randomUUID() : code;
  const observePlay = createPlayMetrics(analytics.track, () =>
    performance.now(),
  );
  function reportPlayAndHistory(
    frame: Frame<BirdsView>,
    settings: BirdsSettings,
  ) {
    observeConfirmedPlay(
      observePlay,
      frame,
      () => (solo ? frame : state.runtime.confirmedFrame?.()),
      (frame) =>
        birdsPlayFrame(frame, settings, {
          memberId: state.me,
          displayOnly: display,
          practice,
          solo,
          roomScope: metricsScope,
        }),
    );
    const confirmed = state.runtime.confirmedFrame?.();
    if (!display && !practice && confirmed)
      resultsHistory.observe(confirmed.history, confirmed.logTick);
  }
  return { historyToken, resultsHistory, reportPlayAndHistory };
}

export function room(
  code: string,
  display: boolean,
  practice = false,
  solo = false,
): void {
  let leave = () => {};
  const options = { code, display, practice, solo };
  const state: RoomState = {
    get me() {
      return me;
    },
    get host() {
      return host;
    },
    get view() {
      return view;
    },
    get currentFrame() {
      return currentFrame;
    },
    get runtime() {
      return runtime;
    },
    get battlefieldReady() {
      return battlefieldReady;
    },
  };
  const { historyToken, resultsHistory, reportPlayAndHistory } = roomHistory(
    options,
    state,
  );
  const elements = mountRoom(options, {
    command: (command) => runtime.command(command),
    leave: () => leave(),
    cancel: () => controls.cancel(),
    menuChanged(open) {
      if (open) controls.abandonInput();
      else if (
        !display &&
        !board.hidden &&
        !results.open &&
        !modalInput.blocked()
      )
        canvas.focus({ preventScroll: true });
    },
  });
  const { page, say, fail, board, canvas, results, playScreen, zoomLabel } =
    elements;
  const controls = new BattleControls(state, options, elements);
  const { gestures, reducedMotion, cancel } = controls;
  let me = "",
    host = false,
    view: WorldView | null = null,
    ready = false,
    battlefieldReady = false,
    stopped = false,
    frameId = 0;
  let currentFrame: Frame<BirdsView> | null = null;
  const arena = createArena(
    canvas,
    `${import.meta.env.BASE_URL}games/fuse-birds/art/v1`,
    reducedMotion,
  );
  arena.ready
    .then(() => {
      ready = true;
    })
    .catch((error) => {
      fail(roomFailure(error));
    });
  const modalInput = controls.connect();
  const screen = new RoomDisplay(state, options, elements, controls);
  function setCurrentFrame(frame: Frame<BirdsView>) {
    if (
      currentFrame?.matchId !== frame.matchId ||
      currentFrame?.world?.round !== frame.world?.round
    ) {
      screen.clearFeedback();
      controls.changeRound();
    }
    currentFrame = frame;
    host = frame.managerId === me;
    view = frame.world;
    page.dataset.phase = view?.phase ?? frame.stage;
    page.dataset.turn = String(view?.turn ?? 0);
    page.dataset.tick = String(frame.tick);
    page.dataset.match = view?.id ?? "";
    page.dataset.round = String(view?.round ?? 0);
  }

  const callbacks: Callbacks<BirdsView, Fact, BirdsSettings> = {
    ready(id, isHost) {
      me = id;
      host = isHost;
    },
    status(text) {
      const shown = roomFailure(text);
      if (shown === text) say(shown);
      else fail(shown);
    },
    kicked() {
      fail(
        "You were removed from this room. Leave to create or join another.",
        true,
      );
      cancel();
    },
    ended() {
      playScreen.destroy();
      fail(
        "Room connection ended. Retry to reconnect, or leave to start another room.",
        true,
      );
      cancel();
    },
    event(fact, matchId, round) {
      arena.emit(fact, `${matchId}:${round}`, performance.now());
      audio.play(fact, performance.now());
      screen.showShot(fact);
    },
    state(frame, settings) {
      const previousWorld = currentFrame?.world;
      setCurrentFrame(frame);
      const seated = frame.seats.some((s) => s.id === me && !s.watcher),
        inLobby = frame.stage === "lobby";
      reportPlayAndHistory(frame, settings);
      screen.showGameScreen(frame, { inLobby, seated });
      screen.showRoster(frame, inLobby);
      screen.showLobbyActions(frame, settings, inLobby);
      screen.showMatchResults(frame);
      if (!view) {
        cancel();
        return;
      }
      const player = controls.syncTurn(view, previousWorld);
      screen.showScorebar(view, player);
      screen.showTurnActions(view, player);
      screen.showTurnHint(view, player);
      screen.showMapOverlay(view);
    },
  };
  const runtime = openSession(options, callbacks, historyToken, () =>
    modalInput.blocked(),
  );
  const stop = () => {
    resultsHistory.dispose();
    stopped = true;
    cancel();
    modalInput.dispose();
    stopPlaytestInput();
    cancelAnimationFrame(frameId);
    runtime.stop();
    arena.destroy();
    audio.destroy();
  };
  leave = () => {
    resultsHistory.close(
      () => ({
        receipts: currentFrame?.history ?? [],
        confirmedTick: runtime.confirmedFrame?.()?.logTick ?? -1,
      }),
      () => {
        stop();
        location.href = endpoints.appUrl();
      },
    );
  };
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: stop,
    reload: () => location.reload(),
  });
  const stopPlaytestInput = controls.listen();
  function paint(now: number): void {
    if (stopped) return;
    controls.moveTurnCamera(now);
    if (ready && view && !board.hidden && view.phase !== "preparing")
      battlefieldReady = arena.paint(
        {
          world: view,
          camera: gestures.camera,
          shared: display,
          aim: controls.keyboardAim ?? gestures.aim,
        },
        now,
      );
    else battlefieldReady = false;
    canvas.dataset.ready = String(battlefieldReady);
    canvas.dataset.gesture = controls.keyboardAim
      ? "keyboard-aim"
      : gestures.mode;
    const zoomText = `${Math.round(gestures.camera.zoom * 100)}%`;
    if (zoomLabel.textContent !== zoomText) zoomLabel.textContent = zoomText;
    frameId = requestAnimationFrame(paint);
  }
  frameId = requestAnimationFrame(paint);
  runtime.start();
}
