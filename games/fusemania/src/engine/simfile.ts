/**
 * StepMania simfiles: `.sm`, `.ssc` and four-panel `.dwi`, read into plain data and written back as `.ssc`.
 *
 * SM and SSC are lists of `#TAG:value;` messages. In `.sm` every chart is one `#NOTES` message with six fields; in `.ssc`
 * a chart starts at `#NOTEDATA:;` and its tags follow, ending with `#NOTES`. A chart's note data is measures
 * separated by commas, each a list of rows, one character per column: `0` empty, `1` tap, `2` hold head, `3` hold or
 * roll tail, `4` roll head, `M` mine, `L` lift (read as a tap), `F` fake and `K` keysound (dropped).
 *
 * The parser is tolerant of what real packs contain (comments, stray whitespace, missing semicolons before a new
 * tag, attack and keysound annotations) and strict about what the game needs: a chart with no playable note is
 * dropped, and a file with no usable timing or chart is refused.
 */
import {
  type ChartNote,
  type SimChart,
  type Simfile,
  type NoteKind,
  type TimingData,
  type Message,
  SimfileError,
  MAX_NOTES,
  MAX_BEAT,
  MAX_FILE_CHARTS,
  MAX_SIMFILE_BYTES,
  messages,
  pairs,
  number,
  chartMeter,
} from "./simfile-fields.js";
import { dwiFile } from "./simfile-dwi.js";

export {
  type ChartNote,
  type SimChart,
  type Simfile,
  type NoteKind,
  type TimingData,
  SimfileError,
  MAX_NOTES,
  MAX_SIMFILE_BYTES,
} from "./simfile-fields.js";

/** Columns per steps type; a type missing here is read with as many columns as its first row has. */
const COLUMNS: Record<string, number> = {
  "dance-single": 4,
  "dance-double": 8,
  "dance-couple": 8,
  "dance-solo": 6,
  "dance-threepanel": 3,
  "pump-single": 5,
  "pump-double": 10,
  "pump-halfdouble": 6,
};

function timingOf(
  tags: ReadonlyMap<string, string>,
  fallback?: TimingData,
): TimingData | undefined {
  // A tempo of zero or less is a warp trick this game does not play: it is read as the tempo's size, or dropped.
  const bpms = pairs(tags.get("BPMS"))
    .map(([beat, bpm]) => [beat, Math.abs(bpm)] as [number, number])
    .filter(([, bpm]) => bpm > 0 && bpm < 100_000);
  if (bpms.length === 0) return fallback;
  if (bpms[0]![0] !== 0) bpms.unshift([0, bpms[0]![1]]);
  const stops = [...pairs(tags.get("STOPS")), ...pairs(tags.get("DELAYS"))]
    .filter(([, seconds]) => seconds > 0 && seconds < 600)
    .sort((a, b) => a[0] - b[0]);
  return {
    offset: number(tags.get("OFFSET"), fallback?.offset ?? 0),
    bpms,
    stops,
  };
}

const SM_NOTES: Readonly<Record<string, NoteKind>> = {
  "1": "tap",
  L: "tap",
  "2": "hold",
  "4": "roll",
  M: "mine",
};

interface NoteStream {
  notes: ChartNote[];
  open: Map<number, ChartNote>;
  columns: number;
}

function appendCell(
  stream: NoteStream,
  beat: number,
  char: string,
  column: number,
): boolean {
  const head = stream.open.get(column);
  if (head) {
    // A new note in a column whose hold never got its tail: the hold was a tap after all.
    if (char !== "3") head.kind = "tap";
    else if (beat > head.beat) head.endBeat = beat;
    stream.open.delete(column);
  }
  const kind = SM_NOTES[char];
  if (!kind) return true;
  if (stream.notes.length >= MAX_NOTES) return false;
  const note: ChartNote = { beat, column, kind };
  stream.notes.push(note);
  if (kind === "hold" || kind === "roll") stream.open.set(column, note);
  return true;
}

function appendRow(stream: NoteStream, row: string, beat: number): boolean {
  if (beat > MAX_BEAT) return false;
  if (!stream.columns) stream.columns = row.length;
  for (
    let column = 0;
    column < Math.min(stream.columns, row.length);
    column++
  ) {
    const char = row[column]!;
    if (char !== "0" && !appendCell(stream, beat, char, column)) return false;
  }
  return true;
}

