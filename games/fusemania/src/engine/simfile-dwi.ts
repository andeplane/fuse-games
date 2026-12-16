import {
  type ChartNote,
  type SimChart,
  type Simfile,
  type TimingData,
  type Message,
  SimfileError,
  MAX_NOTES,
  MAX_BEAT,
  MAX_FILE_CHARTS,
  MAX_MARKS,
  pairs,
  number,
  chartMeter,
} from "./simfile-fields.js";

const DWI_ARROWS: Readonly<Record<string, readonly number[]>> = {
  "0": [],
  "5": [],
  "1": [0, 1],
  "2": [1],
  "3": [1, 3],
  "4": [0],
  "6": [3],
  "7": [0, 2],
  "8": [2],
  "9": [2, 3],
  A: [1, 2],
  B: [0, 3],
};

const DWI_ROWS_PER_BEAT = 48;
const DWI_EIGHTH_NOTE = DWI_ROWS_PER_BEAT / 2;

const DWI_SUBDIVISIONS: Readonly<Record<string, number>> = {
  "(": 12,
  "[": 8,
  "{": 3,
  "`": 1,
  ")": DWI_EIGHTH_NOTE,
  "]": DWI_EIGHTH_NOTE,
  "}": DWI_EIGHTH_NOTE,
  "'": DWI_EIGHTH_NOTE,
  ">": DWI_EIGHTH_NOTE,
};

interface DwiGrid {
  cells: Map<number, Map<number, boolean>>;
  row: number;
  increment: number;
  count: number;
}

function addArrow(grid: DwiGrid, char: string, kind: "tap" | "hold"): boolean {
  const columns = DWI_ARROWS[char];
  if (!columns) return false;
  for (const column of columns) {
    let at = grid.cells.get(grid.row);
    if (!at) grid.cells.set(grid.row, (at = new Map()));
    if (!at.has(column) && ++grid.count > MAX_NOTES) return false;
    at.set(column, kind === "hold" || at.get(column) === true);
  }
  return true;
}

function readArrow(grid: DwiGrid, data: string, at: number): number {
  if (!addArrow(grid, data[at++]!, "tap")) return -1;
  if (data[at] !== "!") return at;
  return addArrow(grid, data[at + 1] ?? "", "hold") ? at + 2 : -1;
}

function readDwiGroup(grid: DwiGrid, data: string, at: number) {
  // Older files use <...0...> for 192nds; newer files use <...> for simultaneous arrows.
  const end = data.indexOf(">", ++at);
  if (end < 0) return;
  const group = data.slice(at, end);
  // Reject nesting before rescanning a shared suffix for every malformed opener.
  if (group.includes("<")) return;
  if (group.includes("0")) {
    grid.increment = 1;
    return { next: at, advance: false };
  }
  do {
    at = readArrow(grid, data, at);
    if (at < 0) return;
  } while (at < end);
  if (at === end) return { next: end + 1, advance: true };
}

function readDwiSlot(grid: DwiGrid, data: string, at: number): number {
  const char = data[at]!;
  const subdivision = DWI_SUBDIVISIONS[char];
  if (subdivision !== undefined) {
    grid.increment = subdivision;
    return at + 1;
  }
  if (char === "<") {
    const group = readDwiGroup(grid, data, at);
    if (!group) return -1;
    if (!group.advance) return group.next;
    at = group.next;
  } else {
    at = readArrow(grid, data, at);
    if (at < 0) return -1;
  }
  grid.row += grid.increment;
  return grid.row > MAX_BEAT * DWI_ROWS_PER_BEAT ? -1 : at;
}

function resolveDwiHolds(cells: DwiGrid["cells"]): ChartNote[] {
  const notes: ChartNote[] = [];
  const open = new Map<number, ChartNote>();
  for (const [at, columns] of cells)
    for (const [column, hold] of columns) {
      const head = open.get(column);
      if (head) {
        head.endBeat = at / DWI_ROWS_PER_BEAT;
        notes.push(head);
        open.delete(column);
      } else if (hold) {
        open.set(column, {
          beat: at / DWI_ROWS_PER_BEAT,
          column,
          kind: "hold",
        });
      } else notes.push({ beat: at / DWI_ROWS_PER_BEAT, column, kind: "tap" });
    }
  return notes.sort((a, b) => a.beat - b.beat || a.column - b.column);
}

