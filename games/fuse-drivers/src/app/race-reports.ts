import { createOffroadAudio } from "./offroad-audio.js";
import type { MountedArena } from "./arena/index.js";
import { createReportDispatcher, sendReport } from "./reports.js";
import type { GameRoom } from "./driving-room.js";
import { audio, social, endpoints, GAME } from "./page-services.js";

export function createRaceReports(game: GameRoom) {
  let arena: MountedArena | undefined;
  const raceAudio = createOffroadAudio(audio);
  let stopped = false;
  const reports = createReportDispatcher({
    now: () => performance.now(),
    send: (report) =>
      game.access.session.kind === "room" || social.isSignedIn()
        ? sendReport(
            endpoints.apiUrl(
              `/api/games/${GAME}/${game.access.session.kind === "room" ? `rooms/${game.access.code}` : "me"}/${report.path}`,
            ),
            report,
            {
              fetch: social.reportFetch,
              ...(game.access.session.kind === "room"
                ? { roomToken: game.access.session.token }
                : {}),
            },
          )
        : Promise.resolve(true),
  });
  return {
    get arena() {
      return arena;
    },
    set arena(value: typeof arena) {
      arena = value;
    },
    raceAudio,
    reports,
    get stopped() {
      return stopped;
    },
    set stopped(value: typeof stopped) {
      stopped = value;
    },
  };
}
