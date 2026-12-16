import { requestedRoomSlot } from "fuse-ui";
import { createResultsHistory } from "fuse-ui/results-history";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { type Settings, type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import type { FusemaniaRuntime } from "../online/runtime.js";
import { LIBRARY } from "../songs.js";
import { type Model } from "./presenter.js";
import { historyReceipts } from "../online/result.js";
import type { RankedRun } from "./ranked-run.js";
import { createRoomScores } from "./room-scores.js";
import { fusemaniaPlayFrame } from "./play-metrics.js";
import {
  GAME,
  analytics,
  reportPlay,
  endpoints,
  social,
  store,
  names,
} from "./page-services.js";
import { CUSTOM, bestKey } from "./song-catalog.js";
import { type Room } from "./room-connection.js";

export function roomHistory(
  { session, solo, library, code, display, viewer, party }: Room,
  runtime: () => FusemaniaRuntime,
  rankedRun: RankedRun,
  refreshRankedStatus: () => void,
) {
  const history = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => (display ? "" : runtime().self),
    now: () => performance.now(),
  });
  const historySnapshot = () => {
    const state = runtime().roomState();
    return {
      receipts:
        !party && !display && state && library === LIBRARY
          ? historyReceipts(library, state)
          : [],
      confirmedTick: runtime().confirmedFrame()?.logTick ?? -1,
    };
  };
  const observeScores = createRoomScores({
    store,
    viewer,
    bundledLibrary: library === LIBRARY,
    bestKey: (song, chart) =>
      party ? undefined : bestKey(library, song, chart),
    progress: () => {
      const state = runtime().roomState();
      const decided = state?.decided?.clock;
      return {
        epoch: state?.epoch,
        confirmed:
          solo ||
          (decided !== undefined && decided <= runtime().confirmedTick()),
      };
    },
    observeRanked(observation) {
      if (party) return;
      rankedRun.observe(observation);
      refreshRankedStatus();
    },
    songFinished: (properties) => analytics.track("Song Finished", properties),
  });
  return { history, historySnapshot, observeScores };
}
export function observeSong(
  frame: View,
  roomSettings: Settings,
  { solo, viewer }: Room,
  runtime: FusemaniaRuntime,
) {
  const mode = solo ? "solo" : roomSettings.display ? "shared" : "online";
  observeConfirmedPlay(
    reportPlay,
    frame,
    () => runtime.confirmedFrame(),
    (frame) => ({
      ...fusemaniaPlayFrame(frame, {
        self: viewer.display ? "" : viewer.me,
        mode,
      }),
      context: frame.world
        ? {
            song: frame.world.song === CUSTOM ? "custom" : frame.world.song,
            chart:
              frame.world.players.find((player) => player.id === viewer.me)
                ?.chart ?? null,
          }
        : undefined,
    }),
  );
  return mode;
}
export function chooseSeat({ solo, choice }: Room, form: HTMLFormElement) {
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false,
    pickSent = false;
  return (next: Model, runtime: FusemaniaRuntime) => {
    // The host is seated like anyone else who has a name: opening a room is taking its first seat.
    if (next.askName && remembered && !joinSent) {
      joinSent = true;
      runtime.command({
        type: "join",
        slot: requestedRoomSlot(form),
        name: remembered,
      });
    }
    if (next.seated) joinSent = false;
    // A seat starts on the chart this device played last.
    if (next.seated && !pickSent && !solo) {
      pickSent = true;
      if (next.chart !== choice.chart) runtime.pick(choice.chart);
    }
  };
}
