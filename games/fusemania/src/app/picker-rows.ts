import type { SongInfo } from "../engine/index.js";
import {
  coverOf,
  chartLevel,
  chartAt,
  wheelOffset,
  type PickerUI,
} from "./picker-elements.js";
/** What a cover's download mark reads as. */
const AUDIO_LABELS = {
  none: { mark: "↓", text: "Not downloaded yet" },
  loading: { mark: "↓", text: "Downloading" },
  failed: { mark: "!", text: "Could not download" },
  ready: { mark: "", text: "" },
} as const;

export interface Row {
  song: SongInfo;
  element: HTMLButtonElement;
  best: HTMLElement;
  bestText: string;
  /** The download mark on the cover, and the state it shows. */
  audio: HTMLElement;
  audioState: string;
  /** The cover image, until it has been asked for: far covers are not fetched before they come near. */
  image: { node: HTMLImageElement; url: string } | undefined;
  /** The `data-offset` last written. */
  offset: string | undefined;
  /** Index into the picker's packs, or -1 for a song outside them all. */
  pack: number;
}
function groupByPack({ options }: PickerUI) {
  const { songs } = options;
  // Pack by pack, each in the pack's own order; a song no pack names comes after them all.
  const packs = options.packs ?? [];
  const packOf = new Map<string, number>();
  packs.forEach((pack, index) => {
    for (const id of pack.songs) if (!packOf.has(id)) packOf.set(id, index);
  });
  const byId = new Map(songs.map((info) => [info.id, info]));
  const grouped = [
    ...packs.flatMap((pack) => pack.songs.flatMap((id) => byId.get(id) ?? [])),
    ...songs.filter((info) => !packOf.has(info.id)),
  ];
  return { packs, packOf, grouped };
}
function activateRow(
  ui: PickerUI,
  info: SongInfo,
  dragged: boolean,
  event: MouseEvent,
) {
  const { options } = ui;
  // A drag ends in a pointer's click; a key's (detail 0) is never part of one.
  if (dragged && event.detail !== 0) return;
  if (!ui.shown?.host) return;
  if (ui.shown.song !== info.id) options.onSong(info.id);
  else options.onPlay?.();
}
export function createRows(ui: PickerUI) {
  const { el, push } = ui;
  // The songs: a ring of covers, the selected one in the middle.
  const wheel = el("div", "", "fm-picker-wheel");
  const list = el("div", "", "fm-picker-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Songs");
  list.setAttribute("aria-orientation", "horizontal");
  const rows = new Map<string, Row>();
  const { packs, packOf, grouped } = groupByPack(ui);
  const gesture = { dragged: false };
  function addRow(info: SongInfo) {
    const element = push("fm-picker-row");
    element.setAttribute("role", "option");
    element.setAttribute("aria-selected", "false");
    const cover = coverOf(ui, info);
    const meters = el("span", "", "fm-picker-row-meters");
    for (const chart of info.charts) {
      const meter = el("span", String(chart.meter), "fm-picker-row-meter");
      meter.dataset.level = chartLevel(chart.name);
      meter.title = chart.name;
      meters.append(meter);
    }
    const best = el("span", "", "fm-picker-row-best");
    const foot = el("span", "", "fm-picker-row-foot");
    foot.append(meters, best);
    // The title is the drawn cover's lettering: an image covers it, and it stays the option's name.
    cover.node.prepend(el("span", info.title, "fm-picker-row-title"));
    const audio = el("span", "", "fm-picker-row-audio");
    audio.hidden = true;
    element.append(cover.node, audio, foot);
    element.setAttribute("tabindex", "-1");
    element.addEventListener("click", (event) => {
      activateRow(ui, info, gesture.dragged, event);
    });
    rows.set(info.id, {
      song: info,
      element,
      best,
      bestText: "",
      audio,
      audioState: "ready",
      image: cover.image,
      offset: undefined,
      pack: packOf.get(info.id) ?? -1,
    });
    list.append(element);
  }
  for (const info of grouped) if (!rows.has(info.id)) addRow(info);
  return { rows, packs, gesture, wheel, list, order: [...rows.values()] };
}
export type Carousel = ReturnType<typeof createRows>;
/** Turns the carousel so `selected` is in the middle. Writes only the covers whose place changed. */
export function place({ order }: Carousel, selected: string) {
  const at = order.findIndex((row) => row.song.id === selected);
  order.forEach((row, index) => {
    const offset = wheelOffset(index, at, order.length);
    const text = offset === undefined ? undefined : String(offset);
    if (row.offset !== text) {
      // Tab stops on the selected cover only: the arrow keys and the covers' clicks do the rest.
      if ((row.offset === "0") !== (text === "0"))
        row.element.setAttribute("tabindex", text === "0" ? "0" : "-1");
      row.offset = text;
      if (text === undefined) delete row.element.dataset.offset;
      else row.element.dataset.offset = text;
    }
  });
}
/** Asks for the images of the covers on the carousel: only for a player who sees it. */
export function fetchNear({ order }: Carousel) {
  for (const row of order)
    if (row.offset !== undefined && row.image) {
      row.image.node.src = row.image.url;
      row.image = undefined;
    }
}

export function rowBests(
  best: NonNullable<PickerUI["options"]["best"]>,
  { order }: Carousel,
  chart: number,
) {
  for (const row of order) {
    const text = best(row.song.id, chartAt(row.song, chart)) ?? "";
    if (text === row.bestText) continue;
    row.bestText = text;
    row.best.textContent = text;
  }
}
/** The download marks, which change under an unchanged state as the audio arrives. */
export function showAudio({ options }: PickerUI, { order }: Carousel) {
  const audio = options.audio;
  if (!audio) return;
  for (const row of order) {
    const state = audio(row.song.id);
    if (state === row.audioState) continue;
    row.audioState = state;
    row.audio.hidden = state === "ready";
    row.audio.dataset.audio = state;
    const label = AUDIO_LABELS[state];
    row.audio.textContent = label.mark;
    row.audio.title = label.text;
    row.audio.setAttribute("aria-label", label.text);
  }
}
