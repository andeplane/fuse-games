/**
 * Fusemania's chart lab: a developer page (not in the game's menus) for reviewing generated step charts against the
 * music. Time runs down the page; the charts sit beside a constant-Q spectrogram (or the mel bands ChartNet reads),
 * with playback, an assist tick, tap editing and review notes on time spans and frequency bands.
 *
 * Served at `<base>fusemania/chart-lab.html`; `?song=<id>` picks the song.
 */
import "./lab.css";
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
  type PlacedNote,
  type Quant,
} from "./charts.js";
import {
  describeNote,
  mergeNotes,
  NOTE_TAGS,
  parseNotes,
  writeNotes,
  type LabNote,
  type NoteTag,
  type NotesFile,
} from "./notes.js";
import {
  bandFlux,
  detailBinAt,
  detailHz,
  FRAMES_PER_SECOND,
  LAB_RATE,
  MEL_BANDS,
  melBandAt,
  melBandHz,
  quantile,
  type Spectra,
} from "./spectrum.js";
import type { RhythmResult } from "./rhythm.js";
import { scoreRhythm } from "./rhythm-score.js";
import { LEVELS, mapReferences, type Level } from "./rhythm-policy.js";
import {
  adjustedRhythm,
  policyDescription,
  songPolicies,
} from "./policy-preview.js";
import { analyseSpectrum, analyseRhythm, monoSamples } from "./analysis.js";
import { parseResume, resumeHash, revealTop, typingIn } from "./playback.js";
import { labShortcut } from "./shortcuts.js";
import { hiddenAtStart, parseShown } from "./shown.js";
import { NOTES_UPLOAD_PATH, writeNotesUpload } from "./notes-upload.js";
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
  partsMix,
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
import { drawPlot } from "./plot.js";
import { spectrumTiles } from "./plot-spectrum.js";

const BASE = import.meta.env.BASE_URL;
const NOTES_KEY = "fusemania-lab:notes";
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

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
};
const button = (
  label: string,
  onClick: () => void,
  title = "",
): HTMLButtonElement =>
  el("button", { type: "button", textContent: label, title, onclick: onClick });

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
const rhythmMode = el("select", { title: "Rhythm detection mode" });
rhythmMode.append(
  el("option", { value: "melody", textContent: "Harmonic note attacks" }),
  el("option", { value: "attacks", textContent: "Band note attacks" }),
);
rhythmMode.value = "melody";
const rhythmVoice = el("select", { title: "Rhythm layer / analysis band" });
rhythmVoice.append(
  el("option", { value: "auto", textContent: "Auto · lead phrases / bass" }),
  el("option", { value: "lead", textContent: "Lead · 200–3000 Hz" }),
  el("option", { value: "bass", textContent: "Bass · 40–250 Hz" }),
  el("option", { value: "selected", textContent: "Selected / listening band" }),
);
rhythmMode.disabled = true;
const rhythmSensitivity = el("input", {
  type: "range",
  min: "0",
  max: "1",
  step: "0.05",
  value: "0.6",
  title: "Higher sensitivity includes quieter attacks",
});
const sensitivityValue = el("output", { textContent: "60%" });
const rhythmGap = el("select", {
  title:
    "Closest candidate spacing follows the song's local tempo, in quarter-note beats",
});
for (const subdivision of [8, 12, 16, 24, 32, 48])
  rhythmGap.append(
    el("option", {
      value: String(4 / subdivision),
      textContent: `${subdivision}${subdivision === 32 ? "nds" : "ths"}`,
    }),
  );
