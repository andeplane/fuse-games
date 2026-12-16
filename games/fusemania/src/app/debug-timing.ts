import { bars, drawScope, type ScopeTrace } from "./debug-timing-plots.js";
export type { ScopeTrace } from "./debug-timing-plots.js";
import { CLICK_RATES } from "./click-track.js";
import { latencyText } from "./latency.js";
import { micUsable } from "./mic.js";
import { EYE_MIN_HITS, meanOf } from "./timing-session.js";
import {
  clockText,
  micText,
  errorText,
  pressText,
  timingReport,
  whole,
  type TimingView,
} from "./debug-timing-report.js";
export {
  clockText,
  micText,
  errorText,
  pressText,
  timingReport,
  type TimingView,
  type MicView,
  type ClockView,
} from "./debug-timing-report.js";

/**
 * The timing panel: the three offsets a player can turn while watching what they do, the hit errors, a microphone
 * check and, folded away, everything the page knows about a press on its way to a judgment. It is the Timing
 * screen's side (`mode: "screen"`) and a `?debugtiming` game's overlay (`mode: "game"`, no click and no
 * microphone, the details open). It draws what it is given and reports clicks; the measuring is the page's, the
 * arithmetic `latency.ts`, `timing-session.ts` and `mic.ts`.
 */

export type OffsetKey = "audioMs" | "inputMs" | "visualMs";
export interface TimingActions {
  nudge(key: OffsetKey, by: number): void;
  set(key: OffsetKey, ms: number): void;
  /** Sets the input (or, when it is large, the audio) offset so the by-ear hits centre on zero. */
  centre(): void;
  resetHits(): void;
  click(bpm: number): void;
  /** Leaves a game for the Timing screen. */
  openScreen(): void;
  mic(on: boolean, device?: string): void;
  /** Applies the microphone's residual. */
  applyMic(): void;
  copy(text: string): void;
  download(): void;
}
export interface TimingPanel {
  element: HTMLElement;
  /** Redraws from `view`; cheap enough for a few times a second. */
  update(view: TimingView): void;
  /** Draws the microphone's scope: the two envelopes around the newest ticks. */
  scope(traces: readonly ScopeTrace[]): void;
}
function panelElements(doc: Document) {
  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = "",
    className = "",
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (text: string, run: () => void, className = "") => {
    const node = el("button", text, `fm-dt-button ${className}`.trim());
    node.type = "button";
    // A game key must never press a panel button: nothing here keeps the focus.
    node.tabIndex = -1;
    node.addEventListener("click", () => {
      node.blur();
      run();
    });
    return node;
  };
  const section = (title: string, ...nodes: Node[]) => {
    const box = el("section", "", "fm-dt-section");
    box.append(el("h3", title), ...nodes);
    return box;
  };
  const pre = () => el("pre", "", "fm-dt-pre");
  return { doc, el, button, section, pre };
}
type PanelElements = ReturnType<typeof panelElements>;
const setText = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

function offsetControls({ el, button }: PanelElements, actions: TimingActions) {
  // ---- offsets ----
  const rows = (
    [
      [
        "audioMs",
        "AUDIO",
        "sound arrives later than the browser says: moves arrows and judging",
      ],
      [
        "inputMs",
        "INPUT",
        "your presses register late: moves only the judging",
      ],
      [
        "visualMs",
        "VISUAL",
        "draws the arrows earlier: moves only the picture",
      ],
    ] as const
  ).map(([key, title, hint]) => {
    const row = el("div", "", "fm-dt-offset"),
      value = el("output", "0", "fm-dt-value");
    row.title = hint;
    row.append(
      el("span", title, "fm-dt-name"),
      button("−5", () => actions.nudge(key, -5)),
      button("−1", () => actions.nudge(key, -1)),
      value,
      button("+1", () => actions.nudge(key, 1)),
      button("+5", () => actions.nudge(key, 5)),
      button("0", () => actions.set(key, 0)),
      el("small", hint),
    );
    return { key, value, row };
  });
  return rows;
}

