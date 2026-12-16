/** One envelope bin, in seconds, near enough: a whole number of samples. */
export const BIN_S = 0.00025;
/** Seconds of envelope kept. */
export const KEEP_S = 8;
/** The key band: above the rumble of a desk, below the tick. */
const KEY_LOW_HZ = 350,
  KEY_HIGH_HZ = 2400;
interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}
function biquad(
  kind: "low" | "high" | "band",
  { hz, q, sampleRate }: { hz: number; q: number; sampleRate: number },
): Biquad {
  const w = (2 * Math.PI * hz) / sampleRate,
    cos = Math.cos(w),
    alpha = Math.sin(w) / (2 * q),
    a0 = 1 + alpha;
  const [b0, b1, b2] =
    kind === "low"
      ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
      : kind === "high"
        ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        : [alpha, 0, -alpha];
  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 0,
  };
}
function run(filter: Biquad, x: number): number {
  const y =
    filter.b0 * x +
    filter.b1 * filter.x1 +
    filter.b2 * filter.x2 -
    filter.a1 * filter.y1 -
    filter.a2 * filter.y2;
  filter.x2 = filter.x1;
  filter.x1 = x;
  filter.y2 = filter.y1;
  filter.y1 = y;
  return y;
}
const clear = (filter: Biquad) => {
  filter.x1 = filter.x2 = filter.y1 = filter.y2 = 0;
};

export type Band = "click" | "key";
export interface MicAnalyser {
  /** Samples whose first is frame `firstFrame` of the audio clock. A gap since the last ones is silence. */
  push(samples: Float32Array, firstFrame: number): void;
  /** Seconds one bin lasts. */
  readonly binS: number;
  /** The audio-clock seconds the kept envelope runs from and to; equal while nothing was heard. */
  readonly from: number;
  readonly until: number;
  /** The band's envelope between two audio-clock times, a value per bin; empty where nothing is kept. */
  envelope(band: Band, from: number, to: number): Float32Array;
  /** The band's quiet level: what it reads between sounds. */
  noise(band: Band): number;
  /** The loudest raw sample since the last call: for a level meter, and to see a muted microphone. */
  level(): number;
}

function trackNoise(binS: number) {
  // Quiet level: the lower fifth of the last few seconds' 50 ms peaks.
  const blockBins = Math.round(0.05 / binS),
    blocks = { click: [] as number[], key: [] as number[] },
    blockPeak = { click: 0, key: 0 },
    floors = { click: 0, key: 0 };
  let blockFill = 0;
  const closeBlock = () => {
    for (const band of ["click", "key"] as const) {
      const list = blocks[band];
      list.push(blockPeak[band]);
      if (list.length > 60) list.shift();
      blockPeak[band] = 0;
      const sorted = [...list].sort((a, b) => a - b);
      floors[band] = sorted[Math.floor(sorted.length / 5)] ?? 0;
    }
    blockFill = 0;
  };
  return {
    advance(elapsed: number) {
      blockFill += Math.min(elapsed, blockBins);
      if (blockFill >= blockBins) closeBlock();
    },
    blockPeak,
    noise: (band: Band) => floors[band],
  };
}

function bandEnvelope(filters: Biquad[], size: number) {
  const ring = new Float32Array(size);
  return {
    ring,
    measure(sample: number, slot: number) {
      for (const filter of filters) sample = run(filter, sample);
      const value = Math.abs(sample);
      if (value > ring[slot]!) ring[slot] = value;
      return value;
    },
  };
}

function readBins(
  ring: Float32Array,
  { start, end }: { start: number; end: number },
) {
  if (end < start) return new Float32Array(0);
  const out = new Float32Array(end - start + 1);
  for (let index = start; index <= end; index++)
    out[index - start] = ring[index % ring.length]!;
  return out;
}

