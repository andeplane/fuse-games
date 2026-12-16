import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import type { FuseParticlesSettings } from "../game/index.js";
import { dueReports, sendReport } from "./reports.js";
import {
  type FuseParticlesRuntime,
  type FuseParticlesCallbacks,
} from "./runtime.js";
import type { Session } from "./session.js";
import { GAME, reportPlay, endpoints, social } from "./page.js";

type RoomSession = Extract<Session, { kind: "room" | "solo" }>;
type RoomFrame = Parameters<FuseParticlesCallbacks["state"]>[0];
function playSnapshot(
  confirmed: RoomFrame,
  me: string,
  display: boolean,
  solo: boolean,
  settings: FuseParticlesSettings,
) {
  return {
    matchId: confirmed.matchId,
    round: confirmed.round,
    roundActive: confirmed.phase === "running",
    roundEnded: confirmed.phase === "over",
    active: confirmed.phase === "running",
    ended: confirmed.phase === "over",
    seated: confirmed.players.some((seat) => seat.id === me) && !display,
    playerCount: confirmed.fighters.length || confirmed.players.length,
    botCount: (confirmed.fighters.length
      ? confirmed.fighters
      : confirmed.players
    ).filter((seat) => seat.bot).length,
    mode: solo ? "solo" : settings.display ? "shared" : "online",
  };
}
export function matchTracking(
  session: RoomSession,
  code: string,
  display: boolean,
  solo: boolean,
  runtime: () => FuseParticlesRuntime,
) {
  const sent = new Set<string>();

  function recordPlay(
    frame: RoomFrame,
    me: string,
    settings: FuseParticlesSettings,
  ) {
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => runtime().confirmedFrame(),
      (confirmed) => playSnapshot(confirmed, me, display, solo, settings),
    );
  }

  function reportResults(
    me: string,
    state: ReturnType<FuseParticlesRuntime["roomState"]>,
    confirmedTick: number,
  ) {
    if (!display && state && (session.kind === "room" || social.isSignedIn()))
      for (const report of dueReports(state, me, confirmedTick, sent)) {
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
  return { recordPlay, reportResults };
}
