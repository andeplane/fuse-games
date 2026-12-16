/**
 * What a microphone can say about timing, as pure arithmetic on its samples.
 *
 * The page cannot see when a key was really pressed or when a tick really left the speaker; a microphone on the
 * same device hears both. Its own delay is unknown, but it is the same for the tick and for the key, so it drops
 * out of the one comparison that matters:
 *
 * - `true`: the key's sound minus the tick's sound, both as the microphone heard them. How far the finger really
 *   was from the tick, in the air, with no machine in between.
 * - `game`: how far from the tick the game placed the same press (what it judged, offsets included).
 * - `game − true` is everything the device adds that the offsets do not yet cover: the keyboard, the operating
 *   system, the browser's stamp, and output delay the browser does not know about. No player's habit of tapping
 *   early is in it, which is what tap calibration cannot separate.
 *
 * The samples arrive stamped with the audio clock's frame count, so a time here is a time on the clock the ticks
 * are scheduled on, and none of it depends on when the page got round to looking.
 *
 * Two bands are followed as envelopes in bins of a quarter of a millisecond: the tick's own pitch, and the band
 * under it where a key's thud is and the tick is not. The tick's sound is found on its schedule; a key's by the
 * press the game registered. A tick leaks a little into the key band, so the level a key has to reach is learned
 * from ticks nobody tapped on.
 *
 * Limits: the key is heard when it bottoms out, which is a few ms after a switch actuates; a quiet key under a
 * loud speaker is not heard at all (the counts say so); headphones are not heard by a microphone, so the ticks must
 * come from a speaker, or the earphone be held to the microphone.
 */

import type { Band, MicAnalyser } from "./mic-envelope.js";
export {
  type Band,
  type MicAnalyser,
  BIN_S,
  KEEP_S,
  createMicAnalyser,
} from "./mic-envelope.js";
/** The tick has to stand this far above the band's quiet level to count, and a key this far above its own. */
const CLICK_OVER_NOISE = 6,
  KEY_OVER_NOISE = 8;
/** A key has to be this many times what a tick alone leaves in the key band. */
const KEY_OVER_LEAK = 3;
/** An onset is where the envelope first reaches this share of its peak. */
const ONSET_SHARE = 0.25;
/** Dips shorter than this inside a sound are the wave itself, not its start. */
const BRIDGE_S = 0.003;

/**
 * Where a sound starts in an envelope: the peak is found, and the start is the earliest bin at `ONSET_SHARE` of it
 * that is joined to the peak without a silence longer than `BRIDGE_S`. Undefined when the peak is under `floor`.
 * Returns the bin and the peak.
 */
export function onset(
  values: Float32Array,
  floor: number,
  binS: number,
): { bin: number; peak: number } | undefined {
  let top = -1,
    peak = 0;
  for (let index = 0; index < values.length; index++)
    if (values[index]! > peak) {
      peak = values[index]!;
      top = index;
    }
  if (top < 0 || peak <= 0 || peak < floor) return;
  const level = Math.max(floor * 0.5, peak * ONSET_SHARE),
    bridge = Math.max(1, Math.round(BRIDGE_S / binS));
  let start = top,
    quiet = 0;
  for (let index = top - 1; index >= 0 && quiet < bridge; index--) {
    if (values[index]! >= level) {
      start = index;
      quiet = 0;
    } else quiet++;
  }
  return { bin: start, peak };
}

const median = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b),
    middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
/** The median and the spread (1.4826 times the median distance from it: a standard deviation's worth). */
export function centre(values: readonly number[]): {
  median: number;
  spread: number;
  n: number;
} {
  const middle = median(values);
  return {
    median: middle,
    spread: 1.4826 * median(values.map((value) => Math.abs(value - middle))),
    n: values.length,
  };
}

/** A tick the song will play: which one, and the audio-clock time (seconds) its first sample is scheduled at. */
export interface ExpectedClick {
  index: number;
  at: number;
}
/** A press as the game registered it. */
export interface RegisteredPress {
  /** The audio-clock time (seconds) of the browser's stamp, latency not taken off. */
  at: number;
  /** The tick it was nearest to, and how far after it the game placed the press (ms, offsets applied). */
  click: number;
  gameMs: number;
}
/** One press both the microphone and the game have. */
export interface HeardPress {
  click: number;
  /** Key sound minus tick sound, ms: where the finger really was. */
  trueMs: number;
  /** Where the game placed it. */
  gameMs: number;
  /** The stamp minus the key's sound as the microphone delivered it, ms (the microphone's own delay is in it). */
  stampMs: number;
  /** The key's sound on the audio clock, seconds. */
  keyAt: number;
}
export interface MicReport {
  /** Ticks looked for, and found. */
  clicks: number;
  clicksHeard: number;
  /** Scheduled tick to its sound at the microphone, ms: output delay plus the microphone's own. */
  roundTrip: { median: number; spread: number; n: number };
  /** Presses looked for, and those whose key was heard. */
  presses: number;
  pressesHeard: number;
  /** What the finger did, what the game saw, and the difference (game minus true), ms. */
  trueMs: { median: number; spread: number; n: number };
  gameMs: { median: number; spread: number; n: number };
  residualMs: { median: number; spread: number; n: number };
  /** The stamp against the key's sound: its spread is the jitter of the whole input path. */
  stampMs: { median: number; spread: number; n: number };
  /** What a key has to reach in its band, and what the tick leaves there. */
  keyFloor: number;
  leak: number;
  /** The newest presses heard, oldest first. */
  recent: readonly HeardPress[];
}