rhythmGap.value = String(1 / 8);
const detectButton = button(
  "Detect rhythm",
  () => void runRhythm(),
  "Analyse the selected phrase using the chosen musical layer and tempo-relative spacing",
);
const listenButton = button(
  "Listen",
  () => listenToRhythm(),
  "Play the analysed span with a click on each detected event",
);
const eventsButton = button(
  "Download events",
  () => {
    if (rhythm)
      download(
        `${songId}-detected-rhythm.json`,
        JSON.stringify(
          {
            version: 1,
            song: songId,
            experimental: true,
            policy: policySelect.value
              ? { level: policySelect.value, ...policiesForSong() }
              : undefined,
            frameSeconds: 1 / FRAMES_PER_SECOND,
            ...rhythm,
            pitch: Array.from(rhythm.pitch),
            novelty: Array.from(rhythm.novelty),
          },
          null,
          2,
        ),
        "application/json",
      );
  },
  "Download unsnapped event times, pitch trace and novelty features (experimental, not training labels)",
);
const rhythmStatus = el("p", {
  className: "lab-dim",
  textContent: "Loading audio analysis…",
});
rhythmStatus.setAttribute("role", "status");
const referenceSelect = el("select", {
  title: "Reference chart for timing comparison",
});
const policySelect = el("select", { title: "Difficulty policy" });
policySelect.append(
  el("option", { value: "", textContent: "Raw detector" }),
  ...LEVELS.map((level) => el("option", { value: level, textContent: level })),
);
const policyText = el("p", {
  className: "lab-dim",
  textContent: "Choose a difficulty to audition its Decisions policy.",
});
const comparisonText = el("p", {
  className: "lab-dim",
  textContent: "Detect rhythm to compare it with a chart.",
});
const referenceListen = button(
  "Listen to reference",
  () => {
    if (!rhythm || !referenceSelect.value) return;
    audition(referenceSelect.value, rhythm.options.start, rhythm.options.end);
  },
  "Play the same span with clicks from the reference chart",
);
referenceListen.disabled = true;
const rhythmBox = el(
  "section",
  { className: "lab-card lab-rhythm" },
  el("h2", { textContent: "Rhythm experiment" }),
  el("p", {
    className: "lab-dim",
    textContent:
      "Auto follows articulated lead phrases and uses bass elsewhere. Choose Lead, Bass, or your selected band to compare. Closest spacing follows the local tempo.",
  }),
  el("label", { className: "lab-rhythm-control" }, "Follow ", rhythmMode),
  el(
    "label",
    { className: "lab-rhythm-control" },
    "Sensitivity ",
    rhythmSensitivity,
    sensitivityValue,
  ),
  el("label", { className: "lab-rhythm-control" }, "Layer ", rhythmVoice),
  el("label", { className: "lab-rhythm-control" }, "Finest rhythm ", rhythmGap),
  el("label", { className: "lab-rhythm-control" }, "Difficulty ", policySelect),
  policyText,
  el(
    "div",
    { className: "lab-row" },
    detectButton,
    listenButton,
    button(
      "Clear",
      () => clearRhythm(),
      "Remove only the experimental detections",
    ),
  ),
  rhythmStatus,
  eventsButton,
  el(
    "label",
    { className: "lab-rhythm-control" },
    "Reference ",
    referenceSelect,
  ),
  comparisonText,
  referenceListen,
  el("p", {
    className: "lab-dim",
    textContent:
      "White trace: estimated pitch. Orange dots: note attacks. Pitch changes are exported as features, separately from steps. Charts and your taps are unchanged.",
  }),
);
detectButton.disabled = listenButton.disabled = eventsButton.disabled = true;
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
  rhythmBox,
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
let spectra: Spectra | undefined;
let rhythm: RhythmResult | undefined;
let rhythmRun: AbortController | undefined;
let auditionEnd: number | undefined;
let rawRhythm: RhythmResult | undefined;
let auditionClicks: { start: number; end: number } | undefined;
let tiles: { canvas: HTMLCanvasElement; from: number; frames: number }[] = [];
let flux: Float32Array | undefined;
let fluxScale = 1;
let onsetScale = 1;
let topTime = -0.5;
let pxPerSec = 180;
let playhead = 0;
let selection: Selection | undefined;
let notes: NotesFile = readStoredNotes();
let linkedFile: FileSystemFileHandle | undefined;
let songLoad: AbortController | undefined;

let audioContext: AudioContext | undefined;
let audioOutput: GainNode | undefined;
const muted = new URLSearchParams(location.search).has("mute");
let playBuffer: AudioBuffer | undefined;
let source: AudioBufferSourceNode | undefined;
let startCtx = 0;
let startSong = 0;
let rate = 1;
let scheduledUntil = 0;
let tickBuffer: AudioBuffer | undefined;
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
/**
 * The playback graph: every song source goes in at `mixIn` and reaches the output untouched (`dryGain`) or as three
 * parts: below the band (`belowFilters`, 2 low-pass at its lower edge), the band (`bandFilters`, 2 high-pass and
 * 2 low-pass) and above it (`aboveFilters`, 2 high-pass at its upper edge).
 */
let mixIn: GainNode | undefined;
let dryGain: GainNode | undefined;
let belowGain: GainNode | undefined;
let bandGain: GainNode | undefined;
let aboveGain: GainNode | undefined;
let belowFilters: BiquadFilterNode[] = [];
let bandFilters: BiquadFilterNode[] = [];
let aboveFilters: BiquadFilterNode[] = [];
/** Which parts are heard; a click on a part of the frequency bar switches it. */
const heardParts = { below: true, band: true, above: true };
const hear = () => heardParts;
/** The current animation loop; a stop or a new start retires the one before it. */
let frameLoop = 0;

function readStoredNotes(): NotesFile {
  const text = load(NOTES_KEY);
  if (!text) return { version: 1, notes: [] };
  try {
    return parseNotes(text);
  } catch {
    return { version: 1, notes: [] };
  }
}

const say = (text: string) => {
  status.textContent = text;
};

// ---------------------------------------------------------------------------------------------------------------------
// Loading a song

const RHYTHM_READY = "Ready. Select a phrase or detect over the whole song.";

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

