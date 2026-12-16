import {
  latencyText,
  type LatencyContext,
  type LatencyReport,
} from "./latency.js";
import { MIC_MIN_PRESSES, micUsable, type MicReport } from "./mic.js";
import { meanOf, type PressRecord } from "./timing-session.js";
export interface ClockView {
  /** What the heard position is read from: the browser's clock pair, or the stepped clock and reported latency. */
  source: "paired" | "reported" | "room";
  /** How far behind the audio clock the heard sample is taken to be, ms (the audio offset included). */
  lagMs: number;
  /** The newest clock pair's distance from the value in use, ms. */
  pairedMs: number | undefined;
  sampleRate: number | undefined;
  /** Song restarts since the page loaded: each one is a realignment with the room. */
  restarts: number;
  /** The display's refresh rate as measured, and how far ahead the picture is drawn for it, ms. */
  hz: number;
  leadMs: number;
}
export interface MicView {
  state: "off" | "asking" | "on" | "failed";
  note: string;
  label: string;
  reportedMs: number | undefined;
  /** 0 to 1: the loudest sample lately. */
  level: number;
  report: MicReport | undefined;
  devices: readonly { id: string; label: string }[];
  device: string;
}
export interface TimingView {
  /** The Timing screen, or a game with the panel over it. */
  mode: "screen" | "game";
  report: LatencyReport;
  context: LatencyContext;
  clock: ClockView;
  offsets: { audioMs: number; inputMs: number; visualMs: number };
  /** Hit errors with the sound on and with it muted, ms. */
  ear: readonly number[];
  eye: readonly number[];
  presses: readonly PressRecord[];
  totalPresses: number;
  bent: number;
  leastSlackMs: number | undefined;
  song: string;
  /** The click's rate when one is playing. */
  clickBpm: number | undefined;
  mic: MicView;
  /** `refused`: a local server is there and would not take the log (a page from another device needs its origin allowed). */
  log: { lines: number; file: string; refused?: boolean };
}
const JUDGMENTS = ["MARV", "PERF", "GREAT", "GOOD", "BOO"];
const signed = (value: number, digits = 1) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}`;
export const whole = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(Math.round(value))}`;

/** One line about hit errors: mean, spread and count. */
export function errorText(label: string, values: readonly number[]): string {
  if (values.length === 0) return `${label}: no hits yet`;
  const { mean, sd, n } = meanOf(values);
  return `${label}: ${signed(mean)} ms ±${sd.toFixed(1)} (${n} hits)`;
}

/** The newest presses as a table: key, stamp to handler, to frame, song time, judgment. */
export function pressText(presses: readonly PressRecord[]): string {
  const head = "key   >handler  >frame   song ms  judged";
  const names = ["←", "↓", "↑", "→"];
  const rows = presses.map((press) => {
    const key = (
      press.column < 0 ? "ITEM" : (names[press.column] ?? "?")
    ).padEnd(5);
    const handler = press.used
      ? (press.handled - press.stamp).toFixed(1).padStart(7)
      : "  no ts";
    const frame =
      press.frameMs === undefined
        ? "      -"
        : press.frameMs.toFixed(1).padStart(7);
    const song = Math.round(press.songMs).toString().padStart(9);
    const judged =
      press.judgment === undefined
        ? "-"
        : `${JUDGMENTS[press.judgment] ?? "?"} ${whole(press.offMs ?? 0)}`;
    const bent =
      press.slackMs !== undefined && press.slackMs < 0
        ? "  MOVED BY ROOM CLOCK"
        : "";
    return `${key} ${handler} ${frame} ${song}  ${judged}${bent}`;
  });
  return [head, ...rows].join("\n");
}

function clockSource(clock: ClockView, game: boolean) {
  return clock.source === "paired"
    ? "the browser's clock pair (getOutputTimestamp)"
    : clock.source === "reported"
      ? "the stepped audio clock and reported latency"
      : game
        ? "the room clock (no sound)"
        : "the page's clock (no sound)";
}

function roomPresses(view: TimingView) {
  return view.totalPresses === 0
    ? "room clock: no presses yet"
    : view.bent === 0
      ? `room clock: moved 0 of ${view.totalPresses} presses (least room ${Math.round(view.leastSlackMs ?? 0)} ms)`
      : `room clock: MOVED ${view.bent} of ${view.totalPresses} presses`;
}

