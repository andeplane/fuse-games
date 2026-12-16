import type { GameAudio } from "fuse-ui/game-audio";
import {
  BOO,
  MARVELOUS,
  STAR,
  isAttack,
  type PlayerView,
} from "../engine/index.js";
import { placeLag } from "./calibration.js";
import { createTimingMic, type TickTrack } from "./timing-mic.js";
export type { TickTrack } from "./timing-mic.js";
import {
  createTimingPanel,
  type OffsetKey,
  type TimingView,
} from "./debug-timing.js";
import type { FrameLead } from "./frame-lead.js";
import type { LatencyContext, LatencyProbe } from "./latency.js";
import { micUsable } from "./mic.js";
import {
  MAX_AUDIO_MS,
  MAX_OFFSET_MS,
  MAX_VISUAL_MS,
  type Prefs,
} from "./prefs.js";
import type { SongClock } from "./song-clock.js";
import {
  TIMING_LOG_PATH,
  createErrorBucket,
  createLogWriter,
  createPressLog,
  createTimingLog,
  isLocalHost,
  meanOf,
  type PressRecord,
} from "./timing-session.js";

/**
 * The timing lab: the page's glue between what is measured (the latency probe, the audio clock, every press), a
 * microphone, the panel that shows it and the log an agent can read afterwards. It has two homes. The Timing
 * screen (`timing-screen.ts`, `mode: "screen"`) is where a player sets the offsets: it plays a steady click
 * (`ticks`), judges the taps itself and reports them with `judged`. A `?debugtiming` game (`mode: "game"`) shows
 * the same panel beside a real song, with the judgments read from the player's picture; there is no click there, so
 * no microphone either. It is loaded only where it is shown, so a player's game carries none of it.
 */
export interface TimingLabDeps {
  mode: "screen" | "game";
  doc: Document;
  win: Window;
  audio: GameAudio;
  songClock: SongClock;
  probe: LatencyProbe;
  frameLead: FrameLead;
  prefs(): Prefs;
  setPrefs(next: Prefs): void;
  latencyContext(): LatencyContext;
  /** The click being played, on the Timing screen. */
  ticks?(): TickTrack | undefined;
  /** The rate the Timing screen's next run plays at, while none is running. */
  rate?(): number;
  /** Changes the click's rate. */
  setRate?(bpm: number): void;
  /** Leaves a game for the Timing screen. */
  openScreen?(): void;
  /** Opens the panel's details on the Timing screen, where they start folded away. */
  details?: boolean;
  now(): number;
}
/** A tap the Timing screen judged against its click. */
export interface JudgedTap {
  /** The position the tap was judged at (the press's `songMs`), its judgment and its distance from the tick, ms. */
  at: number;
  judgment: number;
  offMs: number;
  /** Whether the click could be heard: without it the tap was made by eye. */
  by: "ear" | "eye";
}
export interface FrameState {
  /** This device's own player in the picture, when it has one. */
  mine: PlayerView | undefined;
  /** A song is running, and its position comes from the audio clock. */
  running: boolean;
  audible: boolean;
  /** The match, so a new one starts the counting over. */
  epoch: number;
  song: string;
  title: string;
}
export interface TimingLab {
  element: HTMLElement;
  /**
   * A press was handled: its stamp, when the listener ran, the song time it was judged at, and its tick slack. On
   * the Timing screen `tick` is the click it was made for and how far after it the page put the press.
   */
  press(
    press: Omit<PressRecord, "id" | "frameMs" | "drawnMs">,
    tick?: { index: number; offMs: number },
  ): void;
  /** The Timing screen judged a tap. */
  judged(tap: JudgedTap): void;
  /** Writes a line of the screen's own to the session log: a run starting, a run's result. */
  record(kind: string, data: Record<string, unknown>): void;
  /** Sets offsets (clamped, saved and logged): what a run on the Timing screen advised. */
  apply(offsets: {
    audioMs?: number;
    inputMs?: number;
    visualMs?: number;
  }): void;
  /** A frame was drawn: `now` is its start and `done` the end of its drawing, on the page's clock. */
  frame(now: number, done: number, state: FrameState): void;
  /** Everything the session knows, for the console and for a script driving the page. */
  snapshot(): TimingView;
  logText(): string;
  /** The room is gone: the microphone is let go, what is left of the log is written, the panel leaves the page. */
  dispose(): void;
}

