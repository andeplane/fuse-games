/**
 * Fusemania's chart lab: a developer page (not in the game's menus) for reviewing generated step charts against the
 * music. Time runs down the page; the charts sit beside a constant-Q spectrogram (or the mel bands ChartNet reads),
 * with playback, an assist tick, tap editing and review notes on time spans and frequency bands.
 *
 * Served at `<base>fusemania/chart-lab.html`; `?song=<id>` picks the song.
 */
import "./lab.css";
import { SpectrumView } from "./spectrum-view.js";
import { Notebook } from "./notebook.js";
import { el, button, download } from "./lab-dom.js";
import { RhythmPanel } from "./rhythm-panel.js";
import { createMixer } from "./mixer.js";
import { SONGS_DATA } from "../engine/songs-data.js";
import {
  parseSimfile,
  writeSsc,
  type SimChart,
  type Simfile,
} from "../engine/simfile.js";
import {
  chartStats,
  placeChart,
  quantName,
  snapBeat,
  toggleTap,
  type LabChart,
  type Quant,
} from "./charts.js";
import { parseResume, resumeHash, revealTop, typingIn } from "./playback.js";
import { labShortcut } from "./shortcuts.js";
import { hiddenAtStart, parseShown } from "./shown.js";
import {
  addTap,
  gridStep,
  moveTap,
  parseTaps,
  removeSpan,
  removeTap,
  tapAt,
  writeTaps,
  type Tap,
  type TapsFile,
} from "./taps.js";
import {
  coversAll,
  dragSpan,
  grabAt,
  partAt,
  type Grab,
  type Span,
} from "./band.js";
import {
  TAPPED,
  DETECTED,
  HEADER,
  RULER,
  LANE,
  CLICK_X,
  computeLayout,
  type Layout,
  type Selection,
} from "./plot-layout.js";

const BASE = import.meta.env.BASE_URL;
const SHOWN_KEY = "fusemania-lab:shown";
const EDITS_KEY = (song: string) => `fusemania-lab:edits:${song}`;
const MARKER_KEY = (song: string) => `fusemania-lab:marker:${song}`;
const TAPS_KEY = (song: string) => `fusemania-lab:taps:${song}`;
const RECORD_FROM_KEY = (song: string) => `fusemania-lab:record-from:${song}`;

// ---------------------------------------------------------------------------------------------------------------------
// Storage: per-viewer conveniences, every access guarded.

const load = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private window or full storage: the linked file and downloads still work */
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// DOM

const app = document.getElementById("app")!;
const songSelect = el("select", { title: "Song" });
for (const song of SONGS_DATA)
  songSelect.append(el("option", { value: song.id, textContent: song.id }));
const playButton = button(
  "▶ Play",
  () => togglePlay(),
  "Play or pause (space)",
);
const key = (text: string) => el("kbd", { textContent: text });
const keyLegend = el(
  "div",
  { className: "lab-keys", title: "Keyboard: playback and seeking" },
  key("space"),
  " play / pause",
  el("span", { className: "lab-keys-gap" }),
  key("←"),
  key("→"),
  " 0.5 s",
  el("span", { className: "lab-keys-gap" }),
  key("⇧"),
  key("←"),
  key("→"),
  " 3 s",
  el("span", { className: "lab-keys-gap" }),
  key("⌥"),
  key("←"),
  key("→"),
  " 10 s",
  el("span", { className: "lab-keys-gap" }),
  key("r"),
  " record, then tap ",
  key("WASD"),
  key("IJKL"),
  el("span", { className: "lab-keys-gap" }),
  key("⇧R"),
  " record from here",
  el("span", { className: "lab-keys-gap" }),
  key("⌘Z"),
  " undo the last tap, move or delete",
  el("span", { className: "lab-keys-gap" }),
  key("⌫"),
  " delete the clicked tap, or the taps in a selection dragged over Custom",
  el("span", { className: "lab-keys-gap" }),
  key("x"),
  " set marker",
  el("span", { className: "lab-keys-gap" }),
  key("enter"),
  " back to marker",
  el("span", { className: "lab-keys-gap" }),
  key("↑"),
  key("↓"),
  " scroll",
  el("span", { className: "lab-keys-gap" }),
  key("W"),
  key("S"),
  " move the selected Custom arrow (paused)",
  el("span", { className: "lab-keys-gap" }),
  key("+"),
  key("−"),
  " zoom",
);
const speedSelect = el("select", {
  title: "Playback speed (the pitch drops with it)",
});
for (const rate of [1, 0.75, 0.5, 0.25])
  speedSelect.append(
    el("option", { value: String(rate), textContent: `${rate}×` }),
  );
const tickSelect = el("select", {
  title: "Assist tick: a click on every step of a chart, or on every beat",
});
const viewSelect = el("select", { title: "Spectrogram" });
viewSelect.append(
  el("option", { value: "detail", textContent: "Constant-Q (detail)" }),
  el("option", { value: "model", textContent: "Mel 64 (what ChartNet reads)" }),
);
const floorInput = el("input", {
  type: "range",
  min: "0",
  max: "0.9",
  step: "0.01",
  value: "0.45",
  title: "Spectrogram floor: raise it to keep only the loudest parts",
});
const gridInput = el("input", {
  type: "checkbox",
  checked: true,
  title: "Draw 16th lines over the spectrogram",
});
const editInput = el("input", {
  type: "checkbox",
  title: "Click a lane to add or remove a tap",
});
const recordInput = el("input", {
  type: "checkbox",
  title:
    "Record mode (r): while the song plays, tap the rhythm on WASD or IJKL; each tap lands as an arrow in a Custom chart",
});
const snapSelect = el("select", { title: "Edit snap" });
for (const per of [4, 3, 2, 6, 8, 1])
  snapSelect.append(
    el("option", { value: String(per), textContent: quantName(per as Quant) }),
  );
const sscInput = el("input", {
  type: "file",
  accept: ".ssc,.sm",
  multiple: true,
  hidden: true,
});
const notesInput = el("input", {
  type: "file",
  accept: ".json,application/json",
  hidden: true,
});
const chips = el("div", { className: "lab-chips" });
const status = el("span", { className: "lab-status" });

const canvas = el("canvas", { className: "lab-canvas" });
const overview = el("canvas", { className: "lab-overview" });
const stage = el("div", { className: "lab-stage" }, canvas, overview);

