import type { Controls } from "./settings-controls.js";
import type { AudioClock } from "fuse-ui/game-audio";
import {
  CALIBRATION_MIN_TAPS,
  CALIBRATION_REACH,
  calibrate,
  placeLag,
  type Calibration,
} from "./calibration.js";
import { MAX_OFFSET_MS, MAX_AUDIO_MS, copyPrefs } from "./prefs.js";
import { signedMs } from "./settings-fields.js";
import { createSongClock, type SongClock } from "./song-clock.js";
/** A calibration click every this many ms. */
export const BEAT_MS = 600;
/** Clicks heard before the ones that count. */
export const COUNT_IN = 4;
/** Clicks the player taps along with. */
export const CALIBRATION_CLICKS = 16;
/** The scheduling loop's period. */
export const CALIBRATION_LOOP_MS = 100;

export const SOUND_OFF = "Turn sound on to calibrate";
export const SOUND_LOCKED = "Press any key to start sound, then try again";
export const EFFECTS_OFF = "Turn the effects volume up to calibrate";
export const INTERRUPTED = "Calibration was interrupted. Try again.";

const BEAT_S = BEAT_MS / 1000;
const TOTAL_CLICKS = COUNT_IN + CALIBRATION_CLICKS;
/** The first click is this far ahead of the start, so the clock mapping has a few samples before anything sounds. */
const LEAD_S = 0.5;
/** A click is handed to the audio clock once it is this near: two loop periods of slack for a late timer. */
const AHEAD_S = 0.3;
/** How long a click's ring shows; matches the animation in settings.css. */
const PULSE_MS = 450;
/** Taps kept from one run: a held-down mash cannot grow the list. */
const MAX_TAPS = 256;
/** A key press's own time stamp is used when it is on `now()`'s timeline and no older than this. */
const STALE_PRESS_MS = 1000;

/** What a finished calibration says. */
export function calibrationText(result: Calibration): string {
  const spread = Math.round(result.spreadMs);
  if (!result.ok)
    return result.used < CALIBRATION_MIN_TAPS
      ? `Only ${result.used} of ${CALIBRATION_CLICKS} taps landed near a click: too few to trust. Tap on every click and try again.`
      : `Your taps were too inconsistent to trust (±${spread} ms). Try again, tapping by ear on every click.`;
  const ms = Math.round(result.offsetMs);
  const where =
    ms === 0
      ? "right on the click"
      : `${Math.abs(ms)} ms ${ms > 0 ? "late" : "early"}`;
  return `You tap ${where} (±${spread} ms)`;
}

/** One calibration in progress. */
interface Run {
  clock: AudioClock;
  songClock: SongClock;
  /** The audio-clock time of the first count-in click. */
  base: number;
  /** The audio-clock time each click was scheduled at, in order. */
  clicks: number[];
  /** The audio-clock time of what was being heard at each tap. */
  taps: number[];
  rings: { element: HTMLElement; until: number }[];
  stop(): void;
}
type CalibrationState =
  | { stage: "idle"; note: string }
  | { stage: "running"; run: Run }
  | { stage: "result"; result: Calibration };

/** Which click is nearest to what is being heard now. */
function countText(run: Run): string {
  const heard = run.songClock.audioTime();
  if (heard === undefined) return "LISTEN…";
  const beat = Math.round((heard - run.base) / BEAT_S) - COUNT_IN;
  if (beat < -COUNT_IN) return "LISTEN…";
  if (beat < 0) return `READY ${beat + COUNT_IN + 1} / ${COUNT_IN}`;
  return `TAP ${Math.min(beat + 1, CALIBRATION_CLICKS)} / ${CALIBRATION_CLICKS}`;
}
function scene({ el, button }: Controls) {
  const calibrationBox = el("div", "", "fm-settings-calibration"),
    calibrateButton = button("CALIBRATE", "fm-settings-calibrate"),
    calibrationHint = el(
      "p",
      `Hear ${COUNT_IN} clicks, then tap along with the next ${CALIBRATION_CLICKS} to measure your input offset.`,
      "fm-settings-hint",
    ),
    calibrationStatus = el("p", "", "fm-settings-note"),
    stage = el("div", "", "fm-settings-stage"),
    count = el("p", "", "fm-settings-count"),
    pad = button("", "fm-settings-pad"),
    stageHint = el(
      "p",
      "Tap any key, or the pad, on every click. Go by ear, not by eye. Esc cancels.",
      "fm-settings-hint",
    ),
    outcome = el("p", "", "fm-settings-result"),
    actions = el("div", "", "fm-settings-actions"),
    apply = button("APPLY", "fm-settings-apply"),
    retry = button("RETRY", "fm-settings-retry"),
    cancelButton = button("CANCEL", "fm-settings-cancel");
  calibrationStatus.setAttribute("role", "status");
  outcome.setAttribute("role", "status");
  outcome.setAttribute("tabindex", "-1");
  pad.setAttribute("aria-label", "Tap pad: tap here on every click");
  pad.append(el("span", "TAP", "fm-settings-pad-label"));
  stage.append(count, pad, stageHint);
  actions.append(apply, retry, cancelButton);
  calibrationBox.append(
    calibrateButton,
    calibrationHint,
    calibrationStatus,
    stage,
    outcome,
    actions,
  );
  return {
    calibrationBox,
    calibrationHint,
    calibrateButton,
    calibrationStatus,
    stage,
    count,
    pad,
    outcome,
    actions,
    apply,
    retry,
    cancelButton,
  };
}