/** What the clocks section says. */
export function clockText(view: TimingView): string {
  const { clock, context } = view;
  const known = (value: number | undefined) =>
    value === undefined ? "not reported" : `${value.toFixed(1)} ms`;
  const game = view.mode === "game";
  const source = clockSource(clock, game);
  return [
    `${game ? "song" : "click"} position from ${source}`,
    `heard ${clock.lagMs.toFixed(1)} ms behind the audio clock` +
      (clock.pairedMs === undefined
        ? ""
        : ` (newest pair ${signed(clock.pairedMs, 2)} ms from it)`),
    `reported: output ${known(context.outputMs)}, base ${known(context.baseMs)}` +
      (clock.sampleRate ? `, ${clock.sampleRate} Hz` : ""),
    // A room's clock is a game's: the Timing screen has no room, so nothing there can move a press.
    ...(game
      ? [
          `song ${signed(context.driftMs)} ms from the room clock, ${clock.restarts} restart${clock.restarts === 1 ? "" : "s"}`,
        ]
      : []),
    `display ${clock.hz ? clock.hz.toFixed(0) : "?"} Hz, picture drawn ${clock.leadMs.toFixed(1)} ms ahead for it`,
    ...(game ? [roomPresses(view)] : []),
  ].join("\n");
}

function micAdvice(report: MicReport, offsets: TimingView["offsets"]) {
  return micUsable(report)
    ? Math.abs(report.residualMs.median) < 3
      ? `offsets are right for this device (input ${whole(offsets.inputMs)}, audio ${whole(offsets.audioMs)})`
      : `the game places presses ${Math.abs(report.residualMs.median).toFixed(0)} ms ${report.residualMs.median > 0 ? "later" : "earlier"} than you made them`
    : report.residualMs.n < MIC_MIN_PRESSES
      ? `${MIC_MIN_PRESSES - report.residualMs.n} more presses to trust it`
      : "too scattered to act on";
}

/** What the microphone section says. */
export function micText(mic: MicView, offsets: TimingView["offsets"]): string {
  if (mic.state !== "on") return mic.note;
  const report = mic.report;
  const lines = [
    `${mic.label || "microphone"}${mic.reportedMs === undefined ? "" : ` (reports ${mic.reportedMs.toFixed(0)} ms)`}`,
  ];
  if (mic.note) lines.push(mic.note);
  if (!report) return lines.join("\n");
  lines.push(
    report.roundTrip.n
      ? `tick heard ${report.roundTrip.median.toFixed(1)} ms after it was scheduled ±${report.roundTrip.spread.toFixed(1)} (${report.clicksHeard} of ${report.clicks} ticks)`
      : `no tick heard yet (${report.clicks} looked for): turn the volume up, use the speaker`,
  );
  if (report.presses > 0)
    lines.push(
      `keys heard: ${report.pressesHeard} of ${report.presses}` +
        (report.pressesHeard < report.presses / 2
          ? " · tap firmer, or turn the volume down"
          : ""),
    );
  if (report.residualMs.n > 0) {
    lines.push(
      `finger vs tick (microphone):  ${signed(report.trueMs.median)} ms ±${report.trueMs.spread.toFixed(1)}`,
      `press vs tick (game):         ${signed(report.gameMs.median)} ms ±${report.gameMs.spread.toFixed(1)}`,
      `game − microphone:            ${signed(report.residualMs.median)} ms ±${report.residualMs.spread.toFixed(1)}  (n=${report.residualMs.n})`,
      `input path jitter (stamp vs key sound): ±${report.stampMs.spread.toFixed(1)} ms`,
    );
    lines.push(micAdvice(report, offsets));
  }
  return lines.join("\n");
}

/** The whole panel as text, for a bug report. */
export function timingReport(view: TimingView): string {
  return [
    `Fusemania timing · ${view.song}`,
    `offsets: audio ${whole(view.offsets.audioMs)} ms, input ${whole(view.offsets.inputMs)} ms, visual ${whole(view.offsets.visualMs)} ms`,
    errorText("by ear", view.ear),
    errorText("by eye (sound off)", view.eye),
    "",
    latencyText(view.report, view.context),
    "",
    clockText(view),
    "",
    pressText(view.presses.slice(-12)),
    "",
    `microphone: ${micText(view.mic, view.offsets)}`,
  ].join("\n");
}
