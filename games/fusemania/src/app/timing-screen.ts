import type { GameAudio } from "fuse-ui/game-audio";
import type { CanvasFactory } from "../render/pen.js";
import { beatS, judgeTap } from "./click-track.js";
import type { TimingView } from "./debug-timing.js";
import { createFrameLead } from "./frame-lead.js";
import { createLatencyProbe } from "./latency.js";
import { COLUMN_ACTIONS, actionOf, type Prefs } from "./prefs.js";
import { createSongClock } from "./song-clock.js";
import type { TimingAdvice } from "./timing-advice.js";
import { createTimingLab, type TimingLab } from "./timing-lab.js";
import { timingControls } from "./timing-controls.js";
import {
  timingRuns,
  RUN_COUNT_IN,
  type Run,
  type TimingRuns,
} from "./timing-run.js";
import { createTimingLane, LIT_MS, ARROW } from "./timing-lane.js";
import { meanOf } from "./timing-session.js";
export { RUN_S, RUN_COUNT_IN } from "./timing-run.js";

/**
 * The Timing screen: thirty seconds of a steady click with one lane of arrows on it, then what was measured, what
 * to do about it and one button that does it. It is where a player lines the game up with a device, and it is
 * nothing else: no song, no chart, no score, no room and no rivals.
 *
 * A run is made by ear (the click is heard: it finds the input offset, or the audio offset when the lag is too
 * large to be a keyboard's) or by eye (the click is silent and only the arrows are followed: against the lag by
 * ear, what is left is the visual offset). `timing-advice.ts` turns a run's taps into its advice.
 *
 * Nothing here touches the engine or a room. The click is on the audio clock (`tick-loop.ts`), a tap's place is
 * the heard position at its browser stamp, exactly as a press in a song is placed, and the arrows are drawn with
 * the frame lead and the visual offset a song is drawn with: what is set here is what a song then plays with. The
 * offsets are the player's saved ones and are saved the moment they change.
 */
export interface TimingScreenDeps {
  doc: Document;
  win: Window;
  audio: GameAudio;
  prefs(): Prefs;
  setPrefs(next: Prefs): void;
  /** `performance.now()`. */
  now(): number;
  createCanvas: CanvasFactory;
  /** The click's first rate, ticks a minute. */
  bpm?: number;
  /** Seconds of counted ticks in a run; `RUN_S` when absent. */
  seconds?: number;
  /** Opens the panel's details (`?debugtiming`). */
  details?: boolean;
  /** False reads the heard position from the stepped clock and the reported latency (`?audioclock=reported`). */
  pairing?: boolean;
}
export interface TimingScreen {
  element: HTMLElement;
  /** What the panel shows and the session's log, for the console and for a script driving the page. */
  snapshot(): TimingView;
  logText(): string;
  /**
   * Where the screen is: its phase, the click's rate, the run's kind, the heard position in ms from tick 0
   * (undefined while nothing runs), how many ticks lead in and are counted, and the newest run's advice.
   */
  state(): {
    phase: "idle" | "run" | "result";
    bpm: number;
    kind: "ear" | "eye" | undefined;
    heardMs: number | undefined;
    countIn: number;
    ticks: number;
    advice: TimingAdvice | undefined;
  };
  dispose(): void;
}

function timingClocks(deps: TimingScreenDeps) {
  const { audio } = deps;
  const probe = createLatencyProbe(),
    frameLead = createFrameLead(),
    songClock = createSongClock({
      now: deps.now,
      audio: () => audio.clock(),
      extraLatencyMs: () => deps.prefs().audioMs,
      pairing: () => deps.pairing !== false,
    });
  return { probe, frameLead, songClock };
}
type Clocks = ReturnType<typeof timingClocks>;

function screenLab(
  deps: TimingScreenDeps,
  { probe, frameLead, songClock }: Clocks,
  runs: TimingRuns,
  readout: () => void,
) {
  const { audio, doc, win } = deps;
  const { state, position, soundOn, setRate } = runs;
  return createTimingLab({
    mode: "screen",
    doc,
    win,
    audio,
    songClock,
    probe,
    frameLead,
    prefs: deps.prefs,
    setPrefs: deps.setPrefs,
    latencyContext() {
      const detail = audio.clock()?.latencies?.(),
        errors = state.run?.tapStats ?? state.lastTapStats;
      return {
        baseMs: detail?.base === undefined ? undefined : detail.base * 1000,
        outputMs:
          detail?.output === undefined ? undefined : detail.output * 1000,
        driftMs: 0,
        audible: (state.run?.kind ?? state.lastKind) === "ear" && soundOn(),
        offsetMs: deps.prefs().offsetMs,
        hits: { biasMs: errors.mean, spreadMs: errors.sd, used: errors.n },
      };
    },
    ticks() {
      const loop = state.run?.loop;
      return (
        loop && {
          bpm: loop.bpm,
          run: state.generation,
          heardMs: () => position(deps.now()),
          scheduledAt: loop.scheduledAt,
          last: loop.last,
        }
      );
    },
    rate: () => state.bpm,
    setRate(rate) {
      setRate(rate);
      readout();
    },
    details: deps.details,
    now: deps.now,
  });
}

