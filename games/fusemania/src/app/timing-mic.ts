import { CLICK_HZ, nearestTick } from "./click-track.js";
import type { MicView, ScopeTrace, TimingPanel } from "./debug-timing.js";
import {
  createMicAnalyser,
  createMicSession,
  type MicAnalyser,
  type MicSession,
} from "./mic.js";
import {
  listMics,
  openMic,
  wirelessMic,
  type MicCapture,
  type MicDevice,
} from "./mic-capture.js";
import type { TimingLabDeps } from "./timing-lab.js";
import type { TimingLog } from "./timing-session.js";

/** A steady click the page plays with no song around it. */
export interface TickTrack {
  bpm: number;
  /** Counts the click's starts: the ticks of one run are not the next one's. */
  run: number;
  /** The heard position now, in ms from tick 0; undefined while nothing sounds. */
  heardMs(): number | undefined;
  /** The audio-clock time (seconds) tick `index` leaves the context at. */
  scheduledAt(index: number): number | undefined;
  /** The index of the last tick that sounds, when the click has an end. */
  last?: number;
}

function captureNote(opened: MicCapture) {
  return [
    wirelessMic(opened.label)
      ? "This is a wireless headset's microphone: it is late and cannot hear the keyboard. Pick the computer's own."
      : "",
    opened.processing.length
      ? `The browser left ${opened.processing.join(", ")} on: timings may be bent.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function drawScope(
  panel: TimingPanel,
  analyser: MicAnalyser,
  micSession: MicSession,
) {
  const traces: ScopeTrace[] = [];
  for (const heard of micSession.report().recent.slice(-8)) {
    const tick = heard.keyAt - heard.trueMs / 1000,
      from = tick - 0.12,
      to = tick + 0.12;
    if (from < analyser.from) continue;
    traces.push({
      fromMs: (Math.ceil(from / analyser.binS) * analyser.binS - tick) * 1000,
      binMs: analyser.binS * 1000,
      click: analyser.envelope("click", from, to),
      key: analyser.envelope("key", from, to),
      trueMs: heard.trueMs,
      gameMs: heard.gameMs,
    });
  }
  panel.scope(traces);
}

function captureFailure(error: unknown) {
  return error instanceof DOMException && error.name === "NotAllowedError"
    ? "The microphone was not allowed. Allow it for this site and try again."
    : `The microphone could not be opened (${error instanceof Error ? error.name : "error"}).`;
}

function chooseDefault(
  opened: MicCapture,
  devices: MicDevice[],
  device: string | undefined,
) {
  // A wireless headset's microphone is late and cannot hear the keyboard: take the computer's own when it was
  // only the default and another is there.
  const better = devices.find((each) => !wirelessMic(each.label));
  return !device && wirelessMic(opened.label) ? better : undefined;
}

function captureInput(
  { audio, win }: TimingLabDeps,
  log: TimingLog,
  onStop: () => void,
) {
  // ---- the microphone ----
  let capture: MicCapture | undefined,
    analyser: MicAnalyser | undefined,
    micState: "off" | "asking" | "on" | "failed" = "off",
    micNote = "",
    micDevices: MicDevice[] = [],
    micDevice = "",
    /** Counts starts and stops, so a microphone that arrives after it was turned off (or asked for again) is closed. */
    micTurn = 0;
  const stopMic = () => {
    micTurn++;
    capture?.stop();
    capture = undefined;
    analyser = undefined;
    micState = "off";
    onStop();
  };
  const connected = (
    opened: MicCapture,
    heard: MicAnalyser,
    device?: string,
  ) => {
    capture = opened;
    analyser = heard;
    micDevice =
      micDevices.find((each) => each.label === opened.label)?.id ??
      device ??
      "";
    micState = "on";
    micNote = captureNote(opened);
    // Not the microphone's name: a headset is often named after its owner.
    log.add("mic", {
      on: true,
      wireless: wirelessMic(opened.label),
      reportedMs: opened.reportedMs,
      processing: opened.processing,
      sampleRate: opened.sampleRate,
    });
  };
  const failed = (error: unknown) => {
    micState = "failed";
    micNote = captureFailure(error);
    log.add("mic", { on: false, error: micNote });
  };
  function prepare() {
    stopMic();
    const turn = micTurn;
    const context = audio.context?.(),
      media = win.navigator.mediaDevices;
    if (!(context instanceof AudioContext) || !media?.getUserMedia) {
      micState = "failed";
      micNote = audio.forcedMute
        ? "This page is muted (?mute): the microphone listens on the audio clock, which is off."
        : "This browser gives a page no microphone.";
      return;
    }
    micState = "asking";
    micNote = "";
    return { context, media, turn };
  }
  const startMic = async (device?: string) => {
    const ready = prepare();
    if (!ready) return;
    const { context, media, turn } = ready;
    try {
      audio.unlock();
      const heard = createMicAnalyser({
        sampleRate: context.sampleRate,
        clickHz: CLICK_HZ,
      });
      const listen = (id?: string) =>
        openMic(
          context,
          media,
          (samples, first) => heard.push(samples, first),
          id,
        );
      let opened = await listen(device);
      if (turn !== micTurn) return opened.stop();
      micDevices = await listMics(media);
      if (turn !== micTurn) return opened.stop();
      const better = chooseDefault(opened, micDevices, device);
      if (better) {
        opened.stop();
        opened = await listen(better.id);
        if (turn !== micTurn) return opened.stop();
      }
      connected(opened, heard, device);
    } catch (error) {
      if (turn !== micTurn) return;
      failed(error);
    }
  };
  return {
    startMic,
    stopMic,
    get analyser() {
      return analyser;
    },
    details() {
      return {
        state: micState,
        note: micNote,
        label: capture?.label ?? "",
        reportedMs: capture?.reportedMs,
        devices: micDevices,
        device: micDevice,
      };
    },
  };
}

export function createTimingMic(deps: TimingLabDeps, log: TimingLog) {
  let micSession: MicSession | undefined,
    micBpm: number | undefined,
    named = -1,
    micLevel = 0;
  const input = captureInput(deps, log, () => {
    micSession = undefined;
    micBpm = undefined;
    named = -1;
  });
  /** Tells the microphone which ticks are coming, a few seconds ahead, on the schedule the click was started with. */
  const nameClicks = (track: TickTrack) => {
    const bpm = track.bpm,
      heardMs = track.heardMs();
    const { analyser } = input;
    if (!analyser || heardMs === undefined) return;
    if (micBpm !== bpm || !micSession) {
      micBpm = bpm;
      micSession = createMicSession(analyser, 60 / bpm, {
        click: (index, tripMs) => log.add("tick", { index, tripMs }),
        heard: (press) => log.add("heard", { ...press }),
      });
      named = -1;
    }
    const beat = 60000 / bpm;
    const from = Math.max(named + 1, nearestTick(bpm, heardMs - 500).index);
    const last = track.last ?? Number.POSITIVE_INFINITY;
    for (
      let index = from;
      index <= last && index * beat <= heardMs + 3000;
      index++
    ) {
      const at = track.scheduledAt(index);
      if (at === undefined) break;
      micSession.expectClick({ index, at });
      named = index;
    }
  };
  let scoped = 0;
  return {
    stopMic: input.stopMic,
    startMic: input.startMic,
    get session() {
      return micSession;
    },
    reset() {
      micSession?.reset();
      named = -1;
    },
    view(): MicView {
      const details = input.details();
      return {
        state: details.state,
        note: details.note,
        label: details.label,
        reportedMs: details.reportedMs,
        level: micLevel,
        report: micSession?.report(),
        devices: details.devices,
        device: details.device,
      };
    },
    listen(track: TickTrack | undefined, audible: boolean) {
      const { analyser } = input;
      if (analyser) {
        micLevel = Math.max(analyser.level(), micLevel * 0.9);
        if (track && audible) nameClicks(track);
        // Also after the click has ended: its last ticks and presses are still on their way in.
        micSession?.settle();
      }
    },
    scope(panel: TimingPanel, done: number) {
      const { analyser } = input;
      if (analyser && micSession && done - scoped > 100) {
        scoped = done;
        drawScope(panel, analyser, micSession);
      }
    },
  };
}