function sampleStream(
  filters: Biquad[],
  binFrames: number,
  sample: (value: number, bin: number) => void,
  rewind: () => void,
): MicAnalyser["push"] {
  let next = -1;
  return (samples, firstFrame) => {
    if (!Number.isFinite(firstFrame) || firstFrame < 0) return;
    if (firstFrame !== next) {
      for (const filter of filters) clear(filter);
      // Frames that go back are a new clock: start over.
      if (firstFrame < next) rewind();
    }
    for (let index = 0; index < samples.length; index++) {
      const raw = samples[index]!,
        // One sample that is not a number would stay in the filters for good.
        x = Number.isFinite(raw) ? raw : 0,
        at = Math.floor((firstFrame + index) / binFrames);
      sample(x, at);
    }
    next = firstFrame + samples.length;
  };
}

function binRange(
  { size, binS }: { size: number; binS: number },
  rings: Record<Band, Float32Array>,
  advance: (elapsed: number) => void,
) {
  /** The first bin kept and the one being filled. */
  let first = 0,
    bin = -1;
  const open = (to: number) => {
    if (bin >= 0 && to > bin) advance(to - bin);
    // Bins from the one after `bin` up to `to` start at zero.
    for (let index = Math.max(bin + 1, to - size + 1); index <= to; index++) {
      rings.click[index % size] = 0;
      rings.key[index % size] = 0;
    }
    if (bin < 0 || to - bin >= size) first = to;
    bin = to;
    first = Math.max(first, bin - size + 1);
  };
  return {
    enter(at: number) {
      if (at !== bin) open(at);
    },
    rewind() {
      bin = -1;
    },
    from: () => (bin < 0 ? 0 : first * binS),
    until: () => (bin < 0 ? 0 : (bin + 1) * binS),
    envelope(band: Band, from: number, to: number) {
      if (bin < 0) return new Float32Array(0);
      const start = Math.max(first, Math.ceil(from / binS)),
        end = Math.min(bin, Math.floor(to / binS));
      return readBins(rings[band], { start, end });
    },
  };
}

/** Follows a microphone's two bands. `clickHz` is the tick's pitch. */
export function createMicAnalyser(config: {
  sampleRate: number;
  clickHz: number;
}): MicAnalyser {
  const { sampleRate } = config,
    binFrames = Math.max(1, Math.round(sampleRate * BIN_S)),
    binS = binFrames / sampleRate,
    size = Math.ceil(KEEP_S / binS);
  const filters = {
    click: [
      biquad("band", { hz: config.clickHz, q: 3, sampleRate }),
      biquad("band", { hz: config.clickHz, q: 3, sampleRate }),
    ],
    key: [
      biquad("high", { hz: KEY_LOW_HZ, q: 0.707, sampleRate }),
      biquad("low", { hz: KEY_HIGH_HZ, q: 0.707, sampleRate }),
      biquad("low", { hz: KEY_HIGH_HZ, q: 0.707, sampleRate }),
    ],
  };
  const click = bandEnvelope(filters.click, size);
  const key = bandEnvelope(filters.key, size);
  const rings = { click: click.ring, key: key.ring };
  const { blockPeak, advance, noise } = trackNoise(binS);
  const bins = binRange({ size, binS }, rings, advance);
  let peak = 0;
  const sample = (x: number, at: number) => {
    bins.enter(at);
    const raw = Math.abs(x);
    if (raw > peak) peak = raw;
    const slot = at % size;
    const tick = click.measure(x, slot);
    const thud = key.measure(x, slot);
    if (tick > blockPeak.click) blockPeak.click = tick;
    if (thud > blockPeak.key) blockPeak.key = thud;
  };
  return {
    binS,
    push: sampleStream(
      [...filters.click, ...filters.key],
      binFrames,
      sample,
      bins.rewind,
    ),
    get from() {
      return bins.from();
    },
    get until() {
      return bins.until();
    },
    envelope: bins.envelope,
    noise,
    level() {
      const value = peak;
      peak = 0;
      return value;
    },
  };
}