function judgePress(
  run: Run,
  press: Parameters<TimingLab["press"]>[0],
  lab: TimingLab,
  { heard, soundOn }: { heard: number; soundOn: () => boolean },
) {
  const { songMs: ms, handled: now } = press;
  const judged = judgeTap(run.bpm, ms),
    // The lead-in is for finding the pulse, and nothing after the last counted tick is a tick.
    counted =
      judged.index >= RUN_COUNT_IN && judged.index < RUN_COUNT_IN + run.ticks,
    fresh = judged.judgment >= 0 && !run.hit.has(judged.index);
  lab.press(press, fresh && counted ? judged : undefined);
  if (!fresh) return;
  run.hit.add(judged.index);
  run.last = { offMs: judged.offMs, judgment: judged.judgment, at: now };
  if (!counted) return;
  run.taps.push(heard - RUN_COUNT_IN * beatS(run.bpm) * 1000);
  run.errors.push(judged.offMs);
  run.tapStats = meanOf(run.errors);
  lab.judged({
    at: ms,
    judgment: judged.judgment,
    offMs: judged.offMs,
    by: run.kind === "ear" && soundOn() ? "ear" : "eye",
  });
}

function tapHandler(
  deps: TimingScreenDeps,
  probe: Clocks["probe"],
  lab: TimingLab,
  { state, soundOn, position }: TimingRuns,
) {
  return function tap({
    source,
    column,
    stamp,
  }: {
    source: "key" | "touch";
    column: number;
    stamp: number;
  }) {
    const now = deps.now(),
      // A browser's stamp is used when it is one: not zero, and within half a second of now.
      used = stamp > 0 && Math.abs(stamp - now) < 500,
      heard = position(used ? stamp : now);
    probe.press(source, stamp, now, used);
    state.litUntil = now + LIT_MS;
    const { run } = state;
    if (!run || heard === undefined) return;
    judgePress(
      run,
      {
        source,
        column,
        stamp,
        handled: now,
        used,
        songMs: heard - deps.prefs().offsetMs,
      },
      lab,
      { heard, soundOn },
    );
  };
}

