import { createResultsHistory } from "fuse-ui/results-history";
import {
  PeerTransport,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { type Frame, MAX_PACKET_BYTES, uuid } from "fuse-netcode";
import { el } from "fuse-ui";
import { GraveyardRuntime } from "../online/runtime.js";
import type { View } from "../online/game.js";
import { readShiftHistory } from "./history.js";
import { sessionFor, roomFailure } from "./session.js";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { partyResult } from "./party.js";
import { buildRoom } from "./room-ui.js";
import { RoomDisplay } from "./room-display.js";
import { startDrawing } from "./picture.js";
import type { Page } from "./page.js";

function observeShift(
  { party, liveRoom, observePlay }: Page,
  { solo, display }: { solo: boolean; display: boolean },
  role: { shared: boolean },
  history: ReturnType<typeof createResultsHistory>,
) {
  function syncHistory() {
    if (party && liveRoom.runtime)
      party.tick(
        liveRoom.runtime,
        partyResult(liveRoom.runtime.confirmedFrame()),
      );
    else if (!party && !display) {
      const snapshot = readShiftHistory(liveRoom.runtime);
      history.observe(snapshot.receipts, snapshot.confirmedTick);
    }
  }

  function recordPlay(frame: Frame<View>) {
    observeConfirmedPlay(
      observePlay,
      frame,
      () => liveRoom.runtime?.confirmedFrame(),
      (frame) => {
        const players = frame.seats.filter((s) => !s.watcher);
        return {
          matchId: frame.matchId,
          roundActive: frame.stage === "running",
          roundEnded: frame.stage === "over",
          active: frame.stage === "running",
          ended: frame.stage === "over",
          playerCount: players.length,
          botCount: players.filter((s) => s.bot).length,
          seated: players.some((seat) => seat.id === liveRoom.self),
          mode: solo ? "solo" : role.shared ? "shared" : "online",
        };
      },
    );
  }

  return { syncHistory, recordPlay };
}

export function room(page: Page) {
  const {
    GAME,
    app,
    store,
    names,
    assignment,
    party,
    social,
    endpoints,
    audio,
    liveRoom,
    url,
    header,
  } = page;
  const session = sessionFor(
    location.search,
    store,
    GAME,
    validRoomCode,
    () => uuid().replaceAll("-", "") + uuid().replaceAll("-", ""),
  );
  if (session.kind === "invalid" || session.kind === "landing") {
    app.append(header(), el("p", "Invalid room code. Return to the menu."));
    return;
  }
  const solo = session.kind === "solo",
    code = session.kind === "room" ? session.code : "SOLO",
    display = session.kind === "room" && session.role === "display";
  const history = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code: session.code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => liveRoom.self,
    now: () => performance.now(),
  });
  const leave = () => {
    if (party) return;
    const leavingRuntime = liveRoom.runtime;
    history.close(
      () => readShiftHistory(leavingRuntime),
      () => {
        leavingRuntime?.stop();
        audio.stop();
        location.href = url();
      },
    );
  };

  const opts = { solo, code, display };
  const role = { host: solo, shared: false };
  const ui = buildRoom(page, opts, leave);
  const { admission, say, c, controls } = ui;
  const { clear, playScreen, modalInput, stopPlaytestInput } = controls;
  const screen = new RoomDisplay(page, opts, ui, role);
  const { syncHistory, recordPlay } = observeShift(page, opts, role, history);
  liveRoom.runtime = new GraveyardRuntime(
    code,
    {
      display:
        assignment?.shared ??
        (!solo &&
          session.kind === "room" &&
          session.role === "host" &&
          store.getItem(names.shared) === "1"),
    },
    {
      state(frame, settings) {
        liveRoom.latest = frame;
        role.host = solo || frame.managerId === liveRoom.self;
        role.shared = settings.display;
        liveRoom.runtime?.flush();
        syncHistory();
        const mine = frame.seats.find(
          (s) => s.id === liveRoom.self && !s.watcher,
        );
        ui.rememberSeat(frame.stage === "lobby" ? mine : undefined);
        recordPlay(frame);
        screen.showRoomScreen(frame, mine);
        screen.showController(frame, mine);
        screen.updateMenu(frame, mine);
        screen.showResults(frame, mine);
        if (!party && !display && !role.host) admission.observe(!!mine);
        screen.showRoster(frame);
        const w = frame.world;
        if (!w) return;
        screen.showScores(frame, w);
        const me = screen.showHunter(w, mine);
        screen.playSounds(w, me);
      },
      event() {},
      status: (s) => {
        const shown = roomFailure(s);
        say(shown, shown === s ? "info" : "error");
      },
      ready(id, isHost) {
        liveRoom.self = id;
        role.host = isHost;
      },
      ended() {
        if (party) return party.error("The Graveyard Shift room closed.");
        playScreen.destroy();
        say(
          "Room ended. Return to the menu to create a new shift.",
          "error",
          true,
        );
      },
    },
    session.kind === "room"
      ? {
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (events) =>
                new PeerTransport(code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: display,
        }
      : { humanName: social.playerName(store.getItem(names.name)) ?? "Hunter" },
  );
  installRoomLifecycle(window, {
    stop: () => {
      clear();
      liveRoom.runtime?.stop();
    },
    destroy: () => {
      history.dispose();
      modalInput.dispose();
      stopPlaytestInput();
      liveRoom.alive = false;
      audio.stop();
    },
    reload: () => location.reload(),
  });
  liveRoom.runtime.start();
  startDrawing(page, c, playScreen);
}