type Panel = ReturnType<typeof scene>;
function renderCalibration(view: Panel, calibration: CalibrationState) {
  const {
    calibrationHint,
    calibrateButton,
    calibrationStatus,
    stage,
    count,
    outcome,
    actions,
    apply,
    retry,
  } = view;
  const idle = calibration.stage === "idle",
    result = calibration.stage === "result" ? calibration.result : undefined,
    note = calibration.stage === "idle" ? calibration.note : "";
  calibrateButton.hidden = !idle;
  calibrationHint.hidden = !idle;
  calibrationStatus.textContent = note;
  calibrationStatus.hidden = note === "";
  stage.hidden = calibration.stage !== "running";
  if (calibration.stage === "running")
    count.textContent = countText(calibration.run);
  outcome.hidden = !result;
  outcome.textContent = result ? calibrationText(result) : "";
  outcome.classList.toggle("fm-settings-result-bad", result?.ok === false);
  actions.hidden = idle;
  apply.hidden = !result?.ok;
  retry.hidden = !result;
}
function restoreFocus(
  view: Panel,
  calibration: CalibrationState,
  focused: Element | null,
) {
  const { calibrationBox, pad, outcome, calibrateButton } = view;
  if (
    focused &&
    calibrationBox.contains(focused) &&
    focused.closest("[hidden]")
  )
    (calibration.stage === "running"
      ? pad
      : calibration.stage === "result"
        ? outcome
        : calibrateButton
    ).focus();
}

function blockedReason(
  audio: Controls["options"]["audio"],
  clock: AudioClock | undefined,
) {
  if (!clock || audio.prefs.muted) return SOUND_OFF;
  if (!clock.running) return SOUND_LOCKED;
  if (!audio.audible) return SOUND_OFF;
  return audio.prefs.effects <= 0 ? EFFECTS_OFF : "";
}

function scheduleClicks(
  run: Run,
  audio: Controls["options"]["audio"],
  pulse: (run: Run, click: number, countIn: boolean) => void,
) {
  const at = run.clock.now();
  while (run.clicks.length < TOTAL_CLICKS) {
    const index = run.clicks.length,
      delay = run.base + index * BEAT_S - at;
    if (delay > AHEAD_S) break;
    // The loop stalled past a click (a throttled tab): the clicks would no longer be a steady beat.
    if (delay < 0) return false;
    audio.tone({
      frequency: index < COUNT_IN ? 880 : 1320,
      duration: 0.05,
      type: "square",
      volume: 0.2,
      delay,
    });
    run.clicks.push(at + delay);
    pulse(run, at + delay, index < COUNT_IN);
  }
  return true;
}

function heardLastBeat(run: Run) {
  const heard = run.songClock.audioTime(),
    last = run.clicks[TOTAL_CLICKS - 1];
  return (
    last !== undefined &&
    heard !== undefined &&
    heard > last + CALIBRATION_REACH * BEAT_S
  );
}

function createTapPad({ el, options }: Controls, { pad, count }: Panel) {
  /** A ring on the pad that opens when the click scheduled at `click` is heard. */
  function pulse(run: Run, click: number, countIn: boolean): void {
    const heard = run.songClock.audioTime();
    if (heard === undefined) return;
    const wait = Math.max(0, (click - heard) * 1000);
    const ring = el(
      "span",
      "",
      countIn ? "fm-settings-ring fm-settings-ring-ready" : "fm-settings-ring",
    );
    ring.setAttribute("aria-hidden", "true");
    ring.style.animationDelay = `${Math.round(wait)}ms`;
    pad.append(ring);
    run.rings.push({ element: ring, until: options.now() + wait + PULSE_MS });
  }
  /** A press as a time on `now()`'s timeline: its own stamp when that is one, the present otherwise. */
  function pressTime(stamp: number): number {
    const now = options.now();
    return Number.isFinite(stamp) &&
      stamp > 0 &&
      stamp <= now + 5 &&
      now - stamp < STALE_PRESS_MS
      ? stamp
      : now;
  }
  function tap(run: Run, stamp: number): void {
    if (run.taps.length >= MAX_TAPS) return;
    run.songClock.sample();
    const heard = run.songClock.audioTime(pressTime(stamp));
    if (heard === undefined) return;
    run.taps.push(heard);
    // Two names for one animation, so every tap restarts it.
    pad.dataset.tap = pad.dataset.tap === "a" ? "b" : "a";
    count.textContent = countText(run);
  }
  return { pulse, tap };
}

