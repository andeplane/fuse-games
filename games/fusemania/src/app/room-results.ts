import { type createResultsScreen, el } from "fuse-ui";
import { slotColor } from "../render/palette.js";
import { type Model } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import { social, setText } from "./page-services.js";
import { type ReportCard } from "./run-card.js";

const STEP_JUDGMENTS = 6;
interface ResultParts {
  results: ReturnType<typeof createResultsScreen>;
  controllerResult: HTMLElement;
  controllerRematch: HTMLElement;
  controllerLobby: HTMLElement;
  rankedStatus: HTMLElement;
  rankedRetry: HTMLElement;
  card: ReportCard;
  drawGraph(): void;
}
function showJudgmentBars(
  cardCounts: HTMLElement,
  result: NonNullable<Model["result"]>,
) {
  const counts = JSON.stringify(result.counts);
  if (cardCounts.dataset.counts !== counts) {
    cardCounts.dataset.counts = counts;
    // The six judgments share one scale: each bar is its share of the steps.
    const steps = result.counts
      .slice(0, STEP_JUDGMENTS)
      .reduce((sum, [, value]) => sum + (Number(value) || 0), 0);
    cardCounts.replaceChildren(
      ...result.counts.map(([label, value], index) => {
        const row = el("div", "", "fm-count-row"),
          bar = el("i", "", "fm-count-bar"),
          kind = `fm-count-${label.toLowerCase().split(" ")[0]}`;
        // A judgment's bar is its share of the steps; the holds' bar is how many were kept.
        const [kept = 0, all = 0] = value.split(" / ").map(Number);
        const total = index < STEP_JUDGMENTS ? steps : all;
        const share = total ? kept / total : 0;
        bar.style.setProperty("--share", share.toFixed(4));
        bar.classList.add(kind);
        row.append(el("dt", label, kind), bar, el("dd", value));
        return row;
      }),
    );
  }
  cardCounts.hidden = !result.counts.length;
}
function mountReport(
  parts: ResultParts,
  result: NonNullable<Model["result"]>,
  first: boolean,
) {
  const {
    results,
    rankedStatus,
    rankedRetry,
    card: { cardReport },
    drawGraph,
  } = parts;
  // The friend buttons are part of what is shown: an account that turns up after the song gets its button.
  const friend = (id: string) => {
    const publicId = social.friends.publicIdOfMember(id);
    return publicId ? social.friends.friendButton(publicId) : undefined;
  };
  const scroll = results.body.scrollTop;
  results.show(
    resultReport(result, {
      color: slotColor,
      friend,
      run: result.own ? [rankedStatus, rankedRetry, cardReport] : [],
    }),
  );
  if (!first) results.body.scrollTop = scroll;
  // The graph's canvas has a size only now that it is on the page.
  drawGraph();
  results.update(resultBar(result));
  // The main button takes the focus, so Enter and the arrows work without a click.
  if (first)
    results.actions
      .querySelector<HTMLButtonElement>("button.is-primary")
      ?.focus();
}
export function resultUpdates(parts: ResultParts) {
  const {
    results,
    controllerResult,
    controllerRematch,
    controllerLobby,
    card: { cardCounts },
  } = parts;
  /** What the results screen last showed: it is rebuilt only when the result itself changed. */
  let shownResult = "";
  function showReport(result: NonNullable<Model["result"]>) {
    showJudgmentBars(cardCounts, result);
    // The bar's own fields change while the result is read (who waits for what): they do not rebuild the report.
    const shown = JSON.stringify([
      { ...result, waiting: "", host: false, primary: null, secondary: null },
      result.rows.map((row) => social.friends.publicIdOfMember(row.id)),
    ]);
    if (shown === shownResult) {
      results.update(resultBar(result));
      return;
    }
    const first = !shownResult;
    shownResult = shown;
    mountReport(parts, result, first);
  }
  return function showSongResults(next: Model, inParty: boolean) {
    // Party owns the standings and the next song.
    const result = inParty ? undefined : next.result;
    controllerResult.hidden = !result?.host;
    if (!result || next.screen === "controller") {
      if (results.open) results.hide();
      shownResult = "";
    } else {
      showReport(result);
      setText(controllerRematch, result.primary.text);
      controllerLobby.hidden = !result.secondary;
      if (result.secondary) setText(controllerLobby, result.secondary.text);
    }
  };
}