const selectionBox = el("section", { className: "lab-card" });
const detector = new RhythmPanel({
  get songId() {
    return songId;
  },
  get muted() {
    return muted;
  },
  get sim() {
    return sim;
  },
  get spectra() {
    return spectrum.spectra;
  },
  get duration() {
    return duration;
  },
  get band() {
    return band;
  },
  get selection() {
    return selection;
  },
  get charts() {
    return charts;
  },
  tickSelect,
  audition,
  cancelTicks,
  draw,
});
const notesBox = el("section", { className: "lab-card" });
const helpBox = el(
  "section",
  { className: "lab-card lab-help" },
  el("h2", { textContent: "How to use" }),
  el("p", {
    textContent:
      "Record mode (r, or the record box): while the song plays, tap the rhythm you hear on WASD or IJKL (left, down, up, right). Each tap lands in a Custom chart beside the song's own and is saved with your notes. Shift + R puts a red line at the playhead where recording starts: play from before it and tap along, and only the taps after the line are kept (shift + R on the line removes it). Press x to drop a marker at the playhead (the yellow line) and enter to jump back to it, as often as you like. Scroll to move through the song, ctrl/⌘ + scroll (or + and −) to zoom. Space plays and pauses at the playhead (the white line); ← and → move it back and forward by 0.5 s, 3 s with shift and 10 s with option (as in VLC), playing or paused. Click the ruler or the spectrogram to put it somewhere else.",
  }),
  el("p", {
    textContent:
      "Drag on the spectrogram to select a time span and frequency band, or drag over a chart for a span on that chart. Write what you hear and save it as a note. The pink curve is the onset strength of the band you selected; the cyan one is the onset strength ChartNet sees.",
  }),
  el("p", {
    textContent:
      "The green box on the frequency axis above the spectrogram is what you hear at full level; it starts out covering everything. Drag an edge in to narrow it and drag the middle to move it: everything outside the box drops to a tenth of its level. Double-click it to hear everything again.",
  }),
  el("p", {
    textContent:
      "The arrows are the game's own, in its colours: red 4th, blue 8th, purple 12th, yellow 16th, green 24th and 32nd, grey anything finer.",
  }),
);
const side = el(
  "aside",
  { className: "lab-side" },
  detector.element,
  selectionBox,
  notesBox,
  helpBox,
);

app.append(
  el(
    "header",
    { className: "lab-top" },
    el("strong", {
      className: "lab-brand",
      textContent: "Fusemania chart lab",
    }),
    songSelect,
    playButton,
    speedSelect,
    el("label", {}, "tick ", tickSelect),
    viewSelect,
    el("label", {}, "floor ", floorInput),
    el("label", {}, gridInput, " 16ths"),
    el("label", {}, editInput, " edit"),
    el("label", { className: "lab-record" }, recordInput, " record"),
    button(
      "Clear taps",
      () => clearTaps(),
      "Throw away the rhythm you tapped for this song",
    ),
    snapSelect,
    button(
      "Load .ssc…",
      () => sscInput.click(),
      "Add charts from a StepMania file, e.g. a ChartNet candidate",
    ),
    button(
      "Export .ssc",
      () => exportSsc(),
      "Download this song's charts, with your edits",
    ),
    button(
      "Reset edits",
      () => resetEdits(),
      "Throw away your tap edits for this song",
    ),
    status,
    sscInput,
    notesInput,
  ),
  el(
    "div",
    { className: "lab-chips-row" },
    el("span", { className: "lab-chips-label", textContent: "Charts shown:" }),
    chips,
  ),
  keyLegend,
  el("main", { className: "lab-main" }, stage, side),
);

// ---------------------------------------------------------------------------------------------------------------------
// State

let songId = "";
let sim: Simfile | undefined;
let charts: LabChart[] = [];
const extraSims: { name: string; sim: Simfile }[] = [];
const hidden = new Set<string>();
let duration = 1;
const spectrum = new SpectrumView(
  () => viewSelect.value === "model",
  () => Number(floorInput.value),
);
let auditionEnd: number | undefined;
let auditionClicks: { start: number; end: number } | undefined;
let topTime = -0.5;
let pxPerSec = 180;
let playhead = 0;
let selection: Selection | undefined;
const notebook = new Notebook({
  get songId() {
    return songId;
  },
  notesInput,
  notesBox,
  selectionBox,
  canvas,
  load,
  save,
  draw,
  deleteSelectedTaps,
  playFrom(time) {
    seek(time);
    if (!source) play();
  },
  clearSelection() {
    selection = undefined;
    spectrum.flux = undefined;
    renderSelection();
    draw();
  },
  jump(note) {
    follow = false;
    topTime = note.start - viewSeconds() * 0.25;
    clampView();
    selection = {
      start: note.start,
      end: note.end,
      ...(note.lowHz !== undefined && note.highHz !== undefined
        ? { lowHz: note.lowHz, highHz: note.highHz }
        : {}),
      ...(note.chart ? { chart: note.chart } : {}),
    };
    updateFlux();
    seek(note.start);
  },
});
let songLoad: AbortController | undefined;

let audioContext: AudioContext | undefined;
let mixer: ReturnType<typeof createMixer> | undefined;
const muted = new URLSearchParams(location.search).has("mute");
let playBuffer: AudioBuffer | undefined;
let source: AudioBufferSourceNode | undefined;
let startCtx = 0;
let startSong = 0;
let rate = 1;
let scheduledUntil = 0;
/** Ticks scheduled on the audio clock and not yet heard; a stop or a seek silences them. */
const pendingTicks = new Set<AudioBufferSourceNode>();
const scheduledTickLog: { time: number; choice: string; when: number }[] = [];
let follow = true;
/** A place in the song to come back to: `x` sets it at the playhead, enter returns to it. Kept per song. */
let marker: number | undefined;
/** The rhythm tapped in record mode for this song, in time order. */
let taps: Tap[] = [];
let tapsTimer: ReturnType<typeof setTimeout> | undefined;
/** The tap clicked on in the Custom chart: delete removes it. */
let pickedTap: Tap | undefined;
/** A Custom arrow being dragged to another moment: the tap as it is now and whether the pointer has moved yet. */
let tapDrag: { tap: Tap; y: number; moved: boolean } | undefined;
/** Where recording starts (shift + R): taps before it are not kept, so the hands can find the rhythm first. */
let recordFrom: number | undefined;
/** The taps of this visit in the order they were pressed: ⌘Z takes back the latest. */
let tapHistory: Tap[] = [];
/** The Custom taps as they were before each change (a tap, a move, a delete), newest last: what ⌘Z goes back to. */
let tapUndo: (readonly Tap[])[] = [];
const rememberTaps = (): void => {
  tapUndo.push(taps);
  if (tapUndo.length > 500) tapUndo.shift();
};
/** In local development the URL remembers the playhead (`#t=…`), so a reload carries on from there. */
let resumeAt = import.meta.env.DEV ? parseResume(location.hash) : undefined;
if (import.meta.env.DEV)
  setInterval(() => {
    const hash = resumeHash(playhead);
    if (resumeAt === undefined && location.hash !== hash)
      history.replaceState(null, "", hash);
  }, 1000);