function prepareSong(data: (typeof SONGS_DATA)[number]) {
  stop();
  songId = data.id;
  songSelect.value = data.id;
  const url = new URL(location.href);
  url.searchParams.set("song", data.id);
  history.replaceState(null, "", url);
  extraSims.length = 0;
  referenceSelect.value = "";
  hidden.clear();
  selection = undefined;
  flux = undefined;
  spectra = undefined;
  clearRhythm();
  detectButton.disabled = true;
  rhythmStatus.textContent = "Loading audio analysis…";
  tiles = [];
  playhead = 0;
  topTime = -0.5;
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
  rebuildCharts();
  // One chart to start with (the ones ticked last time, else Hard); the chips above the charts pick the rest.
  for (const key of hiddenAtStart(charts, parseShown(load(SHOWN_KEY))))
    hidden.add(key);
  hidden.delete(TAPPED);
  renderChips();
  renderNotes();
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

async function analyseAudio(audioUrl: string, signal: AbortSignal, id: string) {
  const bytes = await (await fetch(audioUrl, { signal })).arrayBuffer();
  signal.throwIfAborted();
  const context = ensureContext();
  const decoded = await context.decodeAudioData(bytes.slice(0));
  signal.throwIfAborted();
  preparePlayback(decoded);
  const offline = new OfflineAudioContext(1, 1, LAB_RATE);
  const low = await offline.decodeAudioData(bytes);
  signal.throwIfAborted();
  const mono = monoSamples(low);
  say("analysing audio…");
  draw();
  const result = await analyseSpectrum(mono, signal, say);
  signal.throwIfAborted();
  spectra = result;
  detectButton.disabled = false;
  rhythmStatus.textContent = RHYTHM_READY;
  onsetScale = Math.max(1e-6, quantile(result.onset, 0.995));
  buildTiles();
  updateFlux();
  say(`${id}: ${duration.toFixed(1)} s, ${result.frames} frames`);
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
    rhythmStatus.textContent =
      "Audio analysis unavailable. Select the song again to retry.";
  }
  draw();
}

