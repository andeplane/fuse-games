import { formatLinkDiagnostics, PeerTransport } from "fuse-network-fe";
import type { RoomRuntime } from "./room-runtime.js";
import type { Telemetry } from "./telemetry.js";
import { NetStats, formatNetStats } from "./net-stats.js";

const PANEL_REFRESH_MS = 500;
const REPORT_INTERVAL_MS = 1000;
const FRAME_WINDOW = 300;
const INPUT_WINDOW = 100;
const P95 = 0.95;

function percentile95(values: number[]) {
  return (
    [...values].sort((a, b) => a - b)[
      Math.min(values.length - 1, Math.floor(values.length * P95))
    ] ?? 0
  );
}

type MetricsTarget = {
  solo: boolean;
  app: HTMLElement;
  runtime: RoomRuntime;
  statsPanel: HTMLElement;
  telemetry: Telemetry;
};

function updatePanel(
  { runtime, app, statsPanel }: MetricsTarget,
  netStats: NetStats,
) {
  netStats.record(runtime.metrics());
  if (statsPanel.hidden) return;
  let path = "none";
  try {
    const m = JSON.parse(app.dataset.metrics ?? "{}");
    path = m.direct ? "direct" : m.relayed ? "relay" : "none";
  } catch {
    // Display only: unreadable metrics show as path "none".
  }
  statsPanel.textContent = formatNetStats(netStats.summary(), path);
}

export function createRoomMetrics() {
  const frameTimes: number[] = [];
  const inputTimes: number[] = [];
  let previousFrame = performance.now(),
    inputAt = 0;
  function noteFrame(now: number) {
    frameTimes.push(now - previousFrame);
    previousFrame = now;
    if (frameTimes.length > FRAME_WINDOW) frameTimes.shift();
    if (inputAt) {
      inputTimes.push(now - inputAt);
      inputAt = 0;
      if (inputTimes.length > INPUT_WINDOW) inputTimes.shift();
    }
  }
  function noteInput() {
    inputAt = performance.now();
    return inputAt;
  }
  function start(target: MetricsTarget) {
    const { runtime, app, telemetry, solo } = target;
    // Every device simulates and links to every other, so every device has its own link quality to show.
    const netStats = new NetStats(() => performance.now());
    if (!solo)
      setInterval(() => updatePanel(target, netStats), PANEL_REFRESH_MS);
    setInterval(() => {
      void (
        runtime.transport?.stats() ??
        Promise.resolve({ direct: 0, relayed: 0, buffered: 0 })
      )
        .then((connection) => {
          const metrics = runtime.metrics();
          telemetry.log("metrics", { ...metrics });
          app.dataset.metrics = JSON.stringify({
            ...connection,
            frameP95: percentile95(frameTimes),
            inputP95: percentile95(inputTimes),
            ...metrics,
          });
          return runtime.transport instanceof PeerTransport
            ? runtime.transport.diagnostics()
            : undefined;
        })
        .then((report) => {
          if (report)
            app.dataset.linkDiagnostics = formatLinkDiagnostics(
              report.links,
              report.ice,
              report.socket,
            );
        });
    }, REPORT_INTERVAL_MS);
  }
  return { start, noteFrame, noteInput };
}
