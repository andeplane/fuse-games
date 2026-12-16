import { resultBar, resultReport } from "./result-report.js";
import { TEAM_COLORS } from "./room-model.js";
import type { PageModel } from "./presenter.js";
import { button, createLiveResults, createResultsScreen, el } from "fuse-ui";
import type { GameRoom } from "./room.js";
import { withFlags, endpoints, party, social } from "./page-services.js";

export function createArenaPanels(game: GameRoom) {
  // Arena: the renderer's canvas, the set's score, the banner between games, and the touch controls.
  const arena = el("section", "", "kf-arena"),
    scoreLine = el("p", "", "kf-score"),
    stage = el("div", "", "kf-stage"),
    canvasHost = el("div", "", "kf-canvas"),
    banner = el("div", "", "kf-banner"),
    bannerTitle = el("strong"),
    bannerDetail = el("span"),
    seatLine = el("p", "", "kf-seat-line"),
    touchRow = el("div", "", "kf-touch"),
    stick = el("div", "", "kf-stick"),
    knob = el("i", "", "kf-knob"),
    flap = button("FLAP", "kf-flap"),
    strike = button("ATTACK", "kf-strike");
  strike.hidden = true;
  banner.append(bannerTitle, bannerDetail);
  banner.setAttribute("role", "status");
  stick.append(knob);
  stick.setAttribute("aria-label", "Move: slide left, right or down");
  const buttons = el("div", "", "kf-buttons");
  buttons.append(strike, flap);
  touchRow.append(stick, buttons);
  const lessonBar = el("div", "", "kf-lesson"),
    lessonText = el("p", "", "kf-lesson-text"),
    lessonActions = el("div", "", "kf-lesson-actions");
  lessonBar.append(lessonText, lessonActions);
  lessonBar.setAttribute("role", "status");
  lessonBar.hidden = !game.access.lesson;
  stage.append(canvasHost, banner, game.menu.card);

  // The result of a set: the shared results screen over the page.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => {
      game.network.runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    },
    backText: "Leave",
    onAction: (id) =>
      game.network.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  // The lesson's step goes under the arena, out of the play field.
  arena.append(scoreLine, stage, lessonBar, seatLine, touchRow);
  function showMatchResults(next: PageModel) {
    // Result.
    // A lesson ends on its own bar under the arena (the time, the next lesson): the screen would cover it.
    const result = party || game.access.lesson ? undefined : next.result;
    liveResults.render(result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (team) => TEAM_COLORS[team === 1 ? 1 : 0],
          friend,
        }),
      bar: resultBar,
    });
  }

  return {
    element: arena,
    results,
    canvasHost,
    stick,
    knob,
    flap,
    strike,
    touchRow,
    scoreLine,
    banner,
    bannerTitle,
    bannerDetail,
    seatLine,
    showMatchResults,
    lessonText,
    lessonActions,
    lessonBar,
  };
}
