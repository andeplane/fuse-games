import { createDialog } from "fuse-ui";
import type { BattleState } from "../game/simulation.js";
import {
  clock,
  color,
  number,
  STRATEGIES,
  type Chart,
  isProfile,
  series,
} from "./chart-data.js";
import { drawChart } from "./chart-plot.js";
import "./charts.css";

function chartReadout(
  active: Chart,
  samples: BattleState["samples"],
  cursor: number,
  names: readonly string[],
  readout: HTMLElement,
  range: HTMLInputElement,
) {
  if (isProfile(active)) return;
  const labels = [
    clock(samples[cursor]?.timeSec ?? 0),
    ...(active.values[cursor] ?? []).map(
      (value, i) =>
        `${names[i] ?? `Player ${i + 1}`}: ${value === null ? "—" : number.format(value)}`,
    ),
  ];
  readout.replaceChildren(
    ...labels.map((label, i) => {
      const span = document.createElement("span");
      span.textContent = label;
      if (i) span.style.color = color(i - 1);
      return span;
    }),
  );
  range.value = String(cursor);
  range.setAttribute("aria-valuetext", labels.join(", "));
}
function describeChart(
  chart: Chart,
  note: HTMLElement,
  range: HTMLInputElement,
  readout: HTMLElement,
  profileValues: HTMLElement,
) {
  note.textContent = isProfile(chart)
    ? "Relative affinity by strategy"
    : [chart.unit, chart.note].filter(Boolean).join(" · ");
  range.hidden = isProfile(chart);
  readout.hidden = isProfile(chart);
  profileValues.hidden = !isProfile(chart);
  profileValues.replaceChildren();
  if (isProfile(chart))
    chart.affinity.forEach((v, i) => {
      const li = document.createElement("li");
      li.textContent = `${STRATEGIES[i]} ${number.format(v)}%`;
      profileValues.append(li);
    });
}

function chartLegend(players: number, names: readonly string[]) {
  const legend = document.createElement("div");
  legend.className = "particle-chart-legend";
  for (let i = 0; i < players; i++) {
    const item = document.createElement("span");
    item.style.color = color(i);
    item.textContent = names[i] ?? `Player ${i + 1}`;
    legend.append(item);
  }

  return legend;
}

/** Build charts from the recorded match samples, never from preview data. */
export function createBattleCharts(
  battle: BattleState,
  names: readonly string[],
): HTMLElement {
  const root = document.createElement("section");
  root.className = "particle-charts";
  const samples = battle.samples;
  const firstSample = samples[0];
  if (!firstSample) {
    root.textContent = "No match timeline is available.";
    return root;
  }
  const players = Math.min(4, firstSample.players.length);
  const { timeline, upgrades, profiles } = series(battle, players, names);
  const cards: { canvas: HTMLCanvasElement; chart: Chart }[] = [];
  const shell = createDialog({ title: "Match chart" });
  shell.dialog.classList.add("particle-chart-dialog");
  root.append(shell.dialog);
  let cursor = samples.length - 1;
  let active: Chart | undefined;
  let origin: HTMLButtonElement | undefined;
  let keyboard = false;
  const canvas = document.createElement("canvas");
  canvas.className = "particle-chart-detail-plot";
  const note = document.createElement("p");
  const readout = document.createElement("div");
  readout.className = "particle-chart-readout";
  const range = document.createElement("input");
  range.type = "range";
  range.min = "0";
  range.max = String(samples.length - 1);
  range.setAttribute("aria-label", "Match time");
  const profileValues = document.createElement("ul");
  root.append(chartLegend(players, names));
  function open(chart: Chart, button: HTMLButtonElement, event: MouseEvent) {
    active = chart;
    origin = button;
    keyboard = event.detail === 0;
    describeChart(chart, note, range, readout, profileValues);
    shell.show({
      title: chart.name,
      content: [note, canvas, range, readout, profileValues],
    });
    update();
  }
  const addSection = (title: string, charts: Chart[], profile = false) => {
    const heading = document.createElement("h3");
    heading.textContent = title;
    root.append(heading);
    const grid = document.createElement("div");
    grid.className = `particle-chart-grid${profile ? " particle-chart-profiles" : ""}`;
    for (const chart of charts) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "particle-chart-tile";
      button.setAttribute("aria-label", `Enlarge ${chart.name}`);
      const label = document.createElement("span");
      label.textContent = chart.name;
      const hint = document.createElement("small");
      hint.textContent = "Enlarge";
      const plot = document.createElement("canvas");
      plot.setAttribute("aria-hidden", "true");
      button.append(label, hint, plot);
      grid.append(button);
      cards.push({ canvas: plot, chart });
      button.addEventListener("click", (event) => open(chart, button, event));
    }
    root.append(grid);
  };
  addSection("Match timeline", timeline);
  addSection("Upgrades", upgrades);
  addSection("Strategy profiles", profiles, true);
  shell.dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") event.stopPropagation();
  });
  shell.dialog.addEventListener("close", () => {
    active = undefined;
    if (keyboard) origin?.focus({ preventScroll: true });
    else origin?.blur();
  });
  function update() {
    if (!active) return;
    chartReadout(active, samples, cursor, names, readout, range);
    drawChart(canvas, active, samples, players, cursor, true);
  }
  range.addEventListener("input", () => {
    cursor = Number(range.value);
    update();
  });
  const pointer = (event: PointerEvent) => {
    if (!active || isProfile(active)) return;
    const rect = canvas.getBoundingClientRect();
    const fraction = Math.max(
      0,
      Math.min(
        1,
        (event.clientX - rect.left - 47) / Math.max(1, rect.width - 63),
      ),
    );
    cursor = Math.round(fraction * (samples.length - 1));
    update();
  };
  canvas.addEventListener("pointerdown", pointer);
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" || event.buttons) pointer(event);
  });
  // Observing each canvas draws when the results screen becomes visible and when its layout changes.
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const card = cards.find((item) => item.canvas === entry.target);
      if (card) drawChart(card.canvas, card.chart, samples, players, cursor);
      else if (entry.target === canvas && active) update();
    }
  });
  cards.forEach((card) => observer.observe(card.canvas));
  observer.observe(canvas);
  return root;
}