const clamp = (value: number, max: number) =>
  Math.max(-max, Math.min(max, Math.round(value)));
const judgedTotal = (player: PlayerView) => {
  let sum = 0;
  for (let judgment = MARVELOUS; judgment <= BOO; judgment++)
    sum += player.counts[judgment] ?? 0;
  return sum;
};

function liveJudgments(
  audio: GameAudio,
  judge: (
    at: number,
    judgment: number,
    offMs: number,
    by: "ear" | "eye" | "room",
    counts: boolean,
  ) => void,
) {
  let run = "",
    seen = -1;
  return (next: FrameState) => {
    const mine = next.mine;
    if (!mine || mine.bot || !next.running) return;
    const total = judgedTotal(mine),
      key = String(next.epoch);
    const newlyJudged = key === run && total > seen;
    run = key;
    seen = total;
    if (!newlyJudged || !(mine.judged >= MARVELOUS && mine.judged <= BOO))
      return;
    const at = mine.judgedAt;
    const bent = mine.effects.some(
      (effect) =>
        (effect[0] === STAR || isAttack(effect[0])) &&
        effect[1] <= at + 250 &&
        at - 250 < effect[2],
    );
    judge(
      at,
      mine.judged,
      mine.judgedOff,
      !next.audible ? "room" : audio.prefs.muted ? "eye" : "ear",
      !bent,
    );
  };
}

function startSession(deps: TimingLabDeps) {
  const { win, songClock } = deps;
  const session = `${new Date().toISOString().replace(/[:.]/g, "-").toLowerCase()}`;
  const log = createTimingLog(session, deps.now);
  const local = isLocalHost(win.location.hostname);
  const file = `timing-logs/fusemania-${session}.jsonl`;
  const writer = createLogWriter(log, async (lines) => {
    if (!local) return false;
    const response = await win.fetch(
      `${TIMING_LOG_PATH}?game=fusemania&session=${session}`,
      {
        method: "POST",
        headers: { "content-type": "application/x-ndjson" },
        body: `${lines.join("\n")}\n`,
      },
    );
    return response.ok;
  });
  const presses = createPressLog(),
    ear = createErrorBucket(),
    eye = createErrorBucket();
  const starts = songClock.starts;
  const mic = createTimingMic(deps, log);
  return {
    deps,
    log,
    session,
    local,
    file,
    writer,
    presses,
    ear,
    eye,
    starts,
    mic,
  };
}
type Session = ReturnType<typeof startSession>;

function labControls(sessionData: Session) {
  const { deps, ear, eye, presses, mic, log, session } = sessionData;
  const { probe, doc, win } = deps;
  // ---- offsets ----
  const offsets = () => {
    const prefs = deps.prefs();
    return {
      audioMs: prefs.audioMs,
      inputMs: prefs.offsetMs,
      visualMs: prefs.visualMs,
    };
  };
  const setOffsets = (next: Partial<ReturnType<typeof offsets>>) => {
    const before = offsets(),
      prefs = deps.prefs(),
      after = {
        audioMs: clamp(next.audioMs ?? before.audioMs, MAX_AUDIO_MS),
        inputMs: clamp(next.inputMs ?? before.inputMs, MAX_OFFSET_MS),
        visualMs: clamp(next.visualMs ?? before.visualMs, MAX_VISUAL_MS),
      };
    if (
      after.audioMs === before.audioMs &&
      after.inputMs === before.inputMs &&
      after.visualMs === before.visualMs
    )
      return;
    deps.setPrefs({
      ...prefs,
      audioMs: after.audioMs,
      offsetMs: after.inputMs,
      visualMs: after.visualMs,
    });
    // What was measured under the old offsets says nothing about the new ones.
    eye.reset();
    if (after.audioMs !== before.audioMs || after.inputMs !== before.inputMs) {
      ear.reset();
      mic.reset();
    }
    log.add("offsets", after);
  };
  const place = (totalMs: number) => {
    const placed = placeLag(totalMs, deps.prefs().audioMs, {
      input: MAX_OFFSET_MS,
      audio: MAX_AUDIO_MS,
    });
    setOffsets({ inputMs: placed.offsetMs, audioMs: placed.audioMs });
  };

  const centre = () => {
    if (ear.values().length > 0)
      place(deps.prefs().offsetMs + meanOf(ear.values()).mean);
  };
  const panel = createTimingPanel(
    doc,
    {
      nudge(key: OffsetKey, by: number) {
        setOffsets({ [key]: offsets()[key] + by });
      },
      set(key: OffsetKey, ms: number) {
        setOffsets({ [key]: ms });
      },
      centre,
      resetHits() {
        ear.reset();
        eye.reset();
        presses.reset();
        probe.reset();
        mic.reset();
      },
      click: (bpm) => deps.setRate?.(bpm),
      openScreen: () => deps.openScreen?.(),
      mic(on, device) {
        if (on) void mic.startMic(device);
        else {
          mic.stopMic();
          log.add("mic", { on: false });
        }
      },
      applyMic() {
        const report = mic.session?.report();
        if (report && micUsable(report))
          place(deps.prefs().offsetMs + report.residualMs.median);
      },
      copy(text) {
        void win.navigator.clipboard?.writeText(text).catch(() => undefined);
      },
      download() {
        const url = URL.createObjectURL(
            new Blob([log.text()], { type: "application/x-ndjson" }),
          ),
          link = doc.createElement("a");
        link.href = url;
        link.download = `fusemania-timing-${session}.jsonl`;
        link.click();
        win.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      },
    },
    { details: deps.details },
  );

  return { panel, offsets, setOffsets };
}

