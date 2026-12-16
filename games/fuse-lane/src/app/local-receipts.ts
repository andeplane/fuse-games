import { localReports, sendReport } from "./reports.js";
import type { LocalSession } from "./local-session.js";
import { social, endpoints, GAME } from "./page-services.js";

export function createLocalReceipts(game: LocalSession) {
  const sent = new Set<string>();
  const reportLocal = () => {
    for (const report of localReports(
      game.match.room,
      game.match.humans,
      social.isSignedIn(),
      sent,
    )) {
      sent.add(report.key);
      void sendReport(
        endpoints.apiUrl(`/api/games/${GAME}/me/${report.path}`),
        report,
        { fetch: social.reportFetch },
      );
    }
  };
  return { reportLocal };
}
