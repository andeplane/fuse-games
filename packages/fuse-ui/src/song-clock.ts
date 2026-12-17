import type {
  AudioClock,
  AudioLike,
  BufferLike,
  BufferSourceLike,
  ClockedSong,
  GainLike,
  GameAudio,
  GameAudioDependencies,
  NodeLike,
  PannerLike,
  ParamLike,
} from "./game-audio.js";
/** How long a `ClockedSong.shape` takes to arrive, in seconds. */
export const SHAPE_EASE = 0.04;
/** Decoded songs kept for replay; a decoded song is tens of megabytes, so only the latest few stay. */
export const SONG_CACHE = 3;

interface ClockOutput {
  readonly duckBus: GainLike | undefined;
  readonly clocked: Set<ClockedSong>;
  syncMusic(): void;
}
function connectShaper(audio: AudioLike, duckBus: GainLike) {
  const gain = audio.createGain(),
    panner = audio.createStereoPanner?.();
  gain.gain.value = 1;
  if (panner) {
    panner.pan.value = 0;
    gain.connect(panner);
    panner.connect(duckBus);
  } else gain.connect(duckBus);
  return { gain, panner };
}
function songShape(
  audio: AudioLike,
  output: ClockOutput,
  current: () => BufferSourceLike | undefined,
) {
  // The song's own way to the music bus, made on the first `shape`: a gain, then a panner where there is one.
  let shaper: { gain: GainLike; panner: PannerLike | undefined } | undefined;
  let shaped = { level: 1, pan: 0 };
  const way = (): NodeLike | undefined => shaper?.gain ?? output.duckBus;
  const ease = (param: ParamLike, value: number) => {
    const now = audio.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + SHAPE_EASE);
  };
  // A song that stops or runs out is itself again at once, so the next play never starts faded or to one side.
  const unshape = () => {
    shaped = { level: 1, pan: 0 };
    if (!shaper) return;
    for (const [param, value] of [
      [shaper.gain.gain, 1],
      [shaper.panner?.pan, 0],
    ] as const) {
      if (!param) continue;
      param.cancelScheduledValues(audio.currentTime);
      param.value = value;
    }
  };
  function shape(level: number, pan: number) {
    const to = {
      level: Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 1,
      pan: Number.isFinite(pan) ? Math.min(1, Math.max(-1, pan)) : 0,
    };
    if (to.level === shaped.level && to.pan === shaped.pan) return;
    if (!shaper) {
      // Nothing is in the way of a song that was never shaped.
      const { duckBus } = output;
      if (!duckBus) return;
      shaper = connectShaper(audio, duckBus);
      const source = current();
      if (source) {
        source.disconnect();
        source.connect(shaper.gain);
      }
    }
    shaped = to;
    ease(shaper.gain.gain, to.level);
    if (shaper.panner) ease(shaper.panner.pan, to.pan);
  }
  return { way, unshape, shape };
}
function playbackStart(now: number, at: number, offset: number) {
  let when = at,
    from = offset;
  if (from < 0) {
    when -= from;
    from = 0;
  }
  if (when < now) {
    from += now - when;
    when = now;
  }
  return { when, from };
}
function clockedSong(
  audio: AudioLike,
  buffer: BufferLike,
  output: ClockOutput,
): ClockedSong {
  const { clocked, syncMusic } = output;
  let source: BufferSourceLike | undefined;
  const { way, unshape, shape } = songShape(audio, output, () => source);
  const release = () => {
    clocked.delete(song);
    syncMusic();
  };
  const song: ClockedSong = {
    duration: buffer.duration,
    get playing() {
      return source !== undefined;
    },
    play(at, offset) {
      const old = source;
      source = undefined;
      if (old) {
        old.onended = null;
        old.stop();
        old.disconnect();
      }
      const { when, from } = playbackStart(audio.currentTime, at, offset);
      const { duckBus } = output;
      // Past the end, or a time that is not a number: nothing to play.
      if (!duckBus || !(from < buffer.duration) || !Number.isFinite(when)) {
        if (old) release();
        return;
      }
      const next = audio.createBufferSource();
      next.buffer = buffer;
      next.connect(way() ?? duckBus);
      next.onended = () => {
        if (source !== next) return;
        source = undefined;
        next.disconnect();
        unshape();
        release();
      };
      next.start(when, from);
      source = next;
      clocked.add(song);
      syncMusic();
    },
    stop() {
      const old = source;
      if (!old) return;
      source = undefined;
      old.onended = null;
      old.stop();
      old.disconnect();
      unshape();
      release();
    },
    shape,
  };
  return song;
}
function clockOf(audio: AudioLike, active: () => boolean): AudioClock {
  const known = (seconds: number | undefined) =>
    typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
      ? Math.min(1, seconds)
      : undefined;
  return {
    now: () => audio.currentTime,
    latency: () => known(audio.outputLatency) ?? known(audio.baseLatency) ?? 0,
    latencies: () => ({
      base: known(audio.baseLatency),
      output: known(audio.outputLatency),
    }),
    output: () => {
      const stamp = audio.getOutputTimestamp?.(),
        contextTime = stamp?.contextTime,
        performanceTime = stamp?.performanceTime;
      return typeof contextTime === "number" &&
        typeof performanceTime === "number" &&
        Number.isFinite(contextTime) &&
        Number.isFinite(performanceTime) &&
        contextTime > 0 &&
        performanceTime > 0
        ? { contextTime, performanceTime }
        : undefined;
    },
    get running() {
      return active() && audio.state === "running";
    },
  };
}
interface ClockSession extends ClockOutput {
  deps: GameAudioDependencies;
  ensure(): AudioLike | undefined;
  active(): boolean;
}
export function clockedMusic(
  output: ClockSession,
): Pick<GameAudio, "clock" | "loadSong"> {
  const { ensure, active, deps } = output;
  let clockView: AudioClock | undefined;
  const decoded = new Map<string, Promise<ClockedSong | undefined>>();
  return {
    clock() {
      const audio = ensure();
      if (!audio) return undefined;
      clockView ??= clockOf(audio, active);
      return clockView;
    },
    loadSong(url) {
      const audio = ensure(),
        fetchAudio = deps.fetchAudio;
      if (!audio || !fetchAudio) return Promise.resolve(undefined);
      const cached = decoded.get(url);
      if (cached) {
        // Asked for again: it is the latest once more.
        decoded.delete(url);
        decoded.set(url, cached);
        return cached;
      }
      const pending: Promise<ClockedSong | undefined> = Promise.resolve()
        .then(() => fetchAudio(url))
        .then((data) => audio.decodeAudioData(data))
        .then(
          (buffer) => clockedSong(audio, buffer, output),
          () => {
            // A failure is not remembered, so asking again tries again.
            if (decoded.get(url) === pending) decoded.delete(url);
            return undefined;
          },
        );
      decoded.set(url, pending);
      for (const oldest of decoded.keys()) {
        if (decoded.size <= SONG_CACHE) break;
        decoded.delete(oldest);
      }
      return pending;
    },
  };
}
