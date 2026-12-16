import type { GameAudio } from "fuse-ui/game-audio";
import { JUDGMENT_COLORS } from "../render/palette.js";
import { CLICK_RATES, beatS } from "./click-track.js";
import {
  RUN_COUNT_IN,
  signed,
  type Run,
  type TimingState,
} from "./timing-run.js";

const JUDGMENT_WORDS = ["MARVELOUS", "PERFECT", "GREAT", "GOOD", "BOO"];
const resultLabels = { ear: "RESULT, BY EAR", eye: "RESULT, BY EYE" };
const setText = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

function controls(doc: Document) {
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
  const button = (text: string, className: string, run: () => void) => {
    const node = el("button", text, `fui-button ${className}`);
    node.type = "button";
    // A game key must never press it again: it does not keep the focus.
    node.tabIndex = -1;
    node.addEventListener("click", () => {
      node.blur();
      run();
    });
    return node;
  };
  return { el, button };
}

interface Actions {
  apply(): void;
  start(kind: Run["kind"]): void;
  cancel(): void;
  rate(rate: number): void;
}

function createPage(doc: Document, events: Actions) {
  const { el, button } = controls(doc);
  // ---- the page ----
  const element = el("main", "", "fm-ts"),
    field = el("section", "", "fm-ts-field"),
    canvas = el("canvas", "", "fm-ts-lane"),
    info = el("div", "", "fm-ts-info"),
    status = el("p", "", "fm-ts-status"),
    running = el("div", "", "fm-ts-running"),
    lastValue = el("output", "", "fm-ts-last"),
    lastWord = el("p", "", "fm-ts-word"),
    progress = el("progress", "", "fm-ts-progress"),
    mean = el("p", "", "fm-ts-mean"),
    result = el("div", "", "fm-ts-result"),
    measured = el("p", "", "fm-ts-measured"),
    todo = el("p", "", "fm-ts-advice"),
    actions = el("div", "", "fm-ts-actions"),
    rates = el("div", "", "fm-ts-rates"),
    setup = el("div", "", "fm-ts-setup");
  canvas.setAttribute(
    "aria-label",
    "The lane: tap here, or any arrow key, on every tick",
  );
  status.setAttribute("role", "status");
  result.setAttribute("role", "status");
  progress.max = 1;
  const apply = button("APPLY", "fui-button-primary fm-ts-apply", events.apply),
    byEar = button("", "fm-ts-ear", () => events.start("ear")),
    byEye = button("", "fm-ts-eye", () => events.start("eye")),
    cancel = button("STOP", "fm-ts-stop", events.cancel);
  const rateButtons = CLICK_RATES.map((rate) => {
    const node = button(`${rate / 60} / s`, "fm-ts-rate", () =>
      events.rate(rate),
    );
    rates.append(node);
    return { rate, node };
  });
  running.append(lastValue, lastWord, progress, mean, cancel);
  actions.append(apply, byEar, byEye);
  result.append(measured, todo);
  setup.append(el("h2", "TICKS A SECOND", "fm-ts-label"), rates);
  info.append(status, running, result, actions, setup);
  field.append(canvas, info);
  return {
    element,
    field,
    canvas,
    actions,
    setup,
    running,
    result,
    status,
    lastValue,
    lastWord,
    progress,
    mean,
    apply,
    byEar,
    byEye,
    measured,
    todo,
    rateButtons,
  };
}
type Page = ReturnType<typeof createPage>;