function snapshot(
  sessionData: Session,
  offsets: () => TimingView["offsets"],
  state: FrameState | undefined,
  restarts: number,
): TimingView {
  const { deps, log, writer, presses, ear, eye, mic, file, local } =
    sessionData;
  const { audio, songClock, probe } = deps;
  const mapping = songClock.mapping(),
    context = audio.context?.(),
    track = deps.ticks?.();
  return {
    mode: deps.mode,
    report: probe.report(),
    context: deps.latencyContext(),
    clock: {
      source: !(state?.audible ?? songClock.audible)
        ? "room"
        : (mapping?.source ?? "room"),
      lagMs: mapping?.lagMs ?? 0,
      pairedMs: mapping?.pairedMs,
      sampleRate: context?.sampleRate,
      restarts,
      hz: deps.frameLead.hz,
      leadMs: deps.frameLead.ms,
    },
    offsets: offsets(),
    ear: ear.values(),
    eye: eye.values(),
    presses: presses.recent(40),
    totalPresses: presses.total,
    bent: presses.bent,
    leastSlackMs: presses.leastSlackMs,
    song: state?.title ?? "no song",
    clickBpm: track?.bpm ?? deps.rate?.(),
    mic: mic.view(),
    log: {
      lines: log.size,
      file: writer.state === "writing" ? file : "",
      refused: local && writer.state === "off",
    },
  };
}

function sessionHeader(
  { deps, log, session }: Session,
  offsets: () => TimingView["offsets"],
) {
  const { audio, win } = deps;
  const detail = audio.clock()?.latencies?.();
  log.add("session", {
    id: session,
    agent: win.navigator.userAgent,
    mode: deps.mode,
    flags: [...new URLSearchParams(win.location.search).keys()].filter(
      (key) => key !== "room",
    ),
    pixelRatio: win.devicePixelRatio,
    offsets: offsets(),
    baseMs: detail?.base === undefined ? undefined : detail.base * 1000,
    outputMs: detail?.output === undefined ? undefined : detail.output * 1000,
  });
}