/** The listening band: it splits the song in three parts (below, band, above), each heard or muted. Undefined: no split. */
let band: { lowHz: number; highHz: number } | undefined;
/** Which parts are heard; a click on a part of the frequency bar switches it. */
const heardParts = { below: true, band: true, above: true };
const hear = () => heardParts;
/** The current animation loop; a stop or a new start retires the one before it. */
let frameLoop = 0;

const say = (text: string) => {
  status.textContent = text;
};

// ---------------------------------------------------------------------------------------------------------------------
// Loading a song

function loadSaved<T>(
  key: string,
  parse: (stored: string) => T,
): T | undefined {
  const stored = load(key);
  if (!stored) return;
  try {
    return parse(stored);
  } catch {
    save(key, null);
  }
}

function savedTime(key: string): number | undefined {
  const seconds = Number(load(key) ?? NaN);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function resetView() {
  extraSims.length = 0;
  detector.resetReference();
  hidden.clear();
  selection = undefined;
  spectrum.flux = undefined;
  spectrum.spectra = undefined;
  detector.loading();
  spectrum.tiles = [];
  playhead = 0;
  topTime = -0.5;
}
function restoreSongEdits(data: (typeof SONGS_DATA)[number]) {
  taps = loadSaved(TAPS_KEY(data.id), (stored) => parseTaps(stored).taps) ?? [];
  tapUndo = [];
  tapHistory = [];
  pickedTap = undefined;
  recordFrom = savedTime(RECORD_FROM_KEY(data.id));
  marker = savedTime(MARKER_KEY(data.id));
  playBuffer = undefined;
  sim = parseSimfile(data.ssc);
  const edited = loadSaved(
    EDITS_KEY(data.id),
    (stored) => parseSimfile(stored).charts,
  );
  if (edited) sim = { ...sim, charts: edited };
}
function prepareSong(data: (typeof SONGS_DATA)[number]) {
  stop();
  songId = data.id;
  songSelect.value = data.id;
  const url = new URL(location.href);
  url.searchParams.set("song", data.id);
  history.replaceState(null, "", url);

  resetView();
  restoreSongEdits(data);
  rebuildCharts();
  // One chart to start with (the ones ticked last time, else Hard); the chips above the charts pick the rest.
  for (const key of hiddenAtStart(charts, parseShown(load(SHOWN_KEY))))
    hidden.add(key);
  hidden.delete(TAPPED);
  renderChips();
  notebook.render();
  renderSelection();
  say("loading audio…");
}

function preparePlayback(decoded: AudioBuffer) {
  playBuffer = decoded;
  duration = decoded.duration;
  if (resumeAt !== undefined) {
    // Back where the page was before it was reloaded.
    playhead = Math.min(resumeAt, duration);
    topTime = playhead - viewSeconds() * 0.3;
    clampView();
    resumeAt = undefined;
  }
}

function analyseAudio(url: string, signal: AbortSignal, id: string) {
  return spectrum.analyse(url, signal, {
    ensureContext,
    preparePlayback,
    draw,
    say,
    ready: () => detector.ready(),
    complete(frames) {
      updateFlux();
      say(`${id}: ${duration.toFixed(1)} s, ${frames} frames`);
    },
  });
}
async function loadSong(id: string): Promise<void> {
  const data = SONGS_DATA.find((song) => song.id === id) ?? SONGS_DATA[0]!;
  songLoad?.abort();
  songLoad = new AbortController();
  const { signal } = songLoad;
  prepareSong(data);
  const audioUrl = /^(blob:|https?:)/.test(data.audio)
    ? data.audio
    : `${BASE}${data.audio}`;
  try {
    await analyseAudio(audioUrl, signal, data.id);
  } catch (error) {
    if (signal.aborted) return;
    say(
      `could not load the audio: ${error instanceof Error ? error.message : String(error)}`,
    );
    detector.failed();
  }
  draw();
}

function fileCharts(sim: Simfile) {
  const placed: LabChart[] = sim.charts
    .filter((chart) => chart.stepsType === "dance-single")
    .map((chart, index) => placeChart(sim, chart, `song:${index}`, "song"));
  for (const [fileIndex, extra] of extraSims.entries())
    extra.sim.charts
      .filter((chart) => chart.stepsType === "dance-single")
      .forEach((chart, index) =>
        placed.push(
          placeChart(
            extra.sim,
            chart,
            `extra:${fileIndex}:${index}`,
            extra.name,
          ),
        ),
      );

  return placed;
}
function recordedChart(sim: Simfile) {
  // The tapped rhythm, as a column of its own: where each tap fell, unsnapped. Always there, empty until a tap lands,
  // so there is somewhere to drag a selection and to see the first tap arrive.
  const tapped = placeChart(
    sim,
    {
      stepsType: "dance-single",
      difficulty: "Custom",
      meter: 1,
      description: "",
      credit: "tapped in the chart lab",
      notes: taps.map((tap) => ({
        beat: tap.beat,
        column: tap.column,
        kind: "tap" as const,
      })),
    },
    TAPPED,
    "recorded",
  );

  return { ...tapped, label: "Custom" };
}
function fillTickMenu() {
  const current = tickSelect.value;
  tickSelect.replaceChildren(
    el("option", { value: "", textContent: "off" }),
    el("option", { value: "beats", textContent: "beats" }),
    el("option", {
      value: DETECTED,
      textContent: "Detected",
      disabled: !detector.result?.events.length,
    }),
    ...charts.map((chart) =>
      el("option", { value: chart.key, textContent: chart.label }),
    ),
  );
  tickSelect.value = [...tickSelect.options].some(
    (option) => option.value === current,
  )
    ? current
    : "";
}
function rebuildCharts() {
  if (!sim) return;
  charts = [...fileCharts(sim), recordedChart(sim)];
  fillTickMenu();
  detector.updateReferences();
  renderChips();
}

function setVisible(chart: LabChart, visible: boolean) {
  if (visible) hidden.delete(chart.key);
  else hidden.add(chart.key);
  save(
    SHOWN_KEY,
    JSON.stringify(
      charts
        .filter((c) => c.key.startsWith("song:") && !hidden.has(c.key))
        .map((c) => c.label),
    ),
  );
  draw();
}
function chartToggle(chart: LabChart) {
  const stats = chartStats(chart.notes);
  const sixteenths = (stats.quants[4] ?? 0) * 100;
  const chip = el("label", {
    className: "lab-chip",
    title: `${stats.steps} steps, ${stats.perSecond.toFixed(2)} a second, ${sixteenths.toFixed(0)}% on 16ths (${chart.chart.credit || "no credit"})`,
  });
  const box = el("input", {
    type: "checkbox",
    checked: !hidden.has(chart.key),
  });

  box.onchange = () => setVisible(chart, box.checked);
  chip.append(
    box,
    ` ${chart.label} `,
    el("small", {
      textContent: `${stats.perSecond.toFixed(1)}/s · ${sixteenths.toFixed(0)}% 16ths`,
    }),
  );
  return chip;
}
function renderChips() {
  chips.replaceChildren(...charts.map(chartToggle));
}

// ---------------------------------------------------------------------------------------------------------------------
// Spectrogram pictures

function audition(
  choice: string,
  { start, end }: { start: number; end: number },
): void {
  stop();
  tickSelect.value = choice;
  playhead = Math.max(0, start - 0.1);
  auditionEnd = Math.min(duration, end + 0.1);
  auditionClicks = { start, end };
  play();
}

function updateFlux() {
  detector.updateBand(
    selection?.lowHz !== undefined && selection.highHz !== undefined,
  );
  spectrum.updateFlux(selection);
}

// ---------------------------------------------------------------------------------------------------------------------
// Layout and coordinates

let layout: Layout = {
  width: 0,
  height: 0,
  columns: [],
  curvesX: 0,
  specX: 0,
  specW: 0,
};

const yOf = (time: number) => HEADER + (time - topTime) * pxPerSec;
const timeOf = (y: number) => topTime + (y - HEADER) / pxPerSec;
const viewSeconds = () => (layout.height - HEADER) / pxPerSec;

const xOfHz = (hz: number) => spectrum.xOfHz(layout, hz);
const hzOfX = (x: number) => spectrum.hzOfX(layout, x);

// ---------------------------------------------------------------------------------------------------------------------
// Drawing

function draw(): void {
  layout = computeLayout(canvas, charts, hidden);
  spectrum.draw({
    canvas,
    layout,
    overview,
    charts,
    timing: sim ? charts[0]?.timing : undefined,
    showGrid: gridInput.checked,
    t0: timeOf(HEADER),
    t1: timeOf(layout.height),
    topTime,
    pxPerSec,
    duration,
    playhead,
    clickTrack: tickSelect.value,
    songId,
    rhythm: detector.result,
    notes: notebook.list,
    selection,
    pickedTap,
    showTaps: !hidden.has(TAPPED),
    recordFrom,
    marker,
    band,
    heard: hear(),
    listening: bandSpan(),
    status: status.textContent ?? "",
    xOfHz,
    yOf,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Playback

function ensureContext(): AudioContext {
  if (audioContext) return audioContext;
  audioContext = new AudioContext();
  mixer = createMixer(audioContext, { muted });
  applyBand();
  return audioContext;
}
function applyBand() {
  mixer?.applyBand(band, hear());
}

/** Seconds into the song the listener hears now. */
function heardTime(): number {
  if (!audioContext || !source) return playhead;
  const latency = (audioContext.outputLatency || 0) + audioContext.baseLatency;
  // Never before where this run started: just after a start or a seek the first sample has not been heard yet.
  return Math.max(
    startSong,
    startSong + (audioContext.currentTime - latency - startCtx) * rate,
  );
}

function togglePlay(): void {
  if (source) stop();
  else play();
}

/** Starts playback from the playhead. Synchronous, so a second call while one is starting finds `source` set. */
const PLAYBACK_LEAD_SECONDS = 0.05;
function scheduleSource(source: AudioBufferSourceNode, context: AudioContext) {
  startSong = Math.max(0, Math.min(playhead, duration - PLAYBACK_LEAD_SECONDS));
  startCtx = context.currentTime + PLAYBACK_LEAD_SECONDS;
  scheduledUntil = startSong;
  if (auditionEnd !== undefined)
    source.start(startCtx, startSong, Math.max(0.01, auditionEnd - startSong));
  else source.start(startCtx, startSong);
}
function play(): void {
  if (!playBuffer || source) return;
  const context = ensureContext();
  void context.resume();
  rate = Number(speedSelect.value) || 1;
  source = context.createBufferSource();
  source.buffer = playBuffer;
  source.playbackRate.value = rate;
  source.connect(mixer?.mixIn ?? context.destination);
  scheduleSource(source, context);
  const mine = source;
  source.onended = () => {
    if (source === mine) stop();
  };
  follow = true;
  playButton.textContent = "❚❚ Pause";
  const loop = ++frameLoop;
  requestAnimationFrame(() => frame(loop));
}

function stop(): void {
  frameLoop++;
  if (source) {
    playhead = Math.max(0, heardTime());
    const old = source;
    source = undefined;
    old.onended = null;
    try {
      old.stop();
    } catch {
      /* already ended */
    }
  }
  cancelTicks();
  auditionEnd = undefined;
  auditionClicks = undefined;
  playButton.textContent = "▶ Play";
  draw();
}

/** Retire clicks from the previous source/settings, including the audio-clock lookahead. */
function cancelTicks(): void {
  for (const tick of pendingTicks) {
    tick.onended = null;
    try {
      tick.stop();
    } catch {
      /* already ended */
    }
  }
  pendingTicks.clear();
  scheduledTickLog.length = 0;
  scheduledUntil =
    source && audioContext
      ? Math.max(
          startSong,
          startSong + (audioContext.currentTime - startCtx) * rate,
        )
      : playhead;
}

function chartClickTimes(choice: string, horizon: number): number[] {
  const times: number[] = [];
  const chart = charts.find((c) => c.key === choice);
  let last = -1;
  for (const note of chart?.notes ?? [])
    if (
      note.kind !== "mine" &&
      note.time >= scheduledUntil &&
      note.time < horizon &&
      note.time !== last
    ) {
      times.push(note.time);
      last = note.time;
    }
  return times;
}

function clickTimes(choice: string, horizon: number): number[] {
  const times: number[] = [];
  if (choice === "beats") {
    const timing = charts[0]?.timing;
    if (timing)
      for (
        let beat = Math.ceil(timing.beatAt(scheduledUntil));
        timing.timeAt(beat) < horizon;
        beat++
      )
        times.push(timing.timeAt(beat));
  } else if (choice === DETECTED) {
    for (const event of detector.result?.events ?? [])
      if (event.time >= scheduledUntil && event.time < horizon)
        times.push(event.time);
  } else return chartClickTimes(choice, horizon);
  return times;
}

function withinAudition(time: number) {
  if (!auditionClicks) return true;
  return !(time < auditionClicks.start || time > auditionClicks.end);
}
const TICK_LOG_SIZE = 128;
const LOOK_AHEAD_SECONDS = 0.3;
function queueTick(
  audioContext: AudioContext,
  mixer: ReturnType<typeof createMixer>,
  time: number,
  choice: string,
) {
  // Music has a short lead/tail; both click sources use exactly the scored phrase.
  if (!withinAudition(time)) return;
  const when = startCtx + (time - startSong) / rate;
  if (when < audioContext.currentTime) return;
  const tick = audioContext.createBufferSource();
  tick.buffer = mixer.tickBuffer;
  tick.connect(mixer.audioOutput);
  tick.onended = () => pendingTicks.delete(tick);
  pendingTicks.add(tick);
  tick.start(when);
  scheduledTickLog.push({ time, choice, when });
  if (scheduledTickLog.length > TICK_LOG_SIZE) scheduledTickLog.shift();
}
function scheduleTicks(): void {
  if (!audioContext || !source || !mixer) return;
  const choice = tickSelect.value;
  // Look ahead on the audio clock, not the heard time: output latency must not eat the lookahead.
  const horizon = Math.min(
    auditionEnd ?? duration,
    startSong +
      (audioContext.currentTime + LOOK_AHEAD_SECONDS - startCtx) * rate,
  );
  if (horizon <= scheduledUntil || !choice) {
    scheduledUntil = Math.max(scheduledUntil, horizon);
    return;
  }
  const times = clickTimes(choice, horizon);
  for (const time of times) queueTick(audioContext, mixer, time, choice);
  scheduledUntil = horizon;
}

function frame(loop: number): void {
  if (!source || loop !== frameLoop) return;
  playhead = heardTime();
  scheduleTicks();
  if (follow) {
    const seconds = viewSeconds();
    const wanted = playhead - seconds * 0.3;
    if (Math.abs(wanted - topTime) > 0.001) topTime = wanted;
  }
  draw();
  requestAnimationFrame(() => frame(loop));
}

function seek(time: number): void {
  const playing = Boolean(source);
  if (playing) stop();
  playhead = Math.max(0, Math.min(duration, time));
  if (playing) play();
  else draw();
}

/** Record mode: a tap at the moment it is heard, drawn at once and saved shortly after. */
function recordTap(column: number): void {
  const timing = charts[0]?.timing;
  if (!source || !timing) return;
  const time = Math.max(0, heardTime());
  if (recordFrom !== undefined && time < recordFrom) return;
  const tap: Tap = {
    time: Number(time.toFixed(3)),
    beat: Number(timing.beatAt(time).toFixed(3)),
    column,
  };
  tapHistory.push(tap);
  rememberTaps();
  taps = addTap(taps, tap);
  hidden.delete(TAPPED);
  rebuildCharts();
  saveTaps();
}

function saveTaps(): void {
  const file: TapsFile = { version: 1, song: songId, taps };
  save(TAPS_KEY(songId), taps.length ? writeTaps(file) : null);
  // To the folder on this machine once the tapping pauses, not on every tap.
  clearTimeout(tapsTimer);
  tapsTimer = setTimeout(
    () => void notebook.writeToDevServer(undefined, file),
    600,
  );
}

/** Takes back the tap pressed last (then the one before it, and so on). */
function removeNearestTap() {
  // Nothing pressed since the page opened: the tap nearest the playhead, within a second, goes instead.
  const here = heardTime();
  const tap =
    tapHistory.pop() ??
    taps
      .filter((other) => Math.abs(other.time - here) <= 1)
      .sort((a, b) => Math.abs(a.time - here) - Math.abs(b.time - here))[0];
  if (!tap) {
    say("no tap to undo: put the playhead on one and press ⌘Z");
    return;
  }
  taps = removeTap(taps, tap);
  rebuildCharts();
  saveTaps();
  draw();
  say(`removed the tap at ${tap.time.toFixed(2)} s`);
}
function undoTap(): void {
  // The last change made on this page, whatever it was: a tap, a move or a delete.
  const before = tapUndo.pop();
  if (before) {
    taps = [...before];
    tapHistory = tapHistory.filter((tap) => taps.includes(tap));
    pickedTap = undefined;
    tapDrag = undefined;
    rebuildCharts();
    saveTaps();
    draw();
    say(`undone: ${taps.length} tap${taps.length === 1 ? "" : "s"} again`);
    return;
  }

  removeNearestTap();
}

/** Puts a Custom tap at another moment, keeps it selected and stores the taps. */
function retimeTap(tap: Tap, time: number, store = true): Tap {
  const timing = charts[0]?.timing;
  if (!timing) return tap;
  const result = moveTap(taps, tap, time, timing.beatAt(Math.max(0, time)));
  taps = result.taps;
  tapHistory = tapHistory.map((other) =>
    other === tap ? result.moved : other,
  );
  pickedTap = result.moved;
  rebuildCharts();
  if (store) saveTaps();
  draw();
  return result.moved;
}

/** Moves the selected tap one line of the edit snap earlier (-1) or later (1), or by 10 ms with `fine`. */
function nudgePickedTap(direction: 1 | -1, fine: boolean): void {
  const timing = charts[0]?.timing;
  if (!pickedTap || !timing) return;
  const time = fine
    ? pickedTap.time + direction * 0.01
    : timing.timeAt(
        gridStep(pickedTap.beat, Number(snapSelect.value) || 4, direction),
      );
  rememberTaps();
  const moved = retimeTap(pickedTap, time);
  say(
    `tap moved to ${moved.time.toFixed(2)} s (beat ${moved.beat.toFixed(2)})`,
  );
}

/** Deletes the Custom chart's taps inside the selection, when the selection was dragged over that chart. */
function deleteTap(tap: Tap) {
  pickedTap = undefined;
  rememberTaps();
  taps = removeTap(taps, tap);
  tapHistory = tapHistory.filter((other) => other !== tap);
  rebuildCharts();
  saveTaps();
  draw();
  say(`deleted the tap at ${tap.time.toFixed(2)} s`);
  return true;
}
function deleteSelectedTaps(): boolean {
  if (pickedTap) return deleteTap(pickedTap);
  if (!selection || selection.chart !== "Custom") return false;
  const left = removeSpan(taps, selection.start, selection.end);
  const gone = taps.length - left.length;
  rememberTaps();
  taps = left;
  tapHistory = tapHistory.filter((tap) => left.includes(tap));
  selection = undefined;
  spectrum.flux = undefined;
  rebuildCharts();
  saveTaps();
  renderSelection();
  draw();
  say(`deleted ${gone} tap${gone === 1 ? "" : "s"}`);
  return true;
}

function clearTaps(): void {
  if (!taps.length) return;
  rememberTaps();
  taps = [];
  tapHistory = [];
  rebuildCharts();
  saveTaps();
  draw();
}

/** A seek from the keyboard: moves the playhead from where it is heard, and brings the view back to it. */
function seekBy(seconds: number): void {
  seek(heardTime() + seconds);
  follow = true;
  topTime = revealTop(playhead, topTime, viewSeconds());
  clampView();
  draw();
}

// ---------------------------------------------------------------------------------------------------------------------
// Pointer: select, seek, edit

interface Drag {
  x: number;
  y: number;
  zone: "spectrum" | "chart" | "ruler";
  chart?: LabChart;
}
let drag: Drag | undefined;
/** A drag on the frequency axis: where it started, the box as it was, and what it took hold of. */
let bandDrag:
  { x: number; start: Span; grab: Grab; moved: boolean } | undefined;

/** The listening band on the frequency axis as it is drawn now, in canvas pixels. */
function bandSpan(): Span {
  const { specX, specW } = layout;
  if (!band) return { from: specX, to: specX + specW };
  const clamp = (x: number) => Math.max(specX, Math.min(specX + specW, x));
  return { from: clamp(xOfHz(band.lowHz)), to: clamp(xOfHz(band.highHz)) };
}

function zoneAt(x: number): Drag["zone"] {
  if (x < RULER) return "ruler";
  if (x >= layout.curvesX) return "spectrum";
  return "chart";
}

type Point = Pick<Drag, "x" | "y">;
function pointerPosition(event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  return { x, y };
}

function pressHeader(event: PointerEvent, { x, y }: Point) {
  if (x < layout.specX) {
    // A chart's "♪ click" switch: its steps tick during playback, or stop ticking.
    const column = layout.columns.find(
      (c) => x >= c.x + CLICK_X - 4 && x < c.x + LANE * 4 && y < 17,
    );
    if (column) {
      tickSelect.value =
        tickSelect.value === column.chart.key ? "" : column.chart.key;
      cancelTicks();
      draw();
    }
    return;
  }
  const span = bandSpan();
  bandDrag = { x, start: span, grab: grabAt(span, x), moved: false };
  canvas.setPointerCapture(event.pointerId);
}

function tapAtPoint(
  { x, y }: Point,
  column: Layout["columns"][number] | undefined,
) {
  return column?.chart.key === TAPPED
    ? tapAt(
        taps,
        timeOf(y),
        Math.floor((x - column.x) / LANE),
        (LANE * 0.55) / pxPerSec,
      )
    : undefined;
}

function pressPointer(event: PointerEvent) {
  const point = pointerPosition(event);
  const { x, y } = point;
  if (y < HEADER) return pressHeader(event, point);
  const zone = zoneAt(x);
  const column = layout.columns.find((c) => x >= c.x && x < c.x + LANE * 4);
  if (zone === "chart" && editInput.checked && column) {
    editTap(column.chart, {
      column: Math.floor((x - column.x) / LANE),
      time: timeOf(y),
    });
    return;
  }
  // A press on one of the Custom chart's arrows takes hold of it: a drag moves it in time, a click selects it.
  const held = tapAtPoint(point, column);
  if (held) tapDrag = { tap: held, y, moved: false };
  drag = { x, y, zone, ...(column ? { chart: column.chart } : {}) };
  canvas.setPointerCapture(event.pointerId);
}
canvas.addEventListener("pointerdown", pressPointer);

function moveBand(press: NonNullable<typeof bandDrag>, x: number) {
  // A press that does not move is a click (it switches a part on pointerup), not a drag of the box.
  if (!press.moved && Math.abs(x - press.x) < 4) return;
  press.moved = true;
  const { specX, specW } = layout;
  const span = dragSpan(
    press.start,
    press.grab,
    press.x,
    x,
    specX,
    specX + specW,
  );
  band = coversAll(span, specX, specX + specW)
    ? undefined
    : { lowHz: hzOfX(span.from), highHz: hzOfX(span.to) };
  applyBand();
  draw();
}

function updateBandCursor({ x, y }: Point) {
  // Over the frequency axis the cursor says what a press would do to the listening band.
  const grab =
    y < HEADER && x >= layout.specX ? grabAt(bandSpan(), x) : undefined;
  canvas.style.cursor =
    grab === "move"
      ? "grab"
      : grab === "low" || grab === "high"
        ? "ew-resize"
        : "";
}

function movePointer(event: PointerEvent) {
  const point = pointerPosition(event);
  const { x, y } = point;
  if (bandDrag) return moveBand(bandDrag, x);
  if (!drag) return updateBandCursor(point);
  if (Math.abs(y - drag.y) < 4 && Math.abs(x - drag.x) < 4) return;
  if (tapDrag) {
    // The arrow follows the pointer, unsnapped; it is stored when the pointer lets go.
    if (!tapDrag.moved) rememberTaps();
    tapDrag.moved = true;
    tapDrag.tap = retimeTap(tapDrag.tap, timeOf(y), false);
    return;
  }
  selection = selectionFrom(drag, point);
  draw();
}

canvas.addEventListener("pointermove", movePointer);

canvas.addEventListener("dblclick", (event) => {
  const rect = canvas.getBoundingClientRect();
  if (event.clientY - rect.top >= HEADER || !band) return;
  band = undefined;
  heardParts.below = heardParts.band = heardParts.above = true;
  applyBand();
  draw();
});

canvas.addEventListener("pointercancel", () => {
  bandDrag = undefined;
  drag = undefined;
  if (tapDrag?.moved) saveTaps();
  tapDrag = undefined;
});

function finishBandDrag(press: NonNullable<typeof bandDrag>) {
  bandDrag = undefined;
  if (!press.moved && band) {
    // A click on the bar: the part under it (below the band, the band, above it) is muted or heard again.
    const part = partAt(press.start, press.x);
    heardParts[part] = !heardParts[part];
    applyBand();
    draw();
  }
}

function pickOrSeek(point: Point) {
  const { x, y } = point;
  // A click on one of the Custom chart's arrows picks it (delete removes it); anywhere else moves the playhead.
  const column = layout.columns.find((c) => x >= c.x && x < c.x + LANE * 4);
  const picked = tapAtPoint(point, column);
  if (picked) {
    pickedTap = picked;
    say(
      `tap at ${picked.time.toFixed(2)} s selected: drag it or press W S to move it, delete removes it, ⌘Z undoes`,
    );
    draw();
    return;
  }
  pickedTap = undefined;
  seek(timeOf(y));
}

function finishSelection(start: Drag, point: Point) {
  pickedTap = undefined;
  selection = selectionFrom(start, point);
  // A box dragged on the spectrogram is also the listening band, so its frequencies can be heard alone or muted.
  if (selection.lowHz !== undefined && selection.highHz !== undefined) {
    band = { lowHz: selection.lowHz, highHz: selection.highHz };
    applyBand();
  }
  updateFlux();
  renderSelection();
  draw();
}

function releasePointer(event: PointerEvent) {
  if (bandDrag) return finishBandDrag(bandDrag);
  if (!drag) return;
  const point = pointerPosition(event);
  const { x, y } = point;
  const start = drag;
  drag = undefined;
  const dragged = tapDrag;
  tapDrag = undefined;
  if (dragged?.moved) {
    saveTaps();
    say(
      `tap moved to ${dragged.tap.time.toFixed(2)} s: W S move it a line of the snap, ⇧W ⇧S by 10 ms, ⌘Z undoes`,
    );
    return;
  }
  if (Math.abs(y - start.y) < 4 && Math.abs(x - start.x) < 4)
    return pickOrSeek(point);
  finishSelection(start, point);
}
canvas.addEventListener("pointerup", releasePointer);

function selectionFrom(start: Drag, { x, y }: Point): Selection {
  const a = Math.max(0, timeOf(start.y));
  const b = Math.max(0, timeOf(y));
  const span: Selection = { start: Math.min(a, b), end: Math.max(a, b) };
  if (start.zone === "spectrum" && start.x >= layout.specX) {
    const hzA = hzOfX(Math.max(layout.specX, start.x));
    const hzB = hzOfX(Math.max(layout.specX, x));
    span.lowHz = Math.round(Math.min(hzA, hzB));
    span.highHz = Math.round(Math.max(hzA, hzB));
  } else if (start.zone === "chart" && start.chart)
    span.chart = start.chart.label;
  return span;
}

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const rect = canvas.getBoundingClientRect();
      zoom(Math.exp(-event.deltaY * 0.002), event.clientY - rect.top);
    } else {
      follow = false;
      topTime +=
        (event.deltaY + (event.shiftKey ? event.deltaX : 0)) / pxPerSec;
      clampView();
      draw();
    }
  },
  { passive: false },
);

function zoom(factor: number, anchorY = layout.height / 2): void {
  const anchor = timeOf(anchorY);
  pxPerSec = Math.max(20, Math.min(1200, pxPerSec * factor));
  topTime = anchor - (anchorY - HEADER) / pxPerSec;
  clampView();
  draw();
}

function clampView(): void {
  topTime = Math.max(-2, Math.min(duration - viewSeconds() * 0.2, topTime));
}

const overviewJump = (event: PointerEvent) => {
  const rect = overview.getBoundingClientRect();
  follow = false;
  topTime =
    ((event.clientY - rect.top) / rect.height) * duration - viewSeconds() / 2;
  clampView();
  draw();
};
overview.addEventListener("pointerdown", (event) => {
  overview.setPointerCapture(event.pointerId);
  overviewJump(event);
});
overview.addEventListener("pointermove", (event) => {
  if (event.buttons) overviewJump(event);
});

// ---------------------------------------------------------------------------------------------------------------------
// Editing

function editTap(
  chart: LabChart,
  { column, time }: { column: number; time: number },
): void {
  if (!sim || chart.source !== "song") {
    say(
      "only the song's own charts can be edited; export a loaded file's charts by loading them as the song",
    );
    return;
  }
  const index = Number(chart.key.split(":")[1]);
  const songCharts = sim.charts.filter((c) => c.stepsType === "dance-single");
  const target = songCharts[index];
  if (!target) return;
  const beat = snapBeat(
    chart.timing.beatAt(time),
    Number(snapSelect.value) || 4,
  );
  const last = chart.timing.beatAt(duration);
  if (beat < 0 || beat > last) {
    say("taps go between the song's first beat and its end");
    return;
  }
  const replaced: SimChart = toggleTap(target, beat, column);
  sim = {
    ...sim,
    charts: sim.charts.map((c) => (c === target ? replaced : c)),
  };
  save(EDITS_KEY(songId), writeSsc(sim));
  rebuildCharts();
  draw();
}

function resetEdits(): void {
  save(EDITS_KEY(songId), null);
  void loadSong(songId);
}

function exportSsc(): void {
  if (sim)
    download({
      name: `${songId}.ssc`,
      text: writeSsc(sim),
      type: "text/plain",
    });
}

sscInput.addEventListener("change", () => void addSscFiles());
async function addSscFiles(): Promise<void> {
  for (const file of sscInput.files ?? []) {
    try {
      extraSims.push({ name: file.name, sim: parseSimfile(await file.text()) });
    } catch (error) {
      say(
        `${file.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  sscInput.value = "";
  rebuildCharts();
  draw();
}

// ---------------------------------------------------------------------------------------------------------------------
// Selection panel and notes

function renderSelection() {
  notebook.showSelection(selection, charts, hidden);
}

// ---------------------------------------------------------------------------------------------------------------------
// Controls

songSelect.onchange = () => void loadSong(songSelect.value);
viewSelect.onchange = () => {
  spectrum.buildTiles();
  draw();
};
floorInput.oninput = () => {
  spectrum.buildTiles();
  draw();
};
gridInput.onchange = () => draw();
recordInput.onchange = () => {
  document.body.classList.toggle("lab-recording", recordInput.checked);
  recordInput.blur();
  say(
    recordInput.checked
      ? "recording: play the song and tap WASD or IJKL"
      : "recording off",
  );
};
speedSelect.onchange = () => {
  if (source) {
    const end = auditionEnd;
    const clicks = auditionClicks;
    stop();
    auditionEnd = end;
    auditionClicks = clicks;
    play();
  }
};
tickSelect.onchange = () => {
  cancelTicks();
  draw();
};
function setRecording(enabled: boolean): void {
  recordInput.checked = enabled;
  recordInput.onchange?.(new Event("change"));
}

/** Set the recording start at the playhead, or remove it when pressed again near the line. */
function toggleRecordingStart(): void {
  const here = Math.max(0, heardTime());
  if (recordFrom !== undefined && Math.abs(recordFrom - here) < 0.3) {
    recordFrom = undefined;
    save(RECORD_FROM_KEY(songId), null);
    say("recording start line removed");
  } else {
    recordFrom = here;
    save(RECORD_FROM_KEY(songId), here.toFixed(3));
    if (!recordInput.checked) setRecording(true);
    say(
      `recording starts at ${here.toFixed(2)} s: taps before it are not kept`,
    );
  }
  draw();
}

function handleEditShortcut(
  event: KeyboardEvent,
  shortcut: NonNullable<ReturnType<typeof labShortcut>>,
) {
  switch (shortcut.type) {
    case "delete":
      if (deleteSelectedTaps()) event.preventDefault();
      return;
    case "undo":
      event.preventDefault();
      undoTap();
      return;
    case "record-from":
      toggleRecordingStart();
      return;
    case "record":
      setRecording(!recordInput.checked);
      return;
    case "nudge":
      event.preventDefault();
      nudgePickedTap(shortcut.direction, shortcut.fine);
      return;
    case "tap":
      event.preventDefault();
      if (!event.repeat) recordTap(shortcut.column);
      return;
    case "clear-selection":
      selection = undefined;
      spectrum.flux = undefined;
      renderSelection();
      draw();
  }
}
type Shortcut = NonNullable<ReturnType<typeof labShortcut>>;
function playbackKey(
  event: KeyboardEvent,
  target: HTMLElement | null,
  seconds?: number,
) {
  // Playback takes precedence over the focused button, menu, or slider.
  if (target !== document.body) target?.blur();
  event.preventDefault();
  if (seconds !== undefined) seekBy(seconds);
  else if (!event.repeat) togglePlay();
}
function timelineKey(event: KeyboardEvent, shortcut: Shortcut) {
  switch (shortcut.type) {
    case "zoom":
      zoom(shortcut.factor);
      return;
    case "scroll":
      event.preventDefault();
      follow = false;
      topTime += shortcut.direction * viewSeconds() * 0.15;
      clampView();
      draw();
      return;
    default:
      handleEditShortcut(event, shortcut);
  }
}
function handleShortcut(event: KeyboardEvent) {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (typingIn(target)) return;
  const shortcut = labShortcut(event, {
    canNudge: Boolean(pickedTap && !source),
    recording: recordInput.checked,
    marker,
  });
  if (!shortcut) return;
  switch (shortcut.type) {
    case "play":
    case "seek":
      return playbackKey(
        event,
        target,
        shortcut.type === "seek" ? shortcut.seconds : undefined,
      );
    case "mark":
      marker = Math.max(0, heardTime());
      save(MARKER_KEY(songId), marker.toFixed(3));
      draw();
      return;
    case "return-to-marker":
      event.preventDefault();
      if (target !== document.body) target?.blur();
      seekBy(shortcut.time - heardTime());
      return;

    default:
      return timelineKey(event, shortcut);
  }
}
window.addEventListener("keydown", handleShortcut);

new ResizeObserver(() => draw()).observe(stage);

/** For the console and automated checks. */
(window as unknown as { chartLab: unknown }).chartLab = {
  state: () => ({
    song: songId,
    duration,
    frames: spectrum.spectra?.frames ?? 0,
    charts: charts.map((c) => ({
      key: c.key,
      label: c.label,
      notes: c.notes.length,
    })),
    notes: notebook.list.length,
    playhead,
    topTime,
    pxPerSec,
    selection,
    playing: Boolean(source),
    auditionEnd,
    tick: tickSelect.value,
    muted,
    outputGain: mixer?.audioOutput.gain.value,
    pendingTicks: pendingTicks.size,
    scheduledTicks: [...scheduledTickLog],
    rhythm: detector.result
      ? { options: detector.result.options, events: detector.result.events }
      : undefined,
    comparison: detector.comparison(),
  }),
  select: (span: Selection) => {
    selection = span;
    updateFlux();
    renderSelection();
    draw();
  },
  view: (top: number, scale: number) => {
    topTime = top;
    pxPerSec = scale;
    follow = false;
    draw();
  },
};

void notebook.sync();

void loadSong(
  new URLSearchParams(location.search).get("song") ?? "final-chase",
);
