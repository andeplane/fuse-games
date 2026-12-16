import { BATTLE_MODE, SCORE_MODE, type SongInfo } from "../engine/index.js";
import { pickerElements, chartAt, type PickerUI } from "./picker-elements.js";
import {
  createRows,
  fetchNear,
  place,
  rowBests,
  showAudio,
  type Carousel,
} from "./picker-rows.js";
import { buildWheel } from "./picker-wheel.js";
import { songDetail } from "./picker-detail.js";
export {
  MODE_CHOICES,
  WHEEL_REACH,
  chartLevel,
  coverTint,
  lengthText,
  tempoText,
  wheelOffset,
} from "./picker-elements.js";
/**
 * The song select: a carousel of song covers over the selected song's details, its charts as chips and the mode
 * switch. The same component is the landing page's solo select and a room lobby's. In a room the carousel is the
 * host's alone: every other player sees the song the host chose as one card (cover, title, tempo, mode) and picks
 * only their own chart.
 *
 * It holds no state of its own. A click or a key reports what the player asked for through `onSong`, `onChart`
 * and `onMode`, and the picker goes on showing the last state it was given until the page answers with `update`:
 * in a room the choice travels through the log first.
 */
export interface PickerState {
  /** The selected song's id. */
  song: string;
  /** The chart this player will play: an index into the song's `charts` (its last when the song has fewer). */
  chart: number;
  /** `SCORE_MODE` or `BATTLE_MODE`. */
  mode: number;
  /** May this player change the song and the mode (the host, or a solo player)? Everyone may change their own chart. */
  host: boolean;
}
export interface SongPickerOptions {
  document: Document;
  songs: readonly SongInfo[];
  /** The player asked for another song. Not called for the song already shown. */
  onSong(id: string): void;
  /** The player asked for another chart of the shown song. Not called for the chart already shown. */
  onChart(chart: number): void;
  /** The player asked for the other mode. Not called for the mode already shown. */
  onMode(mode: number): void;
  /**
   * The best result this player has on a chart, as short text ("AA 94.2%"), or undefined; shown on the chart chips
   * and, for the chart the player would play, on the song rows. Read again on every `update` (once per song and
   * once per chip) so a new best shows without a state change: keep it a lookup.
   */
  best?(song: string, chart: number): string | undefined;
  /**
   * Whether this device has a song's audio: a song that is not downloaded yet wears a download mark on its cover,
   * one being fetched a moving one, and one that would not load a warning. Read again on every `update`, like
   * `best`. Leave out for no marks.
   */
  audio?(song: string): "none" | "loading" | "ready" | "failed";
  /** Leave the mode switch out (a caller that has no modes). Default false. */
  hideMode?: boolean;
  /**
   * The URL of a song's cover image, or undefined for a song without one. Every cover is first drawn from the
   * song's id (`coverTint`), so a song without an image, or one whose image fails to load, still has a cover.
   */
  cover?(song: SongInfo): string | undefined;
  /**
   * The packs the songs are grouped in: the carousel shows them pack by pack, in this order, under a tab for each
   * pack. A song that no pack names follows the last pack's songs. Leave out for one unnamed group.
   */
  packs?: readonly {
    readonly id: string;
    readonly name: string;
    readonly songs: readonly string[];
  }[];
  /**
   * What else acts on the song (RANDOM SONG): shown at the top of the carousel, beside the pack tabs, never under
   * the levels.
   */
  tools?: readonly Node[];
  /**
   * Starts the selected song from its cover card or Enter (host only); the page header owns the explicit Start action.
   * Leave out for a picker that has no start of its own.
   */
  onPlay?(): void;
}
export interface SongPicker {
  element: HTMLElement;
  /** Shows `state`. Cheap to call on every room frame: nothing in the DOM is written unless what it shows changed. */
  update(state: PickerState): void;
  /**
   * Moves the selection by keyboard (`KeyboardEvent.code`): the page forwards keys here while the picker is on
   * screen. Returns true when the key was used. Left/Right (A/D, J/L) turn the carousel to the next song, Up/Down
   * (W/S, I/K) change the chart, PageUp/PageDown jump to the previous or next pack, Tab or M toggles the mode; all
   * wrap at the ends. The song, the pack and the mode are the host's, so their keys are left unused (false) for
   * anyone else.
   */
  key(code: string): boolean;
}

