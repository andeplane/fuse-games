import type { ChartInfo, SongInfo } from "../engine/index.js";
import {
  MODE_CHOICES,
  chartAt,
  chartLevel,
  coverOf,
  lengthText,
  tempoText,
  type PickerUI,
} from "./picker-elements.js";
/** Lit segments of a chip's meter bar: a meter above this shows them all, and the number says the rest. */
const BARS = 10;
const NO_SONG = "SELECT A SONG";
interface Chip {
  element: HTMLButtonElement;
  name: HTMLElement;
  meter: HTMLElement;
  bars: HTMLElement[];
  steps: HTMLElement;
  holds: HTMLElement;
  mines: HTMLElement;
  peak: HTMLElement;
  best: HTMLElement;
  bestText: string;
}
type Best = NonNullable<PickerUI["options"]["best"]>;
function showChipBests(chips: Chip[], song: SongInfo | undefined, best: Best) {
  if (!song) return;
  for (let index = 0; index < song.charts.length; index++) {
    const chip = chips[index]!;
    const text = best(song.id, index) ?? "";
    if (text === chip.bestText) continue;
    chip.bestText = text;
    chip.best.textContent = text;
  }
}

function makeChips(ui: PickerUI, charts: HTMLElement) {
  const { el, push, write, options } = ui;
  const chips: Chip[] = [];
  const stat = (label: string) => {
    const cell = el("span", `${label} `, "fm-picker-stat");
    const value = el("b");
    cell.append(value);
    return { cell, value };
  };
  /** Chips are made once per place and refilled for each song, so one that has the focus keeps it. */
  function chipAt(index: number): Chip {
    const made = chips[index];
    if (made) return made;
    const element = push("fm-picker-chip");
    element.setAttribute("aria-pressed", "false");
    const head = el("span", "", "fm-picker-chip-head");
    const name = el("span", "", "fm-picker-chip-name");
    const meter = el("span", "", "fm-picker-chip-meter");
    head.append(name, meter);
    const bar = el("span", "", "fm-picker-chip-bars");
    bar.setAttribute("aria-hidden", "true");
    const bars = Array.from({ length: BARS }, () => el("i"));
    bar.append(...bars);
    const steps = stat("STEPS"),
      holds = stat("HOLDS"),
      mines = stat("MINES"),
      peak = stat("PEAK");
    const stats = el("span", "", "fm-picker-chip-stats");
    stats.append(steps.cell, holds.cell, mines.cell, peak.cell);
    const best = el("span", "", "fm-picker-chip-best");
    element.append(head, bar, stats, best);
    element.addEventListener("click", () => {
      const { song } = ui;
      if (ui.shown && song && chartAt(song, ui.shown.chart) !== index)
        options.onChart(index);
    });
    const chip: Chip = {
      element,
      name,
      meter,
      bars,
      steps: steps.value,
      holds: holds.value,
      mines: mines.value,
      peak: peak.value,
      best,
      bestText: "",
    };
    chips[index] = chip;
    charts.append(element);
    return chip;
  }
  function fill(chip: Chip, chart: ChartInfo) {
    chip.element.dataset.level = chartLevel(chart.name);
    write(chip.name, chart.name);
    write(chip.meter, String(chart.meter));
    chip.bars.forEach((bar, index) =>
      bar.classList.toggle("fm-picker-on", index < chart.meter),
    );
    write(chip.steps, String(chart.steps));
    write(chip.holds, String(chart.holds));
    write(chip.mines, String(chart.mines));
    write(chip.peak, `${chart.peak}/s`);
  }
  function selectChart(song: SongInfo, chart: number) {
    const chosen = chartAt(song, chart);
    for (let index = 0; index < song.charts.length; index++) {
      const element = chips[index]!.element;
      const pressed = String(index === chosen);
      if (element.getAttribute("aria-pressed") !== pressed)
        element.setAttribute("aria-pressed", pressed);
    }
  }
  function showBests(best: Best) {
    showChipBests(chips, ui.song, best);
  }
  return { chips, chipAt, fill, selectChart, showBests };
}
function createModes(ui: PickerUI) {
  const { el, push, options } = ui;
  // The mode.
  const modes = el("div", "", "fm-picker-modes");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Mode");
  const modeButtons = MODE_CHOICES.map((choice) => {
    const element = push("fm-picker-mode");
    element.dataset.mode = choice.key;
    element.setAttribute("aria-pressed", "false");
    element.disabled = true;
    element.append(
      el("span", choice.name, "fm-picker-mode-name"),
      el("span", choice.line, "fm-picker-mode-line"),
    );
    element.addEventListener("click", () => {
      if (ui.shown?.host && ui.shown.mode !== choice.mode)
        options.onMode(choice.mode);
    });
    modes.append(element);
    return { mode: choice.mode, element };
  });
  const hideMode = options.hideMode === true;
  const note = el(
    "p",
    hideMode
      ? "The host picks the song. You pick your difficulty."
      : "The host picks the song and the mode. You pick your difficulty.",
    "fm-picker-note",
  );
  note.hidden = true;
  return { modes, hideMode, note, modeButtons };
}
function createSongHeading(ui: PickerUI) {
  const { el, write } = ui;
  /** The selected song's cover beside its name: what a player who cannot turn the carousel sees of it. */
  const art = el("div", "", "fm-picker-art");
  /** The selected song's pack over its name. */
  const packName = el("p", "", "fm-picker-pack-of");
  const title = el("h2", NO_SONG, "fm-picker-title");
  const artist = el("p", "", "fm-picker-artist");
  const tempo = el("span", "", "fm-picker-tempo");
  const length = el("span", "", "fm-picker-length");
  const facts = el("p", "", "fm-picker-facts");
  facts.append(tempo, length);
  facts.hidden = true;
  function update(next: SongInfo | undefined) {
    if (next) {
      const cover = coverOf(ui, next);
      if (cover.image) cover.image.node.src = cover.image.url;
      art.replaceChildren(cover.node);
    } else art.replaceChildren();
    write(title, next ? next.title : NO_SONG);
    write(artist, next ? next.artist : "");
    write(tempo, next ? tempoText(next.bpm) : "");
    write(length, next ? lengthText(next.endMs) : "");
    facts.hidden = !next;
  }
  return { art, packName, title, artist, facts, update };
}
export function songDetail(ui: PickerUI, wheel: HTMLElement) {
  const { el, root } = ui;
  // The selected song.
  const detail = el("section", "", "fm-picker-detail");
  const { art, packName, title, artist, facts, update } = createSongHeading(ui);
  const chartsLabel = el("p", "YOUR DIFFICULTY", "fm-picker-label");
  const charts = el("div", "", "fm-picker-charts");
  charts.setAttribute("role", "group");
  charts.setAttribute("aria-label", "Difficulty");

  const { chips, chipAt, fill, selectChart, showBests } = makeChips(ui, charts);
  const { modes, hideMode, note, modeButtons } = createModes(ui);
  const head = el("div", "", "fm-picker-head"),
    names = el("div", "", "fm-picker-names");
  names.append(packName, title, artist, facts);
  head.append(art, names);
  detail.append(head, chartsLabel, charts);
  if (!hideMode) detail.append(modes);
  detail.append(note);
  root.append(wheel, detail);
  function showSong(next: SongInfo | undefined) {
    ui.song = next;
    update(next);
    const count = next ? next.charts.length : 0;
    for (let index = 0; index < count; index++) {
      const chip = chipAt(index);
      fill(chip, next!.charts[index]!);
      chip.element.hidden = false;
    }
    for (let index = count; index < chips.length; index++)
      chips[index]!.element.hidden = true;
  }
  function setHost(host: boolean) {
    for (const button of modeButtons) button.element.disabled = !host;
    note.hidden = host;
  }
  function setMode(mode: number) {
    for (const button of modeButtons)
      button.element.setAttribute("aria-pressed", String(button.mode === mode));
  }
  return {
    hideMode,
    packName,
    selectChart,
    showBests,
    showSong,
    setHost,
    setMode,
  };
}
