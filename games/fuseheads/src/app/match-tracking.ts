import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { dueReports, sendReport } from "./reports.js";
import { type FuseheadsRuntime, type FuseheadsCallbacks } from "./runtime.js";
import { GAME, reportPlay, endpoints, social, store, saveKey } from "./page.js";
import { type RoomSession, type Viewer } from "./room-session.js";

type RoomFrame = Parameters<FuseheadsCallbacks["state"]>[0];
function playSnapshot(
  frame: RoomFrame,
  viewer: Viewer,
  display: boolean,
  resume: RoomSession["resume"],
  resumedMatchId: string | undefined,
) {
  return {
    matchId: frame.matchId,
    roundActive: frame.phase === "running",
    roundEnded: frame.phase === "between" || frame.phase === "over",
    active: frame.phase === "running",
    ended: frame.phase === "over",
    round:
      resume && frame.matchId === resumedMatchId
        ? frame.round - resume.nextLevel + 1
        : frame.round,
    roundKey: frame.round,
    playerCount: frame.players.filter(
      (seat) => seat.participating && seat.connected,
    ).length,
    botCount: frame.players.filter((seat) => seat.bot).length,
    seated: frame.players.some(
      (seat) =>
        seat.id === viewer.me &&
        seat.connected &&
        (frame.phase === "lobby" || seat.participating),
    ),
    mode: viewer.solo ? "solo" : display ? "shared" : "online",
  };
}
export function trackMatch(
  { resume, code, role, session, localPair }: RoomSession,
  viewer: Viewer,
  runtime: () => FuseheadsRuntime,
) {
  const { solo } = viewer;
  const sent = new Set<string>();
  let lastSave = "";
  let resumedMatchId: string | undefined;
  function recordPlay(
    frame: RoomFrame,
    settings: Parameters<FuseheadsCallbacks["state"]>[1],
  ) {
    if (resume && resumedMatchId === undefined && frame.phase === "running") {
      resumedMatchId = frame.matchId;
    }
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => runtime().confirmedFrame(),
      (frame) =>
        playSnapshot(frame, viewer, settings.display, resume, resumedMatchId),
    );
  }
  function saveProgress(frame: RoomFrame) {
    if (!solo || frame.phase !== "between") return;
    const saved = runtime().savePoint();
    if (!saved) return;
    const encoded = JSON.stringify(saved);
    if (encoded === lastSave) return;
    store.setItem(saveKey, encoded);
    lastSave = encoded;
  }
  function reportResults(state: ReturnType<FuseheadsRuntime["roomState"]>) {
    if (
      role !== "display" &&
      !localPair &&
      state &&
      (session.kind === "room" || social.isSignedIn())
    )
      for (const report of dueReports(
        state,
        viewer.me,
        runtime().confirmedTick(),
        sent,
      )) {
        sent.add(report.key);
        void sendReport(
          endpoints.apiUrl(
            `/api/games/${GAME}/${session.kind === "room" ? `rooms/${code}` : "me"}/${report.path}`,
          ),
          report,
          {
            fetch: social.reportFetch,
            ...(session.kind === "room" ? { roomToken: session.token } : {}),
          },
        );
      }
  }
  return { recordPlay, saveProgress, reportResults };
}