function eyeAdvice(view: TimingView, eye: number | undefined) {
  if (eye === undefined)
    return view.mode === "screen"
      ? "Run by ear, then CHECK THE PICTURE BY EYE, to measure the picture against the sound."
      : `Mute (M) and play ${EYE_MIN_HITS} notes by eye to measure the picture against the sound.`;
  return eye === 0
    ? "By eye and by ear agree: the picture is on the sound."
    : `By eye you hit ${Math.abs(eye)} ms ${eye > 0 ? "later" : "earlier"} than by ear: the picture is ${eye > 0 ? "late" : "early"}. SET VISUAL makes it ${whole(view.offsets.visualMs + eye)} ms.`;
}
function hitErrors(
  { doc, el, button, pre, section }: PanelElements,
  actions: TimingActions,
) {
  // ---- hit error ----
  const errors = bars(doc, { width: 340, height: 84 }),
    errorLines = pre(),
    centre = button("CENTRE BY EAR", () => actions.centre()),
    eyeNote = el("p", "", "fm-dt-note"),
    setVisual = button("SET VISUAL", () => {
      if (pendingVisual !== undefined) actions.set("visualMs", pendingVisual);
    });
  let pendingVisual: number | undefined;
  const errorActions = el("div", "", "fm-dt-actions");
  errorActions.append(
    centre,
    setVisual,
    button("RESET", () => actions.resetHits()),
  );
  return {
    element: section(
      "HIT ERROR (early ← 0 → late)",
      errors.canvas,
      errorLines,
      eyeNote,
      errorActions,
    ),
    update(view: TimingView) {
      errors.draw(
        view.ear,
        { min: -180, max: 180, bins: 60, zero: true, windows: true },
        { values: view.eye, colour: "#fd5" },
      );
      setText(
        errorLines,
        `${errorText("by ear", view.ear)}\n${errorText(view.mode === "screen" ? "by eye (no sound)" : "by eye (press M: sound off)", view.eye)}`,
      );
      centre.disabled = view.ear.length < EYE_MIN_HITS;
      const eye =
        view.ear.length >= EYE_MIN_HITS && view.eye.length >= EYE_MIN_HITS
          ? Math.round(meanOf(view.eye).mean - meanOf(view.ear).mean)
          : undefined;
      pendingVisual =
        eye === undefined ? undefined : view.offsets.visualMs + eye;
      setVisual.disabled = eye === undefined || eye === 0;
      setText(eyeNote, eyeAdvice(view, eye));
    },
  };
}

function microphonePanel(
  { el, button, doc, pre, section }: PanelElements,
  actions: TimingActions,
  latest: () => TimingView | undefined,
) {
  // ---- microphone ----
  const micToggle = button("LISTEN WITH THE MICROPHONE", () =>
      actions.mic(latest()?.mic.state !== "on", devices.value || undefined),
    ),
    devices = el("select", "", "fm-dt-select"),
    meter = el("meter", "", "fm-dt-meter"),
    micLines = pre(),
    applyMic = button("APPLY", () => actions.applyMic()),
    scope = doc.createElement("canvas");
  devices.tabIndex = -1;
  devices.addEventListener("change", () => {
    devices.blur();
    if (latest()?.mic.state === "on")
      actions.mic(true, devices.value || undefined);
  });
  meter.min = 0;
  meter.max = 1;
  scope.width = 680;
  scope.height = 200;
  scope.className = "fm-dt-canvas fm-dt-scope";
  const micRow = el("div", "", "fm-dt-actions");
  micRow.append(micToggle, devices, meter, applyMic);
  const micHint = el(
    "p",
    "Turn the speaker up and tap along. The microphone hears each tick and each key; nothing is recorded or sent. White line: the tick. Green: your finger. Red: where the game put the press.",
    "fm-dt-note",
  );
  return {
    element: section("MICROPHONE", micRow, micLines, scope, micHint),
    scope: (traces: readonly ScopeTrace[]) => drawScope(scope, traces),
    update(view: TimingView) {
      setText(
        micToggle,
        view.mic.state === "on"
          ? "STOP THE MICROPHONE"
          : view.mic.state === "asking"
            ? "ASKING…"
            : "LISTEN WITH THE MICROPHONE",
      );
      micToggle.disabled = view.mic.state === "asking";
      const wanted = `${view.mic.device}\u0001${view.mic.devices
        .map((device) => `${device.id}\u0000${device.label}`)
        .join("\u0001")}`;
      if (devices.dataset.list !== wanted) {
        devices.dataset.list = wanted;
        devices.replaceChildren(
          ...view.mic.devices.map((device, index) => {
            const option = el(
              "option",
              device.label || `Microphone ${index + 1}`,
            );
            option.value = device.id;
            option.selected = device.id === view.mic.device;
            return option;
          }),
        );
      }
      devices.hidden = view.mic.devices.length < 2;
      meter.hidden = view.mic.state !== "on";
      meter.value = Math.min(1, view.mic.level);
      setText(micLines, micText(view.mic, view.offsets));
      const report = view.mic.report;
      applyMic.hidden = !(
        report &&
        micUsable(report) &&
        Math.abs(report.residualMs.median) >= 3
      );
      scope.hidden = view.mic.state !== "on";
    },
  };
}

