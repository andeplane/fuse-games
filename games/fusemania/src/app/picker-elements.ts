import { button, elementsFor } from "fuse-ui";
import { BATTLE_MODE, SCORE_MODE, type SongInfo } from "../engine/index.js";
import type { SongPickerOptions, PickerState } from "./song-picker.js";
export const MODE_CHOICES = [
  {
    mode: SCORE_MODE,
    key: "score",
    name: "SCORE ATTACK",
    line: "Best accuracy wins",
  },
  {
    mode: BATTLE_MODE,
    key: "battle",
    name: "BATTLE",
    line: "Hit the glowing arrows for power-ups, throw them at your friends",
  },
] as const;

const LEVELS = ["beginner", "easy", "medium", "hard", "challenge", "edit"];
/** The difficulty a chart's name stands for, which picks its colour: `other` for a name that is none of them. */
export function chartLevel(name: string): string {
  const level = name.toLowerCase();
  return LEVELS.includes(level) ? level : "other";
}

/** "128 BPM", or "120–140 BPM" for a song that changes tempo. */
export function tempoText(bpm: readonly [number, number]): string {
  const low = Math.round(bpm[0]),
    high = Math.round(bpm[1]);
  return low === high ? `${low} BPM` : `${low}–${high} BPM`;
}

/** A length in ms as m:ss. */
export function lengthText(ms: number): string {
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The chart of `song` that index `chart` plays: its last when the song has fewer. */
export function chartAt(song: SongInfo, chart: number): number {
  const index = Number.isFinite(chart) ? Math.trunc(chart) : 0;
  return Math.max(0, Math.min(index, song.charts.length - 1));
}

/** Covers drawn on each side of the selected one; the next one out is placed off the edge so it can slide in. */
export const WHEEL_REACH = 3;
/**
 * Where song `index` sits on the carousel when `selected` is in the middle: 0 for the selected song, -1 for the
 * one on its left, and so on. The carousel is a ring, so the nearest way round counts. Undefined for a song
 * further out than the carousel draws.
 */
export function wheelOffset(
  index: number,
  selected: number,
  count: number,
): number | undefined {
  if (count <= 0 || selected < 0) return undefined;
  let offset = (((index - selected) % count) + count) % count;
  // A ring too short to fill both sides keeps each song on one side only.
  if (offset > count / 2) offset -= count;
  return Math.abs(offset) <= WHEEL_REACH + 1 ? offset : undefined;
}

/** A cover drawn from nothing but the song's id: two hues and an angle, the same on every device. */
export function coverTint(id: string): { a: number; b: number; angle: number } {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++)
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619) >>> 0;
  const a = hash % 360;
  return {
    a,
    b: (a + 40 + ((hash >>> 9) % 120)) % 360,
    angle: 20 + ((hash >>> 17) % 8) * 20,
  };
}

export function pickerElements(options: SongPickerOptions) {
  const el = elementsFor(options.document);
  const root = el("div", "", "fm-picker");
  const push = (className: string) => button("", className, options.document);
  const write = (node: HTMLElement, text: string) => {
    if (node.textContent !== text) node.textContent = text;
  };

  return {
    el,
    root,
    push,
    write,
    options,
    shown: undefined as PickerState | undefined,
    song: undefined as SongInfo | undefined,
  };
}
export type PickerUI = ReturnType<typeof pickerElements>;
/** A song's cover: drawn from its id, with its image over that once it has loaded. */
export function coverOf({ el, options }: PickerUI, info: SongInfo) {
  const node = el("span", "", "fm-cover");
  const tint = coverTint(info.id);
  node.style.setProperty("--fm-cover-a", String(tint.a));
  node.style.setProperty("--fm-cover-b", String(tint.b));
  node.style.setProperty("--fm-cover-angle", `${tint.angle}deg`);
  const url = options.cover?.(info);
  let image: { node: HTMLImageElement; url: string } | undefined;
  if (url) {
    const img = el("img", "", "fm-cover-image");
    img.alt = "";
    img.draggable = false;
    img.decoding = "async";
    // No image is better than a broken one: the drawn cover stays.
    img.addEventListener("error", () => img.remove());
    node.append(img);
    image = { node: img, url };
  }
  return { node, image };
}
