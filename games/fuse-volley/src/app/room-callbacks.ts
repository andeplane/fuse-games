import { requestedRoomSlot } from "fuse-ui";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { partyResult } from "./party.js";
import { seatName } from "../online/names.js";
import type { FuseVolleyCallbacks } from "../online/runtime.js";
import { autopilotBits } from "./controls.js";
import {
  createPointWatch,
  matchOutcome,
  present,
  type Viewer,
} from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { NOT_OPEN, roomFailure } from "fuse-ui/room-session";
import type { Page } from "./page.js";
import type { ActiveSession, RoomContext } from "./room-context.js";
import type { RoomScreens } from "./room-screen.js";
import { render } from "./room-view.js";
import type { View, Settings } from "../online/game.js";

function trackPlay({ analytics, reportPlay }: Page, viewer: Viewer) {
  const points = createPointWatch();
  const { solo } = viewer;
  return function record(
    frame: View,
    roomSettings: Settings,
    confirmed: View | undefined,
    outcome: View | null,
  ) {
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => confirmed,
      (frame) => {
        const players =
          frame.stage === "lobby"
            ? frame.seats.filter((seat) => !seat.watcher)
            : frame.roster;
        return {
          matchId: frame.matchId,
          roundActive: frame.world?.phase === "rally",
          roundEnded: frame.stage === "over",
          active: frame.stage === "running",
          ended: frame.stage === "over",
          playerCount: players.length,
          botCount: players.filter((player) => player.bot).length,
          seated: players.some((player) => player.id === viewer.me),
          mode: solo ? "solo" : roomSettings.display ? "shared" : "online",
        };
      },
    );
    if (outcome)
      for (const point of points(outcome, viewer.me))
        analytics.track("Point Scored", { ...point });
  };
}

export function createCallbacks(
  page: Page,
  context: RoomContext,
  ui: RoomScreens,
  session: ActiveSession,
  resize: () => void,
): FuseVolleyCallbacks {
  const { social, party, store, names, endpoints, GAME, autopilot } = page;
  const { readRuntime, viewer, code, state: current } = context;
  const { display, solo } = viewer;
  const {
    nameEntry,
    controls,
    say,
    guide,
    playScreen,
    connecting,
    lobby,
    stage,
    controller,
    closed,
  } = ui;
  const presentation = { context, ui, resize, social, party: !!party };
  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display,
    scope:
      session.kind === "room"
        ? { kind: "room", code, token: session.token }
        : { kind: "solo", signedIn: () => social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => readRuntime().self,
    confirmedTick: () => readRuntime().confirmedTick(),
  });
  const record = trackPlay(page, viewer);
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  return {
    state(frame, roomSettings) {
      const confirmed = readRuntime().confirmedFrame();
      const outcome = matchOutcome(frame, confirmed, solo);
      current.outcome = outcome;
      record(frame, roomSettings, confirmed, outcome);
      current.settings = roomSettings;
      const next = present(frame, viewer, outcome);
      // The host is seated like anyone else who has a name: opening a room is taking its first seat.
      if (!party && next.askName && remembered && !joinSent) {
        joinSent = true;
        readRuntime().command({
          type: "join",
          slot: requestedRoomSlot(nameEntry.form),
          name: remembered,
        });
      }
      if (next.seated) joinSent = false;
      render(presentation, next, frame);
      const state = readRuntime().roomState();
      if (autopilot)
        controls.hold("autopilot", autopilotBits(state, viewer.me));
      readRuntime().flush();
      if (party) party.tick(readRuntime(), partyResult(confirmed));
      else reportReceipts(state);
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      viewer.me = id;
      viewer.host = host;
    },
    kicked() {
      party?.error("The host removed you from the room");
      say("The host removed you from the room", "error");
    },
    ended() {
      if (guide.dialog.open) guide.dialog.close();
      if (party) return party.error("The Fuse Volley room closed.");
      say("Room ended", "error");
      current.over = true;
      controls.clear();
      playScreen.destroy();
      for (const part of [connecting, nameEntry.form, lobby, stage, controller])
        part.hidden = true;
      closed.hidden = false;
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
            say(NOT_OPEN, "error");
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
}