function ignoreKey(doc: Document, event: KeyboardEvent) {
  const target = event.target;
  return !!(
    event.repeat ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    doc.querySelector("dialog[open]") ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
function playKey(
  event: KeyboardEvent,
  prefs: Prefs,
  control: boolean,
  tap: ReturnType<typeof tapHandler>,
) {
  const action = actionOf(prefs, event.code),
    column = action ? COLUMN_ACTIONS.indexOf(action) : -1;
  if (!action || (control && column < 0)) return;
  // An arrow key would scroll the page, and so would the power-up's key (Space): that one is not a tap.
  event.preventDefault();
  if (column >= 0) tap({ source: "key", column, stamp: event.timeStamp });
}

function nextRun(
  { advice, note, lastKind }: TimingRuns["state"],
  audio: GameAudio,
) {
  return advice || note ? lastKind : audio.clock() ? "ear" : "eye";
}

function keyboard(
  deps: TimingScreenDeps,
  runs: TimingRuns,
  tap: ReturnType<typeof tapHandler>,
  readout: () => void,
) {
  const { audio, doc } = deps;
  const { start, stop, state } = runs;
  return (event: KeyboardEvent) => {
    if (ignoreKey(doc, event)) return;
    const { run } = state;
    const target = event.target;
    // Enter on a link or a button is that control's.
    const control =
      target instanceof Element && target.closest("a, button, summary");
    if (event.code === "Enter" && !run && !control) {
      event.preventDefault();
      start(nextRun(state, audio));
      return readout();
    }
    if (event.code === "Escape" && run) {
      // This Escape is the run's: it is not also the page's Back.
      event.preventDefault();
      stop();
      return readout();
    }
    playKey(event, deps.prefs(), !!control, tap);
  };
}

function stepLoop(live: Run, audio: GameAudio) {
  const loop = live.loop;
  loop?.frame();
  if (loop && loop.run > 0 && !audio.clock()?.running && loop.over) {
    // The sound stopped after the last tick had left: the run is whole, bar the taps still to come.
    return "finished";
  }
  // The audio clock stopped under the run (the page was hidden): its ticks are gone, or started over.
  if (loop && (loop.run > 1 || (loop.run === 1 && loop.origin === undefined)))
    return "interrupted";
  // By eye the click is there and cannot be heard.
  live.song?.shape(live.kind === "eye" ? 0 : 1, 0);
  return "running";
}

function checkLastTick(
  live: Run,
  heard: number,
  { soundOn, finish, abort }: TimingRuns,
) {
  // The run is over a moment after its last counted tick, before another one sounds.
  const beat = beatS(live.bpm) * 1000;
  if (live.kind === "ear" && heard > RUN_COUNT_IN * beat && !soundOn())
    live.deaf = true;
  if (
    heard >
    (RUN_COUNT_IN + live.ticks - 1) * beat + Math.min(200, beat * 0.45)
  ) {
    if (live.deaf)
      abort(
        "The sound was off during the run, so nothing was measured by ear. Turn it on and run again, or check the picture by eye.",
      );
    else finish(live);
    return true;
  }
  return false;
}

function sampleClocks(
  { songClock, frameLead, probe }: Clocks,
  { timestamp, began }: { timestamp: number; began: number },
) {
  probe.frameStart(timestamp, began);
  frameLead.frame(timestamp);
  songClock.sample();
  const mapping = songClock.mapping();
  if (mapping) probe.clock(mapping.reading, mapping.smoothed);
  if (mapping?.pairedMs !== undefined) probe.pair(mapping.pairedMs);
  return mapping;
}

function frameState(
  { state, soundOn }: TimingRuns,
  live: Run | undefined,
  heard: number | undefined,
  mapping: ReturnType<typeof sampleClocks>,
) {
  return {
    mine: undefined,
    running: heard !== undefined,
    audible:
      live?.kind === "ear" &&
      soundOn() &&
      live.loop?.origin !== undefined &&
      mapping !== undefined,
    epoch: state.generation,
    song: `ticks-${state.bpm}`,
    title: `STEADY CLICK ${state.bpm / 60} / s`,
  };
}

function screenFrames(
  deps: TimingScreenDeps,
  clocks: Clocks,
  runs: TimingRuns,
  view: {
    draw: ReturnType<typeof createTimingLane>;
    lab: TimingLab;
    readout: () => void;
  },
) {
  const { win, audio } = deps;
  const { probe } = clocks;
  const { draw, lab, readout } = view;
  const { state, position } = runs;
  let shown = 0,
    raf = 0;
  function frame(timestamp: number) {
    if (state.disposed) return;
    // Asked first, so one bad frame cannot stop the drawing for good.
    raf = win.requestAnimationFrame(frame);
    const began = deps.now();
    const mapping = sampleClocks(clocks, { timestamp, began });
    const live = state.run;
    if (live) {
      const step = stepLoop(live, audio);
      if (step === "finished") {
        runs.finish(live);
        shown = 0;
        return readout();
      }
      if (step === "interrupted")
        return runs.abort("The sound stopped during the run. Run it again.");
    }
    const heard = position(timestamp);
    draw(heard, began);
    const done = deps.now();
    probe.frameEnd(done);
    lab.frame(began, done, frameState(runs, live, heard, mapping));
    if (live && heard !== undefined && checkLastTick(live, heard, runs))
      shown = 0;
    if (done - shown > 100) {
      shown = done;
      readout();
    }
  }
  readout();
  raf = win.requestAnimationFrame(frame);
  return () => win.cancelAnimationFrame(raf);
}

export function createTimingScreen(deps: TimingScreenDeps): TimingScreen {
  const { doc, audio } = deps;
  const clocks = timingClocks(deps);
  const runs = timingRuns(deps, clocks.songClock, () => lab, readout);
  const { state, start, stop, position, setRate, seconds } = runs;
  const page = timingControls(
    doc,
    {
      start,
      apply: runs.apply,
      cancel() {
        stop();
        readout();
      },
      rate(rate) {
        setRate(rate);
        readout();
      },
    },
    seconds,
  );
  const { element, field, canvas } = page;
  const lab: TimingLab = screenLab(deps, clocks, runs, readout);
  element.append(field, lab.element);
  function readout() {
    const clock = audio.clock();
    const heard = state.run ? position(deps.now()) : undefined;
    page.readout(state, heard, clock, runs.soundOn);
  }
  const tap = tapHandler(deps, clocks.probe, lab, runs);
  const onKey = keyboard(deps, runs, tap, readout);
  const onPointer = (event: PointerEvent) => {
    // Any finger or the main mouse button; a right click is not a tap.
    if (event.button > 0) return;
    event.preventDefault();
    tap({ source: "touch", column: ARROW, stamp: event.timeStamp });
  };
  doc.addEventListener("keydown", onKey);
  canvas.addEventListener("pointerdown", onPointer);
  const draw = createTimingLane(deps, canvas, clocks.frameLead, state);
  const stopFrames = screenFrames(deps, clocks, runs, { draw, lab, readout });
  return {
    element,
    snapshot: lab.snapshot,
    logText: lab.logText,
    state() {
      const { run, advice, bpm } = state;
      return {
        phase: run ? "run" : advice ? "result" : "idle",
        bpm,
        kind: run?.kind,
        heardMs: run ? position(deps.now()) : undefined,
        countIn: RUN_COUNT_IN,
        ticks: run?.ticks ?? Math.max(1, Math.round(seconds / beatS(bpm))),
        advice,
      };
    },
    dispose() {
      state.disposed = true;
      stopFrames();
      stop();
      doc.removeEventListener("keydown", onKey);
      canvas.removeEventListener("pointerdown", onPointer);
      runs.release();
      lab.dispose();
    },
  };
}