/**
 * DWI uses keypad arrows, eighth-note slots and optional finer subdivisions. A hold marker (`!`) changes
 * the following arrows to heads; their next occurrence closes them and is consumed as the tail.
 * Timing follows StepMania's NotesLoaderDWI: GAP/FREEZE are milliseconds, change positions are quarter-beats.
 */
function dwiNotes(raw: string): ChartNote[] {
  const data = raw.replace(/\s/g, "").toUpperCase();
  const grid: DwiGrid = {
    cells: new Map(),
    row: 0,
    increment: DWI_EIGHTH_NOTE,
    count: 0,
  };
  for (let at = 0; at < data.length;) {
    at = readDwiSlot(grid, data, at);
    if (at < 0) return [];
  }
  return resolveDwiHolds(grid.cells);
}

function dwiTiming(
  all: readonly Message[],
  tags: ReadonlyMap<string, string>,
): TimingData {
  const bpm = number(tags.get("BPM"));
  if (!(bpm > 0 && bpm < 100_000))
    throw new SimfileError("That DWI file has no valid tempo (#BPM).");
  const marks = (names: readonly string[]) =>
    all
      .filter(({ tag }) => names.includes(tag))
      .flatMap(({ value }) => pairs(value))
      .slice(0, MAX_MARKS);
  const changes = marks(["CHANGEBPM", "BPMCHANGE"])
    .map(([beat, value]) => [beat / 4, value] as const)
    .filter(([, value]) => value > 0 && value < 100_000);
  const timing: TimingData = {
    offset: -number(tags.get("GAP")) / 1000,
    bpms: [[0, bpm] as const, ...changes].sort((a, b) => a[0] - b[0]),
    stops: marks(["FREEZE"])
      .map(([beat, ms]) => [beat / 4, ms / 1000] as const)
      .filter(([, seconds]) => seconds > 0 && seconds < 600)
      .sort((a, b) => a[0] - b[0]),
  };
  return timing;
}

function dwiDifficulty(raw: string): string {
  const name = raw.trim().toLowerCase();
  if (["basic", "easy", "light"].includes(name)) return "Easy";
  if (["another", "medium", "trick", "standard", "difficult"].includes(name))
    return "Medium";
  if (["maniac", "hard", "ssr", "heavy"].includes(name)) return "Hard";
  if (["smaniac", "challenge", "expert", "oni"].includes(name))
    return "Challenge";
  return name === "beginner" ? "Beginner" : "Edit";
}

function dwiCharts(all: readonly Message[], credit: string): SimChart[] {
  const charts: SimChart[] = [];
  for (const { tag, value } of all) {
    // Fusemania plays four panels. Refuse six- and eight-panel modes rather than misreading their arrows.
    if (tag !== "SINGLE" || charts.length >= MAX_FILE_CHARTS) continue;
    const [description = "", meter, data] = value.split(":");
    if (data === undefined) continue;
    const notes = dwiNotes(data);
    if (!notes.length) continue;
    charts.push({
      stepsType: "dance-single",
      description: description.trim(),
      difficulty: dwiDifficulty(description),
      meter: chartMeter(meter),
      credit: credit,
      notes,
    });
  }
  if (!charts.length)
    throw new SimfileError("That DWI file has no readable 4-panel steps.");
  return charts;
}

function timestamp(raw: string | undefined, fallback: number): number {
  if (!raw?.trim()) return fallback;
  const parts = raw.split(":");
  const value =
    parts.length > 1
      ? parts.reduce((sum, part) => sum * 60 + number(part), 0)
      : number(raw) / (raw.includes(".") ? 1 : 1000);
  return Number.isFinite(value) ? Math.max(0, value) : fallback;
}

export function dwiFile(all: readonly Message[]): Simfile {
  const tags = new Map(all.map(({ tag, value }) => [tag, value]));
  const timing = dwiTiming(all, tags);
  const charts = dwiCharts(all, (tags.get("CREDIT") ?? "").trim());
  const sampleLength = timestamp(tags.get("SAMPLELENGTH"), 12);
  return {
    title: (tags.get("TITLE") ?? "").trim() || "Untitled",
    subtitle: "",
    artist: (tags.get("ARTIST") ?? "").trim(),
    credit: (tags.get("CREDIT") ?? "").trim(),
    music: (tags.get("FILE") ?? "").trim(),
    timing,
    charts,
    sampleStart: timestamp(tags.get("SAMPLESTART"), 0),
    sampleLength:
      sampleLength > 0 && sampleLength < 1 ? sampleLength * 1000 : sampleLength,
  };
}
