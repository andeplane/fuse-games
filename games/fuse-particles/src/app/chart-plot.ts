import type { BattleState } from "../game/simulation.js";
import {
  clock,
  color,
  number,
  STRATEGIES,
  type Metric,
  type Chart,
  type Profile,
  isProfile,
} from "./chart-data.js";
const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function preparePlot(plot: HTMLCanvasElement, detail: boolean) {
  const width = plot.clientWidth,
    height = plot.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  plot.width = Math.ceil(width * ratio);
  plot.height = Math.ceil(height * ratio);
  const ctx = plot.getContext("2d");
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.font = "11px ui-monospace, monospace";
  const left = detail ? 47 : 32,
    right = width - 16,
    top = 13,
    bottom = height - 22;
  const rule = (
    x: number,
    y: number,
    x2: number,
    y2: number,
    color = "#2a3a48",
  ) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.textAlign = "right";
  return { ctx, left, right, top, bottom, height, rule, detail };
}
type Plot = NonNullable<ReturnType<typeof preparePlot>>;

function drawProfile(
  { ctx, left, right, top, bottom, height, rule, detail }: Plot,
  chart: Profile,
) {
  for (const pct of [0, 50, 100]) {
    const y = bottom - (pct * (bottom - top)) / 100;
    rule(left, y, right, y);
    ctx.fillStyle = "#a7b6c3";
    ctx.fillText(`${pct}%`, left - 4, y + 4);
  }
  const slot = (right - left) / STRATEGIES.length;
  ctx.textAlign = "center";
  STRATEGIES.forEach((label, i) => {
    const value = Math.max(0, Math.min(100, chart.affinity[i] ?? 0));
    const x = left + slot * (i + 0.5),
      y = bottom - (value * (bottom - top)) / 100;
    ctx.fillStyle = color(chart.team);
    ctx.globalAlpha = 0.72;
    ctx.fillRect(x - slot * 0.25, y, slot * 0.5, bottom - y);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#c8d6dd";
    ctx.fillText(slot < 49 ? label.slice(0, 4) : label, x, height - 5);
    if (detail)
      ctx.fillText(
        `${number.format(value)}%`,
        x,
        y > top + 12 ? y - 4 : y + 13,
      );
  });
}
function drawLines(
  ctx: CanvasRenderingContext2D,
  chart: Metric,
  players: number,
  detail: boolean,
  toX: (i: number) => number,
  toY: (v: number) => number,
) {
  for (let team = 0; team < players; team++) {
    ctx.beginPath();
    ctx.strokeStyle = color(team);
    ctx.lineWidth = detail ? 2 : 1.35;
    ctx.setLineDash(
      team === 0
        ? []
        : team === 1
          ? [5, 3]
          : team === 2
            ? [2, 3]
            : [8, 3, 2, 3],
    );
    let previous: number | null = null;
    chart.values.forEach((values, i) => {
      const value = values[team];
      if (value == null || !Number.isFinite(value)) {
        previous = null;
        return;
      }
      const x = toX(i),
        y = toY(value);
      if (previous === null) ctx.moveTo(x, y);
      else {
        if (chart.step) ctx.lineTo(x, previous);
        ctx.lineTo(x, y);
      }
      previous = y;
    });
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

function drawTimeline(
  { ctx, left, right, top, bottom, height, rule, detail }: Plot,
  chart: Metric,
  samples: BattleState["samples"],
  players: number,
  cursor: number,
) {
  const observed = chart.values
    .flat()
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const largest = Math.max(1, ...observed);
  const magnitude = 10 ** Math.floor(Math.log10(largest));
  const max = Math.ceil(largest / magnitude) * magnitude;
  const toX = (i: number) =>
    left + ((right - left) * i) / Math.max(1, samples.length - 1);
  const toY = (v: number) => bottom - ((bottom - top) * Math.max(0, v)) / max;
  const steps = detail ? 4 : 2;
  for (let i = 0; i <= steps; i++) {
    const y = toY((max * i) / steps);
    ctx.fillStyle = "#a7b6c3";
    ctx.textAlign = "right";
    ctx.fillText(compact.format((max * i) / steps), left - 5, y + 3);
    rule(left, y, right, y);
    const sample = Math.round(((samples.length - 1) * i) / steps);
    ctx.textAlign = i === 0 ? "left" : i === steps ? "right" : "center";
    ctx.fillText(clock(samples[sample]?.timeSec ?? 0), toX(sample), height - 5);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(left - 2, top - 3, right - left + 4, bottom - top + 6);
  ctx.clip();
  drawLines(ctx, chart, players, detail, toX, toY);
  if (detail) {
    const x = toX(cursor);
    rule(x, top, x, bottom, "#a7b6c3");
    (chart.values[cursor] ?? []).forEach((v, team) => {
      if (v === null || !Number.isFinite(v)) return;
      ctx.fillStyle = color(team);
      ctx.beginPath();
      ctx.arc(x, toY(v), 3.5, 0, 2 * Math.PI);
      ctx.fill();
    });
  }
  ctx.restore();
}

export function drawChart(
  plot: HTMLCanvasElement,
  chart: Chart,
  samples: BattleState["samples"],
  players: number,
  cursor: number,
  detail = false,
) {
  const area = preparePlot(plot, detail);
  if (!area) return;
  if (isProfile(chart)) drawProfile(area, chart);
  else drawTimeline(area, chart, samples, players, cursor);
}