/** Presses in a row unheard where the others were heard, before the place to look is learned again. */
const LEAD_MISSES = 8;
/** Ticks the round trip is settled on before it is trusted to find the rest. */
export const ROUND_TRIP_CLICKS = 4;
/** Presses heard before the residual is offered as a correction. */
export const MIC_MIN_PRESSES = 12;
/** A residual spread wider than this is not one number. */
export const MIC_MAX_SPREAD_MS = 12;
const KEEP_PRESSES = 400;

export interface MicSession {
  /** A tick is coming. Ticks may be named more than once; the newest schedule stands. */
  expectClick(click: ExpectedClick): void;
  /** The game registered a press. */
  press(press: RegisteredPress): void;
  /** Looks at what the microphone has heard since: call it now and then (every frame is fine). */
  settle(): void;
  report(): MicReport;
  /** The song was rescheduled or the microphone restarted: forget the ticks, keep nothing. */
  reset(): void;
}

function trackLead() {
  let lead: number | undefined,
    unheard = 0;
  const leads: number[] = [];
  const reset = () => {
    lead = undefined;
    leads.length = 0;
    unheard = 0;
  };
  return {
    window(press: RegisteredPress) {
      // Search widely until the first few keys establish how far the stamp leads the key's sound.
      return lead === undefined
        ? { from: press.at - 0.25, to: press.at + 0.15 }
        : { from: press.at - lead - 0.03, to: press.at - lead + 0.03 };
    },
    miss() {
      // A lead learned from something that was not the key (a tick's leak, a knock on the desk) finds nothing
      // from then on: forget it and look widely again.
      if (lead !== undefined && ++unheard >= LEAD_MISSES) reset();
    },
    record(press: RegisteredPress, keyAt: number) {
      unheard = 0;
      leads.push(press.at - keyAt);
      if (leads.length > 32) leads.shift();
      if (leads.length >= 6) lead = median(leads);
    },
    reset,
  };
}

function findSound(
  analyser: MicAnalyser,
  band: Band,
  { from, to }: { from: number; to: number },
  floor: () => number,
) {
  const start = onset(
    analyser.envelope(band, from, to),
    floor(),
    analyser.binS,
  );
  if (!start) return;
  return (
    Math.ceil(from / analyser.binS) * analyser.binS + start.bin * analyser.binS
  );
}

function clickLeak(analyser: MicAnalyser, arrival: number) {
  let most = 0;
  for (const value of analyser.envelope("key", arrival - 0.003, arrival + 0.04))
    if (value > most) most = value;
  return most;
}

function clickWindow(at: number, trip: number | undefined, reach: number) {
  return trip === undefined
    ? { from: at, to: at + reach }
    : { from: at + trip - 0.025, to: at + trip + 0.025 };
}

interface MicHooks {
  /** A tick was heard, this many ms after its schedule. */
  click?(index: number, tripMs: number): void;
  /** A press's key was heard. */
  heard?(press: HeardPress): void;
}

function learnLeak(
  analyser: MicAnalyser,
  pending: RegisteredPress[],
  heard: HeardPress[],
) {
  const leaks: number[] = [];
  const leak = () => {
    if (leaks.length === 0) return 0;
    const sorted = [...leaks].sort((a, b) => a - b);
    return sorted[
      Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))
    ]!;
  };
  const keyFloor = () =>
    Math.max(
      analyser.noise("key") * KEY_OVER_NOISE,
      leak() * KEY_OVER_LEAK,
      1e-5,
    );
  const recordLeak = (arrival: number) => {
    // What the tick leaves in the key band, where nobody tapped near it.
    const tapped = pending.some((press) => Math.abs(press.at - arrival) < 0.2);
    if (
      !tapped &&
      !heard.some((press) => Math.abs(press.keyAt - arrival) < 0.2)
    ) {
      leaks.push(clickLeak(analyser, arrival));
      if (leaks.length > 24) leaks.shift();
    }
  };
  return {
    recordLeak,
    keyFloor,
    leak,
    reset() {
      leaks.length = 0;
    },
  };
}