function rebuildCharts(): void {
  if (!sim) return;
  const placed: LabChart[] = sim.charts
    .filter((chart) => chart.stepsType === "dance-single")
    .map((chart, index) => placeChart(sim!, chart, `song:${index}`, "song"));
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
  placed.push({ ...tapped, label: "Custom" });
  charts = placed;
  const current = tickSelect.value;
  tickSelect.replaceChildren(
    el("option", { value: "", textContent: "off" }),
    el("option", { value: "beats", textContent: "beats" }),
    el("option", {
      value: DETECTED,
      textContent: "Detected",
      disabled: !rhythm?.events.length,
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
  const previousReference = referenceSelect.value;
  const references = charts;
  const mapped = mapReferences(references.filter((c) => c.source === "song"));
  referenceSelect.replaceChildren(
    el("option", { value: "", textContent: "No reference at this level" }),
    ...references.map((c) =>
      el("option", {
        value: c.key,
        textContent:
          c.key === TAPPED
            ? "Your recorded taps"
            : `${mapped.find((r) => r.chart.key === c.key)?.level ?? c.label} · source ${c.label} ${c.chart.meter}`,
      }),
    ),
  );
  referenceSelect.value = references.some((c) => c.key === previousReference)
    ? previousReference
    : ([...references.filter((c) => c.key !== TAPPED)]
        .sort((a, b) => {
          // Match the game library and benchmark: authored Edit follows Challenge.
          const order = [
            "beginner",
            "easy",
            "medium",
            "hard",
            "challenge",
            "edit",
          ];
          const rank = (chart: LabChart) => {
            const i = order.indexOf(chart.chart.difficulty.toLowerCase());
            return i < 0 ? order.length : i;
          };
          return rank(a) - rank(b) || a.chart.meter - b.chart.meter;
        })
        .at(-1)?.key ?? "");
  renderComparison();
  applyDifficultyPolicy();
  renderChips();
}

function rhythmComparison() {
  const reference = charts.find((c) => c.key === referenceSelect.value);
  if (!reference || !rhythm) return undefined;
  const { start, end } = rhythm.options;
  const score = scoreRhythm(
    reference.notes
      .filter((n) => n.kind !== "mine" && n.time >= start && n.time <= end)
      .map((n) => n.time),
    rhythm.events.map((e) => e.time),
    0.04,
  );
  return { chart: reference.label, ...score };
}

function renderComparison(): void {
  const comparison = rhythmComparison();
  referenceListen.disabled = !comparison?.reference || Boolean(rhythmRun);
  comparisonText.textContent = comparison
    ? comparison.reference === 0
      ? `No reference steps in this span. Record taps or choose a chart to compare ${comparison.detected} detected events.`
      : `${comparison.matched}/${comparison.reference} reference rows matched · ${comparison.reference - comparison.matched} missed · ${comparison.detected - comparison.matched} extra clicks (±40 ms). F1 ${comparison.f1.toFixed(2)}. This measures chart agreement.`
    : rhythm
      ? "Choose an authored chart or your recorded taps above to compare."
      : "Detect rhythm to compare it with a chart.";
}

function renderChips(): void {
  chips.replaceChildren(
    ...charts.map((chart) => {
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
      box.onchange = () => {
        if (box.checked) hidden.delete(chart.key);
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
      };
      chip.append(
        box,
        ` ${chart.label} `,
        el("small", {
          textContent: `${stats.perSecond.toFixed(1)}/s · ${sixteenths.toFixed(0)}% 16ths`,
        }),
      );
      return chip;
    }),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Spectrogram pictures

function rhythmBand() {
  switch (rhythmVoice.value) {
    case "lead":
      return { lowHz: 200, highHz: 3000 };
    case "bass":
      return { lowHz: 40, highHz: 250 };
    default:
      return selection?.lowHz !== undefined && selection.highHz !== undefined
        ? selection
        : band;
  }
}

/** Run only on request. A later selection does not silently replace the result being auditioned. */
async function runRhythm(): Promise<void> {
  if (!spectra || !sim) return;
  rhythmRun?.abort();
  rhythmRun = new AbortController();
  const { signal } = rhythmRun;
  policySelect.disabled = true;
  detectButton.disabled = true;
  listenButton.disabled = eventsButton.disabled = true;
  referenceListen.disabled = true;
  rhythmStatus.textContent = "Detecting rhythm…";
  const finish = () => {
    rhythmRun = undefined;
    policySelect.disabled = false;
    detectButton.disabled = !spectra;
    listenButton.disabled = !rhythm?.events.length;
    eventsButton.disabled = !rhythm;
    renderComparison();
  };
  let reply: Awaited<ReturnType<typeof analyseRhythm>>;
  try {
    const frequencies = rhythmBand();
    const options = {
      ...(rhythmVoice.value === "auto" ? { layer: "auto" as const } : {}),
      start: Math.max(0, selection?.start ?? 0),
      end: Math.min(duration, selection?.end ?? duration),
      lowHz: frequencies?.lowHz ?? 200,
      highHz: frequencies?.highHz ?? 3000,
      mode:
        rhythmMode.value === "attacks"
          ? ("attacks" as const)
          : ("melody" as const),
      sensitivity: Number(rhythmSensitivity.value),
      minGapBeats: Number(rhythmGap.value),
      timing: sim.timing,
    };
    reply = await analyseRhythm(spectra, options, signal);
    signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted) return;
    finish();
    rhythmStatus.textContent =
      error instanceof Error
        ? error.message
        : "Detection failed. Try another span.";
    return;
  }
  finish();
  if (reply.kind === "error") {
    rhythmStatus.textContent = reply.message;
    return;
  }
  const result = reply.result;
  cancelTicks();
  rawRhythm = result;
  rhythm = result;
  applyDifficultyPolicy();
  const count = rhythm.events.length;
  listenButton.disabled = !count;
  eventsButton.disabled = false;
  const option = tickSelect.querySelector<HTMLOptionElement>(
    `option[value="${DETECTED}"]`,
  );
  if (option) option.disabled = !count;
  const o = result.options;
  rhythmStatus.textContent = `${count} events · ${o.start.toFixed(2)}–${o.end.toFixed(2)} s · ${Math.round(o.lowHz)}–${Math.round(o.highHz)} Hz. ${count ? "Listen, or choose Detected in the tick menu." : "Try a wider band or higher sensitivity."}${muted ? " This ?mute preview is silent; remove ?mute to hear it." : ""}`;
  renderComparison();
  draw();
}

function clearRhythm(): void {
  policySelect.disabled = false;
  rawRhythm = undefined;
  rhythmRun?.abort();
  rhythmRun = undefined;
  detectButton.disabled = !spectra;
  cancelTicks();
  rhythm = undefined;
  listenButton.disabled = eventsButton.disabled = true;
  const option = tickSelect.querySelector<HTMLOptionElement>(
    `option[value="${DETECTED}"]`,
  );
  if (option) option.disabled = true;
  if (tickSelect.value === DETECTED) tickSelect.value = "";
  rhythmStatus.textContent = RHYTHM_READY;
  renderComparison();
  draw();
}

function listenToRhythm(): void {
  if (!rhythm?.events.length) return;
  audition(DETECTED, rhythm.options.start, rhythm.options.end);
}

function applyDifficultyPolicy(): void {
  const level = policySelect.value as Level;
  const policy = policiesForSong()?.ladder[level];
  const timing = charts[0]?.timing;
  for (const option of policySelect.options)
    option.disabled = Boolean(option.value) && !policiesForSong();
  if (!policy && level) policySelect.value = "";
  policyText.textContent = policyDescription(
    level,
    policy,
    Boolean(policiesForSong()),
  );
  if (!rawRhythm || !timing || rhythmRun) return;
  cancelTicks();
  const { start, end } = rawRhythm.options;
  rhythm = adjustedRhythm(rawRhythm, timing, level, policy);
  if (policy && referenceSelect.value !== TAPPED)
    referenceSelect.value =
      mapReferences(charts.filter((c) => c.source === "song")).find(
        (r) => r.level === level,
      )?.chart.key ?? "";
  listenButton.disabled = !rhythm.events.length;
  const detected = tickSelect.querySelector<HTMLOptionElement>(
    `option[value="${DETECTED}"]`,
  );
  if (detected) detected.disabled = !rhythm.events.length;
  rhythmStatus.textContent = `${rhythm.events.length} ${policy ? level + " policy" : "raw"} events · ${start.toFixed(2)}–${end.toFixed(2)} s.${muted ? " Muted preview." : ""}`;
  renderComparison();
  draw();
}

function policiesForSong() {
  return songPolicies(songId);
}

function audition(choice: string, start: number, end: number): void {
  stop();
  tickSelect.value = choice;
  playhead = Math.max(0, start - 0.1);
  auditionEnd = Math.min(duration, end + 0.1);
  auditionClicks = { start, end };
  play();
}

const isModel = () => viewSelect.value === "model";

function buildTiles(): void {
  if (spectra)
    tiles = spectrumTiles(spectra, isModel(), Number(floorInput.value));
}

function updateFlux(): void {
  if (selection?.lowHz !== undefined && selection.highHz !== undefined)
    rhythmVoice.value = "selected";
  rhythmMode.disabled = rhythmVoice.value === "auto";
  if (
    !spectra ||
    selection?.lowHz === undefined ||
    selection.highHz === undefined
  ) {
    flux = undefined;
    return;
  }
  flux = bandFlux(spectra, selection.lowHz, selection.highHz);
  fluxScale = Math.max(1e-6, quantile(flux, 0.995));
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

function xOfHz(hz: number): number {
  const { specX, specW } = layout;
  if (isModel()) return specX + ((melBandAt(hz) + 0.5) / MEL_BANDS) * specW;
  const bins = spectra?.detailBins ?? 1;
  return specX + ((detailBinAt(hz) + 0.5) / bins) * specW;
}
function hzOfX(x: number): number {
  const { specX, specW } = layout;
  const share = (x - specX) / specW;
  if (isModel()) return melBandHz(share * MEL_BANDS - 0.5);
  const bins = spectra?.detailBins ?? 1;
  return detailHz(share * bins - 0.5);
}

// ---------------------------------------------------------------------------------------------------------------------
// Drawing

function draw(): void {
  layout = computeLayout(canvas, charts, hidden);
  drawPlot({
    canvas,
    layout,
    overview,
    charts,
    timing: sim ? charts[0]?.timing : undefined,
    showGrid: gridInput.checked,
    model: isModel(),
    t0: timeOf(HEADER),
    t1: timeOf(layout.height),
    topTime,
    pxPerSec,
    duration,
    playhead,
    clickTrack: tickSelect.value,
    songId,
    rhythm,
    spectra,
    onsetScale,
    tiles,
    flux,
    fluxScale,
    notes: notes.notes,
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
  if (!audioContext) {
    audioContext = new AudioContext();
    const length = Math.round(audioContext.sampleRate * 0.03);
    tickBuffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
    const data = tickBuffer.getChannelData(0);
    for (let i = 0; i < length; i++)
      data[i] =
        Math.sin((2 * Math.PI * 2200 * i) / audioContext.sampleRate) *
        Math.exp(-i / (length / 5)) *
        0.6;
    // The song, as it is (dry) and split in three by 4th-order filters; `applyBand` sets the mix.
    const context = audioContext;
    audioOutput = context.createGain();
    audioOutput.gain.value = muted ? 0 : 1;
    audioOutput.connect(context.destination);
    mixIn = context.createGain();
    dryGain = context.createGain();
    belowGain = context.createGain();
    bandGain = context.createGain();
    aboveGain = context.createGain();
    // For these filter types Web Audio takes Q in decibels; two stages make a Butterworth response.
    const stages = (types: BiquadFilterType[]) =>
      types.map((type, index) => {
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.Q.value = 20 * Math.log10(index % 2 === 0 ? 0.541 : 1.307);
        return filter;
      });
    belowFilters = stages(["lowpass", "lowpass"]);
    bandFilters = stages(["highpass", "highpass", "lowpass", "lowpass"]);
    aboveFilters = stages(["highpass", "highpass"]);
    mixIn.connect(dryGain).connect(audioOutput);
    for (const [filters, gain] of [
      [belowFilters, belowGain],
      [bandFilters, bandGain],
      [aboveFilters, aboveGain],
    ] as const) {
      let node: AudioNode = mixIn;
      for (const filter of filters) node = node.connect(filter);
      node.connect(gain).connect(audioOutput);
    }
    applyBand();
  }
  return audioContext;
}

/** Points the filters at the band and sets the mix; a short ramp, so dragging the box does not click. */
function applyBand(): void {
  if (!audioContext || !dryGain || !belowGain || !bandGain || !aboveGain)
    return;
  const now = audioContext.currentTime;
  const mix = partsMix(Boolean(band), hear());
  dryGain.gain.setTargetAtTime(mix.dry, now, 0.015);
  belowGain.gain.setTargetAtTime(mix.below, now, 0.015);
  bandGain.gain.setTargetAtTime(mix.band, now, 0.015);
  aboveGain.gain.setTargetAtTime(mix.above, now, 0.015);
  if (!band) return;
  const top = audioContext.sampleRate * 0.45;
  const edge = (hz: number) => Math.max(10, Math.min(top, hz));
  const aim = (filter: BiquadFilterNode, hz: number) =>
    filter.frequency.setTargetAtTime(edge(hz), now, 0.015);
  for (const filter of belowFilters) aim(filter, band.lowHz);
  for (const [index, filter] of bandFilters.entries())
    aim(filter, index < 2 ? band.lowHz : band.highHz);
  for (const filter of aboveFilters) aim(filter, band.highHz);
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
function play(): void {
  if (!playBuffer || source) return;
  const context = ensureContext();
  void context.resume();
  rate = Number(speedSelect.value) || 1;
  source = context.createBufferSource();
  source.buffer = playBuffer;
  source.playbackRate.value = rate;
  source.connect(mixIn ?? context.destination);
  startSong = Math.max(0, Math.min(playhead, duration - 0.05));
  startCtx = context.currentTime + 0.05;
  scheduledUntil = startSong;
  if (auditionEnd !== undefined)
    source.start(startCtx, startSong, Math.max(0.01, auditionEnd - startSong));
  else source.start(startCtx, startSong);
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
    for (const event of rhythm?.events ?? [])
      if (event.time >= scheduledUntil && event.time < horizon)
        times.push(event.time);
  } else return chartClickTimes(choice, horizon);
  return times;
}

function scheduleTicks(): void {
  if (!audioContext || !source || !tickBuffer) return;
  const choice = tickSelect.value;
  // Look ahead on the audio clock, not the heard time: output latency must not eat the lookahead.
  const horizon = Math.min(
    auditionEnd ?? duration,
    startSong + (audioContext.currentTime + 0.3 - startCtx) * rate,
  );
  if (horizon <= scheduledUntil || !choice) {
    scheduledUntil = Math.max(scheduledUntil, horizon);
    return;
  }
  const times = clickTimes(choice, horizon);
  for (const time of times) {
    // Music has a short lead/tail; both click sources use exactly the scored phrase.
    if (
      auditionClicks &&
      (time < auditionClicks.start || time > auditionClicks.end)
    )
      continue;
    const when = startCtx + (time - startSong) / rate;
    if (when < audioContext.currentTime) continue;
    const tick = audioContext.createBufferSource();
    tick.buffer = tickBuffer;
    tick.connect(audioOutput ?? audioContext.destination);
    tick.onended = () => pendingTicks.delete(tick);
    pendingTicks.add(tick);
    tick.start(when);
    scheduledTickLog.push({ time, choice, when });
    if (scheduledTickLog.length > 128) scheduledTickLog.shift();
  }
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
  tapsTimer = setTimeout(() => void writeToDevServer(undefined, file), 600);
}

/** Takes back the tap pressed last (then the one before it, and so on). */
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
function deleteSelectedTaps(): boolean {
  if (pickedTap) {
    const tap = pickedTap;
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
  if (!selection || selection.chart !== "Custom") return false;
  const left = removeSpan(taps, selection.start, selection.end);
  const gone = taps.length - left.length;
  rememberTaps();
  taps = left;
  tapHistory = tapHistory.filter((tap) => left.includes(tap));
  selection = undefined;
  flux = undefined;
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
    editTap(column.chart, Math.floor((x - column.x) / LANE), timeOf(y));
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

function editTap(chart: LabChart, column: number, time: number): void {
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

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el("a", { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportSsc(): void {
  if (sim) download(`${songId}.ssc`, writeSsc(sim), "text/plain");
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

function inSpan(chart: LabChart, span: Selection): PlacedNote[] {
  return chart.notes.filter(
    (note) =>
      note.kind !== "mine" && note.time >= span.start && note.time <= span.end,
  );
}

function selectionStats(span: Selection) {
  return charts
    .filter((chart) => !hidden.has(chart.key))
    .map((chart) => {
      const list = inSpan(chart, span);
      const times = new Set(list.map((n) => n.beat));
      const stats = chartStats(list);
      const parts = Object.entries(stats.quants)
        .sort(
          (a, b) =>
            Number(a[0] === "0" ? 99 : a[0]) - Number(b[0] === "0" ? 99 : b[0]),
        )
        .map(
          ([q, share]) =>
            `${quantName(Number(q) as Quant)} ${Math.round(share * 100)}%`,
        )
        .join(", ");
      return el("li", {
        textContent: `${chart.label}: ${times.size} steps${parts ? ` (${parts})` : ""}`,
      });
    });
}

function selectionTags(picked: Set<NoteTag>) {
  return el(
    "div",
    { className: "lab-tags" },
    ...NOTE_TAGS.map((tag) => {
      const chip = button(tag, () => {
        if (picked.has(tag)) picked.delete(tag);
        else picked.add(tag);
        chip.classList.toggle("on", picked.has(tag));
      });
      return chip;
    }),
  );
}

function saveSelection(
  span: Selection,
  timing: LabChart["timing"] | undefined,
  picked: Set<NoteTag>,
  text: HTMLTextAreaElement,
) {
  const note: LabNote = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    created: new Date().toISOString(),
    song: songId,
    start: round(span.start, 3),
    end: round(span.end, 3),
    startBeat: round(timing?.beatAt(span.start) ?? 0, 3),
    endBeat: round(timing?.beatAt(span.end) ?? 0, 3),
    tags: [...picked],
    text: text.value.trim(),
  };
  if (span.lowHz !== undefined && span.highHz !== undefined) {
    note.lowHz = span.lowHz;
    note.highHz = span.highHz;
  }
  if (span.chart) note.chart = span.chart;
  // A picture of the lab as it is now, the selection still marked, to go with the note.
  let png: string | undefined;
  try {
    png = canvas.toDataURL("image/png");
  } catch {
    png = undefined;
  }
  setNotes(
    mergeNotes(notes, { version: 1, notes: [note] }),
    png ? { id: note.id, png } : undefined,
  );
  selection = undefined;
  flux = undefined;
  renderSelection();
  draw();
}

function bindNoteKeys(text: HTMLTextAreaElement, saveNote: () => void) {
  text.addEventListener("keydown", (event) => {
    // Enter saves; shift + enter is a new line.
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      saveNote();
    }
    // Escape leaves the text box (what was typed stays), so space and the arrows drive playback again.
    if (event.key === "Escape") text.blur();
    // With nothing typed, delete removes the Custom taps in the selection instead of editing text.
    if (
      (event.key === "Backspace" || event.key === "Delete") &&
      !text.value &&
      deleteSelectedTaps()
    )
      event.preventDefault();
    event.stopPropagation();
  });
}

function renderSelection(): void {
  if (!selection) {
    selectionBox.replaceChildren(
      el("h2", { textContent: "Selection" }),
      el("p", {
        className: "lab-dim",
        textContent: "Drag on the spectrogram or a chart to select.",
      }),
    );
    return;
  }
  const span = selection;
  const timing = charts[0]?.timing;
  const beats = timing
    ? `beats ${timing.beatAt(span.start).toFixed(2)}–${timing.beatAt(span.end).toFixed(2)}`
    : "";
  const rows = selectionStats(span);
  const text = el("textarea", {
    rows: 4,
    placeholder: "What do you hear? What should the chart do here?",
  });
  const picked = new Set<NoteTag>();
  const tags = selectionTags(picked);
  const saveNote = () => saveSelection(span, timing, picked, text);
  bindNoteKeys(text, saveNote);
  selectionBox.replaceChildren(
    el("h2", { textContent: "Selection" }),
    el(
      "p",
      {},
      `${span.start.toFixed(2)}–${span.end.toFixed(2)} s (${(span.end - span.start).toFixed(2)} s) ${beats}`,
      span.lowHz !== undefined ? el("br") : "",
      span.lowHz !== undefined
        ? `band ${span.lowHz}–${span.highHz} Hz (pink curve)`
        : "",
      span.chart ? el("br") : "",
      span.chart ? `chart ${span.chart}` : "",
    ),
    el("ul", { className: "lab-stats" }, ...rows),
    tags,
    text,
    el(
      "div",
      { className: "lab-row" },
      button("Save note", saveNote, "Enter (shift + Enter for a new line)"),
      button("Play span", () => {
        seek(span.start);
        if (!source) play();
      }),
      button("Clear", () => {
        selection = undefined;
        flux = undefined;
        renderSelection();
        draw();
      }),
    ),
  );
  text.focus();
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function setNotes(next: NotesFile, shot?: { id: string; png: string }): void {
  notes = next;
  save(NOTES_KEY, writeNotes(notes));
  void writeLinked();
  void writeToDevServer(shot);
  renderNotes();
}

/**
 * In local development the notes also go to the dev server, which writes them (and a new note's picture) to a
 * folder on this machine. The deployed page has no such server and skips this.
 */
async function writeToDevServer(
  shot?: { id: string; png: string },
  tapped?: TapsFile,
): Promise<void> {
  if (!import.meta.env.DEV) return;
  try {
    const response = await fetch(`${BASE}${NOTES_UPLOAD_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: writeNotesUpload({
        notes,
        ...(shot ? { shot } : {}),
        ...(tapped ? { taps: tapped } : {}),
      }),
    });
    const reply = (await response.json()) as { dir?: string; error?: string };
    diskState.textContent = response.ok
      ? `Also saved on this Mac: ${reply.dir ?? ""}`
      : `Could not save to this Mac: ${reply.error ?? response.status}`;
  } catch (error) {
    diskState.textContent = `Could not save to this Mac: ${error instanceof Error ? error.message : String(error)}`;
  }
}
const diskState = el("p", { className: "lab-dim" });

async function writeLinked(): Promise<void> {
  if (!linkedFile) return;
  try {
    const writable = await linkedFile.createWritable();
    await writable.write(writeNotes(notes));
    await writable.close();
    fileState.textContent = `saving to ${linkedFile.name}`;
  } catch (error) {
    fileState.textContent = `could not write ${linkedFile.name}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const fileState = el("p", {
  className: "lab-dim",
  textContent:
    "Notes are kept in this browser. Link a file to keep them on disk.",
});

interface FilePickers {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
}
const pickers = window as unknown as FilePickers;
const JSON_TYPES = [
  { description: "Chart lab notes", accept: { "application/json": [".json"] } },
];

async function linkNewFile(): Promise<void> {
  if (!pickers.showSaveFilePicker) return;
  try {
    linkedFile = await pickers.showSaveFilePicker({
      suggestedName: "chart-lab-notes.json",
      types: JSON_TYPES,
    });
    await writeLinked();
  } catch {
    /* cancelled */
  }
}

async function openLinkedFile(): Promise<void> {
  if (!pickers.showOpenFilePicker) return;
  try {
    const [handle] = await pickers.showOpenFilePicker({ types: JSON_TYPES });
    if (!handle) return;
    const text = await (await handle.getFile()).text();
    const incoming = text.trim()
      ? parseNotes(text)
      : { version: 1 as const, notes: [] };
    linkedFile = handle;
    setNotes(mergeNotes(notes, incoming));
  } catch (error) {
    if (error instanceof Error && error.name !== "AbortError")
      fileState.textContent = error.message;
  }
}

notesInput.addEventListener("change", () => void importNotes());
async function importNotes(): Promise<void> {
  const file = notesInput.files?.[0];
  notesInput.value = "";
  if (!file) return;
  try {
    setNotes(mergeNotes(notes, parseNotes(await file.text())));
  } catch (error) {
    fileState.textContent = `${file.name}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function renderNotes(): void {
  const mine = notes.notes.filter((note) => note.song === songId);
  const list = el(
    "ol",
    { className: "lab-notes" },
    ...mine.map((note) => {
      const item = el(
        "li",
        {},
        el("span", {
          textContent: describeNote(note).replace(`${songId} `, ""),
        }),
      );
      item.title = "Click to jump there";
      item.onclick = () => {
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
      };
      const remove = button(
        "✕",
        () =>
          setNotes({
            version: 1,
            notes: notes.notes.filter((n) => n.id !== note.id),
          }),
        "Delete this note",
      );
      remove.onclick = (event) => {
        event.stopPropagation();
        setNotes({
          version: 1,
          notes: notes.notes.filter((n) => n.id !== note.id),
        });
      };
      item.append(remove);
      return item;
    }),
  );
  const copy = button(
    "Copy as text",
    () => {
      const text = mine.map(describeNote).join("\n");
      void navigator.clipboard.writeText(text).then(
        () => (fileState.textContent = `copied ${mine.length} notes`),
        () => download(`${songId}-notes.txt`, text, "text/plain"),
      );
    },
    "Copy this song's notes to paste into a chat",
  );
  const tools = el(
    "div",
    { className: "lab-row" },
    copy,
    button(
      "Download",
      () =>
        download("chart-lab-notes.json", writeNotes(notes), "application/json"),
      "All songs' notes as JSON",
    ),
    button("Import…", () => notesInput.click(), "Merge notes from a JSON file"),
  );
  const linking = el("div", { className: "lab-row" });
  if (pickers.showSaveFilePicker && pickers.showOpenFilePicker)
    linking.append(
      button(
        "Save to new file…",
        () => void linkNewFile(),
        "Keep the notes in a file that updates on every change",
      ),
      button(
        "Open notes file…",
        () => void openLinkedFile(),
        "Merge and keep saving to an existing notes file",
      ),
    );
  notesBox.replaceChildren(
    el("h2", {
      textContent: `Notes (${mine.length} on this song, ${notes.notes.length} in all)`,
    }),
    list,
    tools,
    linking,
    fileState,
    diskState,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Controls

songSelect.onchange = () => void loadSong(songSelect.value);
viewSelect.onchange = () => {
  buildTiles();
  draw();
};
floorInput.oninput = () => {
  buildTiles();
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
referenceSelect.onchange = () => renderComparison();
policySelect.onchange = () => applyDifficultyPolicy();
rhythmSensitivity.oninput = () => {
  sensitivityValue.textContent = `${Math.round(Number(rhythmSensitivity.value) * 100)}%`;
};
for (const control of [rhythmMode, rhythmVoice, rhythmSensitivity, rhythmGap])
  control.onchange = () => {
    rhythmMode.disabled = rhythmVoice.value === "auto";
    if (rhythmMode.disabled) rhythmMode.value = "melody";
    clearRhythm();
    rhythmStatus.textContent =
      "Settings changed. Press Detect rhythm to analyse again.";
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
      flux = undefined;
      renderSelection();
      draw();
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
      // Playback takes precedence over the focused button, menu, or slider.
      if (target !== document.body) target?.blur();
      event.preventDefault();
      if (shortcut.type === "seek") seekBy(shortcut.seconds);
      else if (!event.repeat) togglePlay();
      return;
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
window.addEventListener("keydown", handleShortcut);

new ResizeObserver(() => draw()).observe(stage);

/** For the console and automated checks. */
(window as unknown as { chartLab: unknown }).chartLab = {
  state: () => ({
    song: songId,
    duration,
    frames: spectra?.frames ?? 0,
    charts: charts.map((c) => ({
      key: c.key,
      label: c.label,
      notes: c.notes.length,
    })),
    notes: notes.notes.length,
    playhead,
    topTime,
    pxPerSec,
    selection,
    playing: Boolean(source),
    auditionEnd,
    tick: tickSelect.value,
    muted,
    outputGain: audioOutput?.gain.value,
    pendingTicks: pendingTicks.size,
    scheduledTicks: [...scheduledTickLog],
    rhythm: rhythm
      ? { options: rhythm.options, events: rhythm.events }
      : undefined,
    comparison: rhythmComparison(),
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

// In local development the folder on this machine and this browser share their notes: whatever was written before,
// in any browser, shows up here, and notes only this browser has reach the folder.
void (async () => {
  if (!import.meta.env.DEV) return;
  try {
    const response = await fetch(`${BASE}${NOTES_UPLOAD_PATH}`);
    if (response.ok) {
      const merged = mergeNotes(parseNotes(await response.text()), notes);
      if (merged.notes.length !== notes.notes.length) {
        setNotes(merged);
        draw();
        return;
      }
    }
  } catch {
    /* no folder yet, or an unreadable file: this browser's notes stand */
  }
  if (notes.notes.length) void writeToDevServer();
})();

void loadSong(
  new URLSearchParams(location.search).get("song") ?? "final-chase",
);
