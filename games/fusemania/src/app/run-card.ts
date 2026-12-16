import { button, el } from "fuse-ui";
import { MAX_OFFSET_MS } from "./prefs.js";
import {
  createHitCollector,
  loadHistory,
  measureBias,
  proposalText,
  propose,
  remember as rememberRun,
  saveHistory,
  type Proposal,
} from "./timing-bias.js";
import { runStats, statLines, type RunLog } from "./run-log.js";
import { drawTimingGraph } from "./timing-graph.js";
import { store, audio, prefs, setText, updatePrefs } from "./page-services.js";

export function createReportCard() {
  const cardReport = el("div", "", "fm-report"),
    cardCounts = el("dl", "", "fm-counts"),
    cardGraph = el("div", "", "fm-report-graph"),
    graph = el("canvas", "", "fm-graph"),
    graphStats = el("dl", "", "fm-graph-stats"),
    cardTiming = el("section", "", "fm-card-timing"),
    timingText = el("p", ""),
    timingApply = button("APPLY", "fui-button-primary fm-timing-apply"),
    timingSkip = button("NO THANKS", "fui-button fm-timing-skip");
  graph.setAttribute("role", "img");
  cardGraph.append(graph, graphStats, cardTiming);
  cardGraph.hidden = true;
  cardReport.append(cardCounts, cardGraph);
  timingText.setAttribute("role", "status");
  cardTiming.append(timingText, timingApply, timingSkip);
  cardTiming.hidden = true;
  return {
    cardReport,
    cardCounts,
    cardGraph,
    graph,
    graphStats,
    cardTiming,
    timingText,
    timingApply,
    timingSkip,
  };
}
export type ReportCard = ReturnType<typeof createReportCard>;
export function resultTiming({
  cardTiming,
  timingText,
  timingApply,
  timingSkip,
}: ReportCard) {
  const collector = createHitCollector();
  /** What the result offers, and what it says once answered. */
  let timingOffer: Extract<Proposal, { kind: "apply" }> | undefined,
    timingNote = "";
  const showTiming = () => {
    setText(timingText, timingNote);
    cardTiming.hidden = timingNote === "";
    timingApply.hidden = timingSkip.hidden = !timingOffer;
  };
  /** The song is over: measure the run, remember it, and offer a new input offset when the bias is clear. */
  const judgeTiming = (song: string) => {
    timingOffer = undefined;
    timingNote = "";
    const bias = measureBias(collector.hits());
    collector.reset();
    if (bias.verdict === "clear") {
      const run = {
        song,
        estimateMs: prefs.offsetMs + bias.biasMs,
        used: bias.used,
        at: Date.now(),
        // The audio offset is part of the device as the run heard it: a changed one starts the comparison over.
        deviceMs: (audio.clock()?.latency() ?? 0) * 1000 + prefs.audioMs,
      };
      const history = loadHistory(store);
      const proposal = propose(run, history, prefs.offsetMs, MAX_OFFSET_MS);
      saveHistory(store, rememberRun(history, run));
      timingNote = proposalText(proposal, bias.used);
      if (proposal.kind === "apply") timingOffer = proposal;
    }
    showTiming();
  };
  timingApply.onclick = () => {
    if (!timingOffer) return;
    const ms = timingOffer.offsetMs;
    updatePrefs({ ...prefs, offsetMs: ms });
    timingOffer = undefined;
    timingNote = `Input offset set to ${ms > 0 ? "+" : ms < 0 ? "−" : ""}${Math.abs(ms)} ms. Settings has it if you want it back.`;
    showTiming();
  };
  timingSkip.onclick = () => {
    timingOffer = undefined;
    timingNote = "";
    showTiming();
  };
  return {
    collector,
    judgeTiming,
    clearTiming() {
      if (!timingOffer && !timingNote) return;
      timingOffer = undefined;
      timingNote = "";
      showTiming();
    },
  };
}
export function reportGraph({
  cardGraph,
  cardReport,
  graph,
  graphStats,
}: ReportCard) {
  /** The finished run on the result, and whether the song that just ended still has to be read into it. */
  let report: RunLog | undefined,
    reportEnd = 0;
  const drawGraph = () => {
    drawTiming(graph, report, reportEnd);
  };
  const showReport = (log: RunLog | undefined, endMs: number) => {
    report = log && (log.steps.length || log.misses.length) ? log : undefined;
    reportEnd = endMs;
    cardGraph.hidden = !report;
    cardReport.classList.toggle("fm-report-graphed", !!report);
    if (!report) return;
    const stats = runStats(report.steps);
    graphStats.replaceChildren(
      ...statLines(stats).flatMap(([label, value]) => [
        el("dt", label),
        el("dd", value),
      ]),
    );
    graph.setAttribute(
      "aria-label",
      stats.hits
        ? `Timing of ${stats.hits} steps: mean ${stats.meanMs.toFixed(1)} ms, standard deviation ${stats.spreadMs.toFixed(1)} ms, ${report.misses.length} misses`
        : `${report.misses.length} misses`,
    );
    drawGraph();
  };
  return {
    drawGraph,
    showReport,
    clearGraph() {
      if (report) showReport(undefined, 0);
    },
  };
}

function drawTiming(
  graph: HTMLCanvasElement,
  report: RunLog | undefined,
  reportEnd: number,
) {
  const width = graph.clientWidth,
    height = graph.clientHeight;
  if (!report || !width || !height) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  graph.width = Math.round(width * scale);
  graph.height = Math.round(height * scale);
  const context = graph.getContext("2d");
  if (!context) return;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  drawTimingGraph(context, width, height, report, {
    endMs: reportEnd,
    font: getComputedStyle(graph).fontFamily,
  });
}