function frameRecorder({ log, writer, presses, deps }: Session) {
  const { audio, songClock } = deps;
  let pressLogged = 0;
  function logPresses() {
    // Presses are written once the frame that shows them has been drawn.
    for (const press of presses.recent(40)) {
      if (
        press.id <= pressLogged ||
        (press.used && press.frameMs === undefined)
      )
        continue;
      pressLogged = press.id;
      log.add("press", {
        id: press.id,
        source: press.source,
        column: press.column,
        stamp: press.stamp,
        handlerMs: press.used ? press.handled - press.stamp : undefined,
        frameMs: press.frameMs,
        drawnMs: press.drawnMs,
        songMs: press.songMs,
        slackMs: press.slackMs,
      });
    }
  }
  function logClock(
    track: TickTrack | undefined,
    next: FrameState,
    now: number,
  ) {
    const mapping = songClock.mapping(),
      latencies = audio.clock()?.latencies?.();
    log.add("clock", {
      source: mapping?.source,
      lagMs: mapping?.lagMs,
      pairedMs: mapping?.pairedMs,
      stepMs:
        mapping === undefined
          ? undefined
          : (mapping.reading - mapping.smoothed) * 1000,
      driftMs: songClock.drift,
      audible: songClock.audible,
      muted: audio.prefs.muted,
      outputMs:
        latencies?.output === undefined ? undefined : latencies.output * 1000,
      hz: deps.frameLead.hz,
      songMs: track
        ? track.heardMs()
        : next.running
          ? songClock.songMs(now)
          : undefined,
    });
    void writer.flush();
  }
  function logSummary(
    next: FrameState,
    snapshot: TimingView,
    restarts: number,
  ) {
    log.add("summary", {
      song: next.song,
      report: snapshot.report,
      ear: meanOf(snapshot.ear),
      eye: meanOf(snapshot.eye),
      presses: presses.total,
      bent: presses.bent,
      leastSlackMs: presses.leastSlackMs,
      restarts,
      mic: snapshot.mic.report
        ? { ...snapshot.mic.report, recent: undefined }
        : undefined,
    });
  }
  return { logPresses, logClock, logSummary };
}

function judgementRecorder({ presses, eye, ear, log, deps }: Session) {
  /** A judgment: put on its press, counted by ear or by eye, and logged. */
  const judge = (
    at: number,
    judgment: number,
    offMs: number,
    by: "ear" | "eye" | "room",
    counts = true,
  ) => {
    const press = presses.judged(at, judgment, offMs);
    if (counts && by !== "room") (by === "eye" ? eye : ear).add(offMs);
    log.add("judged", { press: press?.id, at, judgment, offMs, by });
  };
  return { judge, judgeLive: liveJudgments(deps.audio, judge) };
}

export function createTimingLab(deps: TimingLabDeps): TimingLab {
  const { songClock } = deps;
  const session = startSession(deps);
  const { log, writer, presses, mic } = session;
  let state: FrameState | undefined,
    restarts = 0,
    starts = session.starts,
    /** The match whose song has started: a second start in the same match is a realignment. */
    started = -1;
  const { panel, offsets, setOffsets } = labControls(session);
  sessionHeader(session, offsets);
  const view = () => snapshot(session, offsets, state, restarts);
  const { logPresses, logClock, logSummary } = frameRecorder(session);
  let shown = 0,
    logged = 0,
    probed = 0;
  const { judge, judgeLive } = judgementRecorder(session);
  let tickRun = -1;
  function checkRestarts(track: TickTrack | undefined, next: FrameState) {
    if (track && track.run !== tickRun) {
      tickRun = track.run;
      mic.reset();
      log.add("start", { run: track.run, bpm: track.bpm });
    }
    if (songClock.starts !== starts) {
      if (started === next.epoch) restarts++;
      started = next.epoch;
      starts = songClock.starts;
      mic.reset();
      log.add("start", { starts, restarts, song: next.song });
    }
  }
  return {
    element: panel.element,
    press(press, tick) {
      const record = presses.add(press);
      if (tick && mic.session && record.used) {
        const at = songClock.clockTime(record.stamp);
        if (at !== undefined)
          mic.session.press({ at, click: tick.index, gameMs: tick.offMs });
      }
    },
    judged: (tap) => judge(tap.at, tap.judgment, tap.offMs, tap.by),
    record(kind, data) {
      log.add(kind, data);
      void writer.flush();
    },
    apply: (next) => setOffsets(next),
    frame(now, done, next) {
      state = next;
      presses.frame(now, done);
      const track = deps.ticks?.();
      checkRestarts(track, next);
      judgeLive(next);
      logPresses();
      mic.listen(track, next.audible);
      if (done - logged > 1000) {
        logged = done;
        logClock(track, next, now);
      }
      if (done - probed > 5000) {
        probed = done;
        logSummary(next, view(), restarts);
      }
      if (done - shown > 250) {
        shown = done;
        panel.update(view());
      }
      mic.scope(panel, done);
    },
    snapshot: view,
    logText: () => log.text(),
    dispose() {
      mic.stopMic();
      void writer.flush();
      panel.element.remove();
    },
  };
}