function applyOffsets(
  { options, render, change }: Controls,
  calibration: CalibrationState,
  stopCalibration: (note: string) => void,
) {
  if (calibration.stage !== "result" || !calibration.result.ok) return;
  const prefs = options.prefs();
  // Taps were heard with the audio offset in use, so what they show is what is left for the input offset; a lag
  // too large to be a keyboard's is the sound's, and goes to the audio offset.
  const placed = placeLag(calibration.result.offsetMs, prefs.audioMs, {
    input: MAX_OFFSET_MS,
    audio: MAX_AUDIO_MS,
  });
  stopCalibration(
    placed.moved === "audio"
      ? `Sound arrives late here: audio offset set to ${signedMs(placed.audioMs)}, input offset to ${signedMs(placed.offsetMs)}.`
      : `Input offset set to ${signedMs(placed.offsetMs)}.`,
  );
  if (prefs.offsetMs === placed.offsetMs && prefs.audioMs === placed.audioMs)
    render();
  else
    change({
      ...copyPrefs(prefs),
      offsetMs: placed.offsetMs,
      audioMs: placed.audioMs,
    });
}

function sampleRun(
  run: Run,
  options: Controls["options"],
  pulse: ReturnType<typeof createTapPad>["pulse"],
) {
  const audio = options.audio;
  if (!run.clock.running) return SOUND_LOCKED;
  if (!audio.audible) return SOUND_OFF;
  run.songClock.sample();
  if (!scheduleClicks(run, audio, pulse)) return INTERRUPTED;
  const now = options.now();
  run.rings = run.rings.filter((ring) => {
    if (ring.until > now) return true;
    ring.element.remove();
    return false;
  });
  return;
}
export function createCalibration(controls: Controls, stopCapture: () => void) {
  const { options, disposed, render } = controls;
  const audio = options.audio;
  let calibration: CalibrationState = { stage: "idle", note: "" };
  const view = scene(controls);
  const {
    calibrationBox,
    calibrateButton,
    count,
    pad,
    apply,
    retry,
    cancelButton,
  } = view;
  const { pulse, tap } = createTapPad(controls, view);
  const running = (): Run | undefined =>
    calibration.stage === "running" ? calibration.run : undefined;
  /** Ends the run in progress, if any, and leaves the calibration idle with `note`. */
  function stopCalibration(note: string): void {
    const run = running();
    if (run) {
      run.stop();
      for (const ring of run.rings) ring.element.remove();
      run.rings.length = 0;
    }
    calibration = { stage: "idle", note };
  }
  function startCalibration(): void {
    stopCapture();
    stopCalibration("");
    audio.unlock();
    const clock = audio.clock();
    // Why it cannot start, when it cannot: there would be nothing to tap along with.
    const blocked = blockedReason(audio, clock);
    if (!clock || blocked) calibration = { stage: "idle", note: blocked };
    else {
      const run: Run = {
        clock,
        songClock: createSongClock({
          now: () => options.now(),
          audio: () => audio.clock(),
          extraLatencyMs: () => options.prefs().audioMs,
        }),
        base: clock.now() + LEAD_S,
        clicks: [],
        taps: [],
        rings: [],
        stop: () => undefined,
      };
      calibration = { stage: "running", run };
      pad.removeAttribute("data-tap");
      run.stop = options.every(() => tick(run), CALIBRATION_LOOP_MS);
      tick(run);
    }
    render();
  }
  /** The loop: keeps the clock mapping fed and hands each click to the audio clock a little ahead of time. */
  function tick(run: Run): void {
    if (running() !== run) return;
    const failure = sampleRun(run, options, pulse);
    if (failure) return fail(failure);
    if (heardLastBeat(run)) return finish(run);
    count.textContent = countText(run);
  }
  function fail(note: string): void {
    stopCalibration(note);
    render();
  }
  function finish(run: Run): void {
    // `audioTime` is already the heard time (the output latency is taken off), so a tap's distance from a click is
    // its heard time minus the time the click was scheduled at.
    const first = run.clicks[COUNT_IN]!;
    const result = calibrate(
      run.taps.map((heard) => (heard - first) * 1000),
      BEAT_MS,
    );
    stopCalibration("");
    calibration = { stage: "result", result };
    render();
  }

  function onAction(button: HTMLButtonElement, action: () => void) {
    button.addEventListener("click", () => {
      if (!disposed()) action();
    });
  }
  onAction(calibrateButton, startCalibration);
  onAction(retry, startCalibration);
  onAction(cancelButton, () => {
    stopCalibration("");
    render();
  });
  onAction(apply, () => applyOffsets(controls, calibration, stopCalibration));
  pad.addEventListener("pointerdown", (event) => {
    const run = running();
    // Any finger or the main mouse button; a right click is not a tap.
    if (!run || event.button > 0) return;
    tap(run, event.timeStamp);
  });

  return {
    element: calibrationBox,
    render: () => renderCalibration(view, calibration),
    stop: stopCalibration,
    running,
    tap,
    restoreFocus: (focused: Element | null) =>
      restoreFocus(view, calibration, focused),
  };
}