export function createTimingPanel(
  doc: Document,
  actions: TimingActions,
  /** `details` opens the press chain and the clocks on the Timing screen, where they start folded away. */
  options: { details?: boolean } = {},
): TimingPanel {
  const elements = panelElements(doc);
  const { el, pre, button, section } = elements;
  let last: TimingView | undefined;

  const root = el("aside", "", "fm-dt");
  root.setAttribute("aria-label", "Timing debug");
  const body = el("div", "", "fm-dt-body");
  const hide = button("HIDE", () => {
    body.hidden = !body.hidden;
    hide.textContent = body.hidden ? "TIMING" : "HIDE";
    root.classList.toggle("fm-dt-closed", body.hidden);
  });
  const head = el("header", "", "fm-dt-head"),
    title = el("b", "TIMING");
  head.append(
    title,
    button("COPY", () => last && actions.copy(timingReport(last))),
    button("SAVE LOG", () => actions.download()),
    hide,
  );

  const rows = offsetControls(elements, actions);
  const errors = hitErrors(elements, actions);
  // ---- press chain ----
  const chain = pre(),
    toFrame = bars(doc, { width: 340, height: 44 }),
    recent = pre();

  // ---- clocks ----
  const clocks = pre();

  const mic = microphonePanel(elements, actions, () => last);
  // ---- the click ----
  const clickRow = el("div", "", "fm-dt-actions"),
    rates = CLICK_RATES.map((bpm) => ({
      bpm,
      node: button(`${bpm / 60} / s`, () => actions.click(bpm), "fm-dt-click"),
    })),
    openScreen = button("OPEN THE TIMING SCREEN", () => actions.openScreen());
  clickRow.append(...rates.map((rate) => rate.node), openScreen);
  const songLine = el("p", "", "fm-dt-note"),
    logLine = el("p", "", "fm-dt-note");

  const details = el("details", "", "fm-dt-details");
  details.append(
    el("summary", "DETAILS: PRESS TO JUDGMENT, CLOCKS, LOG"),
    section("PRESS TO JUDGMENT", chain, toFrame.canvas, recent),
    section("CLOCKS", clocks),
    logLine,
  );
  body.append(
    section("OFFSETS", ...rows.map((row) => row.row)),
    section("STEADY CLICK", clickRow, songLine),
    errors.element,
    mic.element,
    details,
  );
  root.append(head, body);
  let mode: TimingView["mode"] | undefined;

  return {
    element: root,
    update(view) {
      last = view;
      if (mode !== view.mode) {
        // The screen is the panel's own page: nothing to hide it from, and the details wait to be asked for. Over
        // a game it is a debug overlay: no click to play there, so no microphone to hear it.
        mode = view.mode;
        const game = mode === "game";
        root.classList.toggle("fm-dt-screen", !game);
        setText(title, game ? "TIMING DEBUG" : "TIMING");
        hide.hidden = !game;
        for (const rate of rates) rate.node.hidden = game;
        openScreen.hidden = !game;
        mic.element.hidden = game;
        details.open = game || options.details === true;
      }
      if (body.hidden) return;
      for (const row of rows)
        setText(row.value, `${whole(view.offsets[row.key])} ms`);
      errors.update(view);
      setText(chain, latencyText(view.report, view.context));
      toFrame.draw(
        view.presses
          .map((press) => press.frameMs)
          .filter((value): value is number => value !== undefined),
        { min: 0, max: 34, bins: 34 },
      );
      setText(recent, pressText(view.presses.slice(-8)));
      setText(clocks, clockText(view));
      mic.update(view);
      for (const rate of rates)
        rate.node.classList.toggle("fm-dt-on", rate.bpm === view.clickBpm);
      setText(
        songLine,
        view.mode === "screen"
          ? `${(view.clickBpm ?? 0) / 60} ticks a second, an arrow on every tick. Tap any arrow key, or the lane, on the tick.`
          : `Playing: ${view.song}. The steady click and the microphone check are on the Timing screen.`,
      );
      setText(
        logLine,
        `Session log: ${view.log.lines} lines${view.log.file ? `, written to ${view.log.file}` : view.log.refused ? " (the dev server took none of it: from another device, start it with --allow-origin; SAVE LOG downloads it)" : " (SAVE LOG downloads it)"}`,
      );
    },
    scope: mic.scope,
  };
}