/** A chart's note data as notes in time order. */
function notesOf({
  data,
  stepsType,
}: {
  data: string;
  stepsType: string;
}): ChartNote[] {
  // Attack `{…}` and keysound `[…]` annotations sit inside rows in some files. They are short and on one line; the
  // bounds keep a file of unclosed brackets from costing its length squared.
  const measures = data
    .replace(/\{[^}\n]{0,256}\}|\[[^\]\n]{0,256}\]/g, "")
    .split(",");
  const stream: NoteStream = {
    notes: [],
    columns: COLUMNS[stepsType] ?? 0,
    open: new Map(),
  };
  for (const [measure, text] of measures.entries()) {
    const rows = text
      .split("\n")
      .map((row) => row.trim())
      .filter((row) => row.length > 0);
    for (const [index, row] of rows.entries()) {
      const beat = measure * 4 + (index * 4) / rows.length;
      if (!appendRow(stream, row, beat)) return stream.notes;
    }
  }
  for (const head of stream.open.values()) head.kind = "tap";
  return stream.notes;
}

function smChart(value: string) {
  // `.sm`: steps type, description, difficulty, meter, radar values, note data.
  const fields = value.split(":");
  if (fields.length < 6) return;
  return {
    tags: new Map([
      ["STEPSTYPE", fields[0]!],
      ["DESCRIPTION", fields[1]!],
      ["DIFFICULTY", fields[2]!],
      ["METER", fields[3]!],
    ]),
    notes: fields.slice(5).join(":"),
  };
}

function readChart(
  tags: ReadonlyMap<string, string>,
  notes: string,
): SimChart | undefined {
  const stepsType = (tags.get("STEPSTYPE") ?? "").trim().toLowerCase();
  const parsed = notesOf({ data: notes, stepsType });
  if (!parsed.some((note) => note.kind !== "mine")) return;
  return {
    stepsType,
    difficulty: (tags.get("DIFFICULTY") ?? "").trim() || "Edit",
    meter: chartMeter(tags.get("METER")),
    description: (tags.get("DESCRIPTION") ?? "").trim(),
    credit: (tags.get("CREDIT") ?? "").trim(),
    notes: parsed,
  };
}

function stepManiaCharts(all: readonly Message[]) {
  const header = new Map<string, string>();
  const charts: SimChart[] = [];
  /** Each chart's own tags, for the tempo it may carry: read once the header's is known. */
  const chartTags: ReadonlyMap<string, string>[] = [];
  let chart: Map<string, string> | undefined;
  for (const { tag, value } of all) {
    if (tag === "NOTEDATA") {
      chart = new Map();
    } else if (tag === "NOTES" || tag === "NOTES2") {
      const entry = chart ? { tags: chart, notes: value } : smChart(value);
      chart = undefined;
      if (!entry || charts.length >= MAX_FILE_CHARTS) continue;
      const parsed = readChart(entry.tags, entry.notes);
      if (!parsed) continue;
      chartTags.push(entry.tags);
      charts.push(parsed);
    } else (chart ?? header).set(tag, value);
  }
  return { header, charts, chartTags };
}

/** Reads `.sm`, `.ssc` or four-panel `.dwi`. Throws `SimfileError` for unusable timing or steps. */
export function parseSimfile(text: string): Simfile {
  if (text.length > MAX_SIMFILE_BYTES)
    throw new SimfileError("That simfile is too large.");
  const all = messages(text);
  if (
    all.some(({ tag }) => tag === "SINGLE") &&
    !all.some(({ tag }) => tag === "NOTES" || tag === "NOTEDATA")
  )
    return dwiFile(all);
  const { header, charts, chartTags } = stepManiaCharts(all);
  const timing = timingOf(header);
  if (!timing) throw new SimfileError("That simfile has no tempo (#BPMS).");
  if (charts.length === 0) throw new SimfileError("That simfile has no steps.");
  // A chart with its own tempo keeps the song's offset unless it names one.
  for (const [index, tags] of chartTags.entries())
    if (tags.has("BPMS")) {
      const own = timingOf(tags, timing);
      if (own) charts[index]!.timing = own;
    }
  return {
    title: (header.get("TITLE") ?? "").trim() || "Untitled",
    subtitle: (header.get("SUBTITLE") ?? "").trim(),
    artist: (header.get("ARTIST") ?? "").trim(),
    credit: (header.get("CREDIT") ?? "").trim(),
    music: (header.get("MUSIC") ?? "").trim(),
    timing,
    sampleStart: Math.max(0, number(header.get("SAMPLESTART"))),
    sampleLength: Math.max(0, number(header.get("SAMPLELENGTH"), 12)),
    charts,
  };
}