function bindPickerKeys(
  ui: PickerUI,
  nav: Carousel,
  wheel: ReturnType<typeof buildWheel>,
  detail: ReturnType<typeof songDetail>,
) {
  const { options } = ui;
  function stepChart(by: number): boolean {
    const { song } = ui;
    if (!ui.shown || !song || song.charts.length === 0) return false;
    const count = song.charts.length;
    const at = chartAt(song, ui.shown.chart);
    const to = (at + by + count) % count;
    if (to !== at) options.onChart(to);
    return true;
  }
  function toggleMode(): boolean {
    if (detail.hideMode || !ui.shown?.host) return false;
    options.onMode(ui.shown.mode === SCORE_MODE ? BATTLE_MODE : SCORE_MODE);
    return true;
  }
  return function key(code: string) {
    // The sort dialog is open over the carousel: its keys are the dialog's.
    if (wheel.dialogOpen()) return true;
    switch (code) {
      case "ArrowLeft":
      case "KeyA":
      case "KeyJ":
        return wheel.stepSong(-1);
      case "ArrowRight":
      case "KeyD":
      case "KeyL":
        return wheel.stepSong(1);
      case "ArrowUp":
      case "KeyW":
      case "KeyI":
        return stepChart(-1);
      case "ArrowDown":
      case "KeyS":
      case "KeyK":
        return stepChart(1);
      case "PageUp":
        return wheel.stepPack(-1);
      case "PageDown":
        return wheel.stepPack(1);
      case "Tab":
      case "KeyM":
        return toggleMode();
      case "Enter": {
        return playFromKey(ui, nav);
      }
      default:
        return false;
    }
  };
}
function refreshStatus(
  ui: PickerUI,
  nav: Carousel,
  detail: ReturnType<typeof songDetail>,
  next: PickerState,
  last?: PickerState,
) {
  const { options } = ui;
  if (next.host && (last?.song !== next.song || !last?.host)) fetchNear(nav);
  const best = options.best;
  if (best) {
    rowBests(best, nav, next.chart);
    detail.showBests(best);
  }
  showAudio(ui, nav);
}
export function createSongPicker(options: SongPickerOptions): SongPicker {
  const { songs } = options;
  const ui = pickerElements(options);
  const { el, root } = ui;
  if (songs.length === 0) {
    root.append(el("p", "No songs loaded", "fm-picker-empty"));
    return { element: root, update() {}, key: () => false };
  }
  const nav = createRows(ui);
  const { rows, list } = nav;
  const wheel = buildWheel(ui, nav);
  const detail = songDetail(ui, nav.wheel);
  root.dataset.host = "false";
  list.setAttribute("aria-disabled", "true");

  function selectSong(next: PickerState, last?: PickerState) {
    if (last)
      rows.get(last.song)?.element.setAttribute("aria-selected", "false");
    const row = rows.get(next.song);
    row?.element.setAttribute("aria-selected", "true");
    detail.showSong(row?.song);
    place(nav, next.song);
    wheel.syncScrub();
    wheel.highlight(row?.pack, detail.packName);
  }
  function update(state: PickerState) {
    const last = ui.shown;
    const next: PickerState = {
      song: state.song,
      chart: state.chart,
      mode: state.mode,
      host: state.host,
    };
    ui.shown = next;
    const songChanged = last?.song !== next.song;
    if (songChanged) selectSong(next, last);
    const { song } = ui;
    if (song && (songChanged || last?.chart !== next.chart))
      detail.selectChart(song, next.chart);
    if (last?.mode !== next.mode) detail.setMode(next.mode);
    if (last?.host !== next.host) {
      wheel.setHost(next.host);
      detail.setHost(next.host);
    }
    refreshStatus(ui, nav, detail, next, last);
  }
  return { element: root, update, key: bindPickerKeys(ui, nav, wheel, detail) };
}

function playFromKey(ui: PickerUI, { rows }: Carousel) {
  const { options } = ui;
  if (!options.onPlay || !ui.shown?.host || !rows.has(ui.shown.song))
    return false;
  // Whatever button or link has the keyboard focus keeps its own Enter; a cover and the page do not.
  const focus = options.document?.activeElement as HTMLElement | null;
  const tag = focus?.tagName;
  if (
    (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") &&
    !focus?.classList.contains("fm-picker-row")
  )
    return false;
  options.onPlay();
  return true;
}