function showRunning(
  { status, lastValue, lastWord, progress, mean }: Page,
  {
    run,
    heard,
    clock,
    soundOn,
  }: {
    run: Run;
    heard: number | undefined;
    clock: ReturnType<GameAudio["clock"]>;
    soundOn: () => boolean;
  },
) {
  const beat = beatS(run.bpm) * 1000;
  const duration = (RUN_COUNT_IN + run.ticks - 1) * beat;
  let message: string;
  if (heard === undefined) {
    message =
      clock?.running === false
        ? "Press a key or tap the lane to let the sound out."
        : "Starting…";
  } else if (run.kind === "ear" && !soundOn()) {
    message =
      "The sound is off: press M to hear the click, or stop and run it by eye.";
  } else {
    const tick = Math.round(heard / beat);
    const left = Math.max(0, Math.ceil((duration - heard) / 1000));
    if (tick < RUN_COUNT_IN)
      message = `Listen: ${Math.max(1, RUN_COUNT_IN - Math.max(0, tick))}…`;
    else
      message =
        run.kind === "ear"
          ? `Tap on every tick, by ear. ${left} s left.`
          : `No sound: tap as each arrow fills the target. ${left} s left.`;
  }
  setText(status, message);
  const { last, tapStats: stats } = run;
  if (last) {
    const direction =
      Math.abs(last.offMs) < 0.5 ? "ON IT" : last.offMs > 0 ? "LATE" : "EARLY";
    setText(lastValue, `${signed(last.offMs)} ms`);
    lastValue.style.color = JUDGMENT_COLORS[last.judgment]!;
    setText(lastWord, `${JUDGMENT_WORDS[last.judgment] ?? ""} · ${direction}`);
  } else {
    setText(lastValue, "— ms");
    lastValue.style.color = "";
    setText(lastWord, "TAP ON THE TICK");
  }
  progress.value =
    heard === undefined ? 0 : Math.max(0, Math.min(1, heard / duration));
  setText(
    mean,
    stats.n
      ? `average ${signed(stats.mean)} ms ±${stats.sd.toFixed(0)} over ${stats.n} taps`
      : "no taps yet",
  );
}

function showStopped(
  { status, measured, todo, apply, byEar, byEye, rateButtons }: Page,
  { advice, lastKind, note, bpm }: TimingState,
  clock: ReturnType<GameAudio["clock"]>,
  seconds: number,
  prompt: string,
) {
  setText(status, advice ? resultLabels[lastKind] : note ? "DONE" : prompt);
  setText(measured, advice?.measured ?? note);
  setText(todo, advice?.advice ?? "");
  measured.hidden = !advice && !note;
  todo.hidden = !advice;
  apply.hidden = !advice?.apply;
  const again = advice || note ? lastKind : undefined,
    length = `${Math.round(seconds)} S`;
  setText(
    byEar,
    again === "ear"
      ? `RUN AGAIN BY EAR (${length})`
      : `START BY EAR (${length})`,
  );
  setText(
    byEye,
    again === "eye"
      ? `RUN AGAIN BY EYE (${length})`
      : `CHECK THE PICTURE BY EYE (${length}, NO SOUND)`,
  );
  // Without a sound there is nothing to go by ear on.
  byEar.hidden = !clock;
  // The button to press next is the bright one: APPLY when there is one, else the run that comes next.
  const next = advice?.apply
    ? apply
    : !clock || advice?.verdict === "good" || again === "eye"
      ? byEye
      : byEar;
  for (const each of [byEar, byEye])
    each.classList.toggle("fui-button-primary", each === next);
  for (const each of rateButtons)
    each.node.classList.toggle("fm-ts-on", each.rate === bpm);
}

export function timingControls(
  doc: Document,
  events: Actions,
  seconds: number,
) {
  const prompt = `A ${Math.round(seconds)} second test. Tap any arrow key, or the lane, on every tick: then you get one number and one button.`;
  const page = createPage(doc, events);
  const { element, field, canvas, actions, setup, running, result } = page;
  return {
    element,
    field,
    canvas,
    readout(
      state: TimingState,
      heard: number | undefined,
      clock: ReturnType<GameAudio["clock"]>,
      soundOn: () => boolean,
    ) {
      const { run, advice } = state;
      element.dataset.phase = run ? "run" : advice ? "result" : "idle";
      const inRun = run !== undefined;
      running.hidden = !inRun;
      result.hidden = inRun;
      actions.hidden = inRun;
      setup.hidden = inRun;
      if (run) showRunning(page, { run, heard, clock, soundOn });
      else showStopped(page, state, clock, seconds, prompt);
    },
  };
}