function trackClicks(
  analyser: MicAnalyser,
  beatS: number,
  hooks: MicHooks,
  recordLeak: (arrival: number) => void,
) {
  const clicks = new Map<number, number>(),
    /** Tick index to the time it was scheduled at, for every tick named. */
    schedule = new Map<number, number>();
  const trips: number[] = [];
  let looked = 0,
    found = 0;
  const settledTrip = () =>
    trips.length >= ROUND_TRIP_CLICKS ? median(trips) : undefined;
  const reach = Math.min(Math.max(0.05, beatS - 0.03), 0.6);
  const clickFloor = () =>
    Math.max(analyser.noise("click") * CLICK_OVER_NOISE, 1e-5);
  const recordClick = ({ index, at }: ExpectedClick, arrival: number) => {
    found++;
    trips.push(arrival - at);
    if (trips.length > 64) trips.shift();
    hooks.click?.(index, (arrival - at) * 1000);
    recordLeak(arrival);
  };
  const settleClicks = () => {
    for (const [index, at] of [...clicks].sort((a, b) => a[1] - b[1])) {
      const window = clickWindow(at, settledTrip(), reach);
      if (window.to + 0.045 > analyser.until) break;
      clicks.delete(index);
      if (window.from < analyser.from) continue;
      looked++;
      const arrival = findSound(analyser, "click", window, clickFloor);
      if (arrival !== undefined) recordClick({ index, at }, arrival);
    }
  };
  return {
    expectClick(click: ExpectedClick) {
      if (!Number.isFinite(click.at) || schedule.get(click.index) === click.at)
        return;
      schedule.set(click.index, click.at);
      if (schedule.size > 600) schedule.delete(schedule.keys().next().value!);
      clicks.set(click.index, click.at);
    },
    settleClicks,
    settledTrip,
    schedule,
    report() {
      return {
        clicks: looked,
        clicksHeard: found,
        roundTrip: centre(trips.map((trip) => trip * 1000)),
      };
    },
    reset() {
      clicks.clear();
      schedule.clear();
      trips.length = looked = found = 0;
    },
  };
}

/**
 * Matches the microphone's two bands to the ticks the song scheduled and the presses the game registered.
 * `beatS` is the time between ticks: a tick's sound is looked for no further than that after its schedule.
 */
export function createMicSession(
  analyser: MicAnalyser,
  beatS: number,
  hooks: MicHooks = {},
): MicSession {
  const pending: RegisteredPress[] = [],
    heard: HeardPress[] = [];
  let presses = 0;
  const lead = trackLead();
  const leakage = learnLeak(analyser, pending, heard);
  const ticks = trackClicks(analyser, beatS, hooks, leakage.recordLeak);
  const { keyFloor, leak } = leakage;
  const { schedule, settledTrip, settleClicks, expectClick } = ticks;
  const recordPress = (
    press: RegisteredPress,
    { keyAt, tickAt }: { keyAt: number; tickAt: number },
  ) => {
    lead.record(press, keyAt);
    const found: HeardPress = {
      click: press.click,
      trueMs: (keyAt - tickAt) * 1000,
      gameMs: press.gameMs,
      stampMs: (press.at - keyAt) * 1000,
      keyAt,
    };
    heard.push(found);
    if (heard.length > KEEP_PRESSES) heard.shift();
    hooks.heard?.(found);
  };
  const settlePresses = () => {
    while (pending.length > 0) {
      const press = pending[0]!;
      const window = lead.window(press);
      if (window.to + 0.01 > analyser.until) break;
      pending.shift();
      const scheduled = schedule.get(press.click),
        trip = settledTrip();
      if (
        window.from < analyser.from ||
        scheduled === undefined ||
        trip === undefined
      )
        continue;
      presses++;
      const keyAt = findSound(analyser, "key", window, keyFloor);
      if (keyAt === undefined) lead.miss();
      // Match against the settled round trip. A single tick's detection may include a key.
      else recordPress(press, { keyAt, tickAt: scheduled + trip });
    }
  };
  return {
    expectClick,
    press(press) {
      if (
        Number.isFinite(press.at) &&
        Number.isFinite(press.gameMs) &&
        pending.length < 256
      )
        pending.push(press);
    },
    settle() {
      settleClicks();
      settlePresses();
    },
    report() {
      // A press found far from the rest is another sound: the same three-spread cut the calibration uses.
      const all = centre(heard.map((press) => press.gameMs - press.trueMs)),
        cut = 3 * Math.max(2, all.spread),
        kept = heard.filter(
          (press) => Math.abs(press.gameMs - press.trueMs - all.median) <= cut,
        );
      return {
        ...ticks.report(),
        presses,
        pressesHeard: heard.length,
        trueMs: centre(kept.map((press) => press.trueMs)),
        gameMs: centre(kept.map((press) => press.gameMs)),
        residualMs: centre(kept.map((press) => press.gameMs - press.trueMs)),
        stampMs: centre(kept.map((press) => press.stampMs)),
        keyFloor: keyFloor(),
        leak: leak(),
        recent: heard.slice(-24),
      };
    },
    reset() {
      ticks.reset();
      leakage.reset();
      pending.length = heard.length = presses = 0;
      lead.reset();
    },
  };
}

/** Whether a microphone's residual is steady enough to act on. */
export const micUsable = (report: MicReport): boolean =>
  report.residualMs.n >= MIC_MIN_PRESSES &&
  report.residualMs.spread <= MIC_MAX_SPREAD_MS;