/** Rows a measure may be written with, smallest first. */
const ROWS = [4, 8, 12, 16, 24, 32, 48, 64, 96, 192];
const text = (value: string) => value.replace(/[\\#:;]/g, "\\$&");
const trim = (value: number) => String(Number(value.toFixed(6)));
const pairText = (list: readonly (readonly [number, number])[]) =>
  list.map(([beat, value]) => `${trim(beat)}=${trim(value)}`).join(",");

/** A chart's notes as `.ssc` note data: each measure with the fewest rows that hold its notes. */
function noteData(chart: SimChart, columns: number): string {
  const marks = new Map<number, Map<number, string>>();
  const put = (beat: number, column: number, char: string) => {
    const row = Math.round(beat * 48);
    let cells = marks.get(row);
    if (!cells) marks.set(row, (cells = new Map()));
    cells.set(column, char);
  };
  let last = 0;
  for (const note of chart.notes) {
    put(
      note.beat,
      note.column,
      note.kind === "tap"
        ? "1"
        : note.kind === "hold"
          ? "2"
          : note.kind === "roll"
            ? "4"
            : "M",
    );
    last = Math.max(last, note.endBeat ?? note.beat);
    if (note.endBeat !== undefined) put(note.endBeat, note.column, "3");
  }
  const measures: string[] = [];
  for (let measure = 0; measure <= Math.floor(last / 4); measure++) {
    const rows = [...marks.keys()].filter(
      (row) => row >= measure * 192 && row < (measure + 1) * 192,
    );
    const count =
      ROWS.find((size) =>
        rows.every((row) => (row % 192) % (192 / size) === 0),
      ) ?? 192;
    const lines: string[] = [];
    for (let index = 0; index < count; index++) {
      const cells = marks.get(measure * 192 + (index * 192) / count);
      let line = "";
      for (let column = 0; column < columns; column++)
        line += cells?.get(column) ?? "0";
      lines.push(line);
    }
    measures.push(lines.join("\n"));
  }
  return measures.join("\n,\n");
}

/** The simfile as `.ssc` text, readable by StepMania 5 and by `parseSimfile`. */
export function writeSsc(sim: Simfile): string {
  const lines = [
    "#VERSION:0.83;",
    `#TITLE:${text(sim.title)};`,
    `#SUBTITLE:${text(sim.subtitle)};`,
    `#ARTIST:${text(sim.artist)};`,
    `#CREDIT:${text(sim.credit)};`,
    `#MUSIC:${text(sim.music)};`,
    `#OFFSET:${trim(sim.timing.offset)};`,
    `#SAMPLESTART:${trim(sim.sampleStart)};`,
    `#SAMPLELENGTH:${trim(sim.sampleLength)};`,
    `#BPMS:${pairText(sim.timing.bpms)};`,
    `#STOPS:${pairText(sim.timing.stops)};`,
  ];
  for (const chart of sim.charts) {
    lines.push(
      "",
      "#NOTEDATA:;",
      `#STEPSTYPE:${text(chart.stepsType)};`,
      `#DESCRIPTION:${text(chart.description)};`,
      `#DIFFICULTY:${text(chart.difficulty)};`,
      `#METER:${chart.meter};`,
      `#CREDIT:${text(chart.credit)};`,
    );
    if (chart.timing)
      lines.push(
        `#OFFSET:${trim(chart.timing.offset)};`,
        `#BPMS:${pairText(chart.timing.bpms)};`,
        `#STOPS:${pairText(chart.timing.stops)};`,
      );
    lines.push(`#NOTES:\n${noteData(chart, COLUMNS[chart.stepsType] ?? 4)}\n;`);
  }
  return `${lines.join("\n")}\n`;
}
