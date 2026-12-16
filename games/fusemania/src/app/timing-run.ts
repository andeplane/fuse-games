import type { ClockedSong } from "fuse-ui/game-audio";
import {
  DEFAULT_CLICK_RATE,
  beatS,
  clickRateOf,
  lapWav,
} from "./click-track.js";
import type { SongClock } from "./song-clock.js";
import { createTickLoop, type TickLoop } from "./tick-loop.js";
import { adviseRun, type TimingAdvice } from "./timing-advice.js";
import type { TimingLab } from "./timing-lab.js";
import type { TimingScreenDeps } from "./timing-screen.js";
import { meanOf } from "./timing-session.js";

/** Seconds of counted ticks in a run. */
export const RUN_S = 30;
/** Ticks before the counted ones: time to find the pulse. Taps on them are shown and not counted. */
export const RUN_COUNT_IN = 4;

export const signed = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(Math.round(value))}`;
const EMPTY_TAP_STATS = meanOf([]);
export interface Run {
  kind: "ear" | "eye";
  bpm: number;
  /** Counted ticks. */
  ticks: number;
  /** The click, once its lap has been decoded; a silent page has none. */
  loop: TickLoop | undefined;
  song: ClockedSong | undefined;
  /** With no audio clock at all (`?mute`), the page time of tick 0. */
  silentFrom: number;
  /** Counted taps as they were heard, ms from the first counted tick, and what the judge made of them. */
  taps: number[];
  errors: number[];
  tapStats: ReturnType<typeof meanOf>;
  /** Ticks already tapped: a second tap on one is not another measurement. */
  hit: Set<number>;
  last: { offMs: number; judgment: number; at: number } | undefined;
  /** A run by ear had its sound off while ticks were counted: its taps were not by ear. */
  deaf: boolean;
}

export interface TimingState {
  bpm: number;
  run: Run | undefined;
  /** The lab distinguishes each run's ticks by generation. */
  generation: number;
  advice: TimingAdvice | undefined;
  lastKind: Run["kind"];
  lastTapStats: Run["tapStats"];
  note: string;
  /** The lag the newest by-ear run found, with the offsets it was found under. */
  earLag: { ms: number; audioMs: number } | undefined;
  litUntil: number;
  disposed: boolean;
}

function createState(deps: TimingScreenDeps): TimingState {
  return {
    bpm: clickRateOf(deps.bpm ?? DEFAULT_CLICK_RATE) ?? DEFAULT_CLICK_RATE,
    run: undefined,
    generation: 0,
    advice: undefined,
    lastKind: "ear",
    lastTapStats: EMPTY_TAP_STATS,
    note: "",
    earLag: undefined,
    litUntil: 0,
    disposed: false,
  };
}

function applyAdvice(
  state: TimingState,
  lab: TimingLab,
  offsets: () => { audioMs: number; inputMs: number; visualMs: number },
  readout: () => void,
) {
  const { advice, lastKind } = state;
  const set = advice?.apply;
  if (!set) return;
  const before = offsets();
  lab.apply(set);
  const after = offsets();
  state.note = [
    after.audioMs !== before.audioMs
      ? `Audio offset set to ${signed(after.audioMs)} ms.`
      : "",
    after.inputMs !== before.inputMs
      ? `Input offset set to ${signed(after.inputMs)} ms.`
      : "",
    after.visualMs !== before.visualMs
      ? `Visual offset set to ${signed(after.visualMs)} ms.`
      : "",
    lastKind === "ear"
      ? "Run it again to check, then check the picture."
      : "Run it again to check.",
  ]
    .filter(Boolean)
    .join(" ");
  // The lag by ear is the offset that was just set: a by-eye run is compared with that.
  if (lastKind === "ear") state.earLag = undefined;
  state.advice = undefined;
  readout();
}

function finishRun(
  state: TimingState,
  done: Run,
  lab: TimingLab,
  now: { audioMs: number; inputMs: number; visualMs: number },
) {
  const { earLag, generation } = state;
  const advice = adviseRun(
    {
      kind: done.kind,
      taps: done.taps,
      beatMs: beatS(done.bpm) * 1000,
      ticks: done.ticks,
    },
    now,
    // A lag found under another audio offset is not this picture's.
    earLag?.audioMs === now.audioMs ? earLag.ms : undefined,
  );
  state.advice = advice;
  if (done.kind === "ear" && advice.verdict !== "few")
    state.earLag =
      advice.verdict === "scattered"
        ? undefined
        : { ms: advice.lagMs, audioMs: now.audioMs };
  state.lastKind = done.kind;
  state.lastTapStats = done.tapStats;
  // Everything the advice was made from, for whoever reads the session afterwards.
  lab.record("result", {
    run: generation,
    by: done.kind,
    bpm: done.bpm,
    ticks: done.ticks,
    offsets: now,
    ...advice,
    taps: done.taps.map((tap) => Math.round(tap * 10) / 10),
  });
}

function clickAudio(audio: TimingScreenDeps["audio"], state: TimingState) {
  const laps = new Map<number, string>();
  const lapUrl = (rate: number) => {
    let url = laps.get(rate);
    if (!url) {
      url = URL.createObjectURL(
        new Blob([lapWav(rate)], { type: "audio/wav" }),
      );
      laps.set(rate, url);
    }
    return url;
  };
  return {
    load(next: Run, abort: (reason: string) => void) {
      const rate = next.bpm;
      // By eye the ticks still run on the audio clock where there is one, with the click turned all the way down:
      // the arrows are then exactly where a song's arrows would be.
      if (audio.clock())
        void audio.loadSong(lapUrl(rate)).then((song) => {
          // A run that was stopped while its click was loading is not this one any more.
          if (state.disposed || state.run !== next) return;
          if (!song) return abort("The click could not be loaded. Try again.");
          next.song = song;
          next.loop = createTickLoop({
            clock: () => audio.clock(),
            song,
            bpm: rate,
            count: RUN_COUNT_IN + next.ticks,
          });
        });
    },
    release() {
      for (const url of laps.values()) URL.revokeObjectURL(url);
    },
  };
}
export function timingRuns(
  deps: TimingScreenDeps,
  songClock: SongClock,
  lab: () => TimingLab,
  readout: () => void,
) {
  const { audio } = deps;
  const state = createState(deps);
  const seconds = deps.seconds && deps.seconds > 0 ? deps.seconds : RUN_S;
  const click = clickAudio(audio, state);
  /** Whether a click would be heard: sound on, and not turned all the way down. */
  const soundOn = () => audio.audible && audio.prefs.music > 0;
  const stop = () => {
    state.run?.loop?.stop();
    state.run = undefined;
  };
  const start = (kind: "ear" | "eye") => {
    stop();
    audio.unlock();
    const turn = ++state.generation,
      rate = state.bpm,
      next: Run = {
        kind,
        bpm: rate,
        ticks: Math.max(1, Math.round(seconds / beatS(rate))),
        loop: undefined,
        song: undefined,
        silentFrom: deps.now() + 500,
        taps: [],
        errors: [],
        tapStats: EMPTY_TAP_STATS,
        hit: new Set(),
        last: undefined,
        deaf: false,
      };
    state.run = next;
    state.advice = undefined;
    state.note = "";
    lab().record("run", {
      run: turn,
      by: kind,
      bpm: rate,
      ticks: next.ticks,
      countIn: RUN_COUNT_IN,
      offsets: offsets(),
    });
    click.load(next, abort);
  };
  /** Ends the run with no result, and says why. */
  const abort = (why: string) => {
    stop();
    state.advice = undefined;
    state.lastTapStats = EMPTY_TAP_STATS;
    state.note = why;
    readout();
  };
  /** The heard position at page time `at`, in ms from tick 0 of the run. */
  const position = (at: number): number | undefined => {
    const { run } = state;
    if (!run) return undefined;
    if (!audio.clock()) return at - run.silentFrom;
    const origin = run.loop?.origin,
      heard = songClock.audioTime(at);
    return origin === undefined || heard === undefined
      ? undefined
      : (heard - origin) * 1000;
  };
  const offsets = () => {
    const prefs = deps.prefs();
    return {
      audioMs: prefs.audioMs,
      inputMs: prefs.offsetMs,
      visualMs: prefs.visualMs,
    };
  };
  const finish = (done: Run) => {
    finishRun(state, done, lab(), offsets());
    stop();
  };
  const setRate = (rate: number) => {
    const next = clickRateOf(rate);
    if (next === undefined || next === state.bpm) return;
    state.bpm = next;
    if (state.run) start(state.run.kind);
  };
  return {
    start,
    stop,
    finish,
    abort,
    position,
    soundOn,
    state,
    seconds,
    setRate,
    apply: () => applyAdvice(state, lab(), offsets, readout),
    release: click.release,
  };
}

export type TimingRuns = ReturnType<typeof timingRuns>;
