/** Shared chart data, parsing limits, and tag readers for StepMania and Dance With Intensity files. */
export interface TimingData {
  /** StepMania `#OFFSET` in seconds: beat 0 is heard `-offset` seconds into the music. */
  offset: number;
  bpms: readonly (readonly [beat: number, bpm: number])[];
  /** Pauses after the row at `beat`; an `.ssc` delay (a pause before the row) is read as one. */
  stops: readonly (readonly [beat: number, seconds: number])[];
}
export type NoteKind = "tap" | "hold" | "roll" | "mine";
export interface ChartNote {
  beat: number;
  column: number;
  kind: NoteKind;
  /** Holds and rolls: the beat of the tail. */
  endBeat?: number;
}
export interface SimChart {
  /** `dance-single`, `dance-double`, `pump-single`… */
  stepsType: string;
  /** `Beginner`, `Easy`, `Medium`, `Hard`, `Challenge` or `Edit`, as the file spells it. */
  difficulty: string;
  meter: number;
  description: string;
  credit: string;
  notes: readonly ChartNote[];
  /** `.ssc` split timing, when a chart carries its own. */
  timing?: TimingData;
}
export interface Simfile {
  title: string;
  subtitle: string;
  artist: string;
  credit: string;
  /** The music file's name as the simfile gives it. */
  music: string;
  timing: TimingData;
  /** Seconds into the music where the song select's preview starts, and how long it lasts. */
  sampleStart: number;
  sampleLength: number;
  charts: readonly SimChart[];
}

export class SimfileError extends Error {}

/** The most text a simfile may be: real ones are tens of kilobytes; a megabyte chart is a mistake or an attack. */
export const MAX_SIMFILE_BYTES = 4 * 1024 * 1024;
/** The most notes one chart keeps; the rest of a longer one is cut. */
export const MAX_NOTES = 20_000;
export const MAX_BEAT = 100_000;
/** Tempo changes or stops read from one tag, and charts read from one file: more than any real file has. */
export const MAX_MARKS = 2000;
export const MAX_FILE_CHARTS = 32;

export interface Message {
  tag: string;
  value: string;
}

function tagValue(clean: string, start: number) {
  let end = start;
  let value = "";
  for (; end < clean.length; end++) {
    const char = clean[end]!;
    if (char === ";") break;
    // A missing semicolon: the next tag at the start of a line ends this one.
    if (
      char === "#" &&
      clean[end - 1] === "\n" &&
      /^#[A-Za-z]+:/.test(clean.slice(end, end + 40))
    )
      break;
    if (char === "\\" && end + 1 < clean.length) {
      value += clean[++end]!;
      continue;
    }
    value += char;
  }
  return { value, next: clean[end] === ";" ? end + 1 : end };
}

/** The file as its `#TAG:value;` messages, comments removed. A tag that starts a line ends an unterminated value. */
export function messages(text: string): Message[] {
  const out: Message[] = [];
  const clean = text
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\/\/[^\n]*/g, "");
  let at = 0;
  while (at < clean.length) {
    const start = clean.indexOf("#", at);
    if (start < 0) break;
    const colon = clean.indexOf(":", start);
    if (colon < 0) break;
    const tag = clean
      .slice(start + 1, colon)
      .trim()
      .toUpperCase();
    const { value, next } = tagValue(clean, colon + 1);
    if (/^[A-Z0-9_]+$/.test(tag)) out.push({ tag, value });
    at = next;
  }
  return out;
}

export const number = (raw: string | undefined, fallback = 0): number => {
  const text = (raw ?? "").trim(),
    value = Number(text);
  // A tag that is absent or empty is not a zero.
  return text && Number.isFinite(value) ? value : fallback;
};

export const chartMeter = (raw: string | undefined): number =>
  Math.max(1, Math.min(99, Math.round(number(raw, 1))));

/** `beat=value,beat=value` pairs, in beat order; pairs that are not two finite numbers are dropped. */
export function pairs(raw: string | undefined): [number, number][] {
  const out: [number, number][] = [];
  for (const part of (raw ?? "").split(",")) {
    if (out.length >= MAX_MARKS) break;
    const [left, right] = part.split("=");
    if (left === undefined || right === undefined) continue;
    const beat = Number(left.trim()),
      value = Number(right.trim());
    if (
      Number.isFinite(beat) &&
      Number.isFinite(value) &&
      beat >= 0 &&
      beat <= MAX_BEAT
    )
      out.push([beat, value]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
