import type { createLiveResults } from "fuse-ui";
import { createResultsHistory } from "fuse-ui/results-history";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import type { Frame } from "fuse-netcode";
import type { WorldView } from "../engine/index.js";
import type { View } from "../online/game.js";
import type { FrontRuntime } from "../online/runtime.js";
import type { Hud } from "./hud.js";
import type { SlotView } from "./model.js";
import { GAME_ID } from "./session.js";
import { frontPlayFrame } from "./play-metrics.js";
import { matchResult, resultBar, resultReport } from "./result-report.js";
import { scoreOf } from "./scoreboard.js";
import { reportPlay, social, endpoints, teamColor } from "./page.js";

interface MatchOptions {
  runtime: FrontRuntime;
  code: string;
  token: string | undefined;
  online: boolean;
  display: boolean;
  liveResults: ReturnType<typeof createLiveResults>;
  hud: Hud;
}

/** Record only confirmed play and keep the decision clock fixed while the result remains open. */
export function trackMatch({
  runtime,
  code,
  token,
  online,
  display,
  liveResults,
  hud,
}: MatchOptions) {
  /** The match clock when the match was decided, so a clock that runs on does not rebuild the report. */
  let decided = { matchId: "", time: "" };
  const resultsHistory = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME_ID,
    ...(token ? { room: { code, token } } : {}),
    signedIn: () => social.isSignedIn(),
    playerId: () => runtime.self,
    now: () => performance.now(),
  });
  function recordPlay(view: Frame<View>) {
    observeConfirmedPlay(
      reportPlay,
      view,
      () => runtime.confirmedFrame(),
      (view) => frontPlayFrame(view, runtime.self, display, online),
    );
    const confirmed = runtime.confirmedFrame();
    if (!display && confirmed)
      resultsHistory.observe(confirmed.history, confirmed.logTick);
  }

  function finish(
    view: Frame<View>,
    world: WorldView,
    slot: number,
    slots: readonly SlotView[],
  ) {
    if (decided.matchId !== view.matchId)
      decided = { matchId: view.matchId, time: hud.state.time };
    const { red, neutral, blue } = hud.state;
    const result = matchResult(
      scoreOf(world, slots, (seat) => hud.feed.tally(seat)),
      slots,
      {
        winner: view.winner,
        seat: slot,
        time: decided.time,
        sectors: { red, neutral, blue },
        seats: view.seats.filter((seat) => !seat.watcher),
        host: runtime.creator || runtime.solo,
      },
    );
    liveResults.render(result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, { color: teamColor, friend }),
      bar: resultBar,
    });
  }

  return { resultsHistory, recordPlay, finish };
}
