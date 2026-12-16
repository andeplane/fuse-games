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
import { NOTES_UPLOAD_PATH, writeNotesUpload } from "./notes-upload.js";

import { el, button, download } from "./lab-dom.js";
import {
  chartStats,
  quantName,
  type Quant,
  type LabChart,
  type PlacedNote,
} from "./charts.js";
import type { Selection } from "./plot-layout.js";
import type { TapsFile } from "./taps.js";
const BASE = import.meta.env.BASE_URL;
const NOTES_KEY = "fusemania-lab:notes";
interface FilePickers {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
}
const pickers = window as unknown as FilePickers;
const JSON_TYPES = [
  { description: "Chart lab notes", accept: { "application/json": [".json"] } },
];

interface Editor {
  readonly songId: string;
  notesInput: HTMLInputElement;
  notesBox: HTMLElement;
  selectionBox: HTMLElement;
  canvas: HTMLCanvasElement;
  load(key: string): string | null;
  save(key: string, value: string | null): void;
  draw(): void;
  deleteSelectedTaps(): boolean;
  playFrom(time: number): void;
  clearSelection(): void;
  jump(note: LabNote): void;
}
function readStoredNotes({ load }: Editor): NotesFile {
  const text = load(NOTES_KEY);
  if (!text) return { version: 1, notes: [] };
  try {
    return parseNotes(text);
  } catch {
    return { version: 1, notes: [] };
  }
}
function inSpan(chart: LabChart, span: Selection): PlacedNote[] {
  return chart.notes.filter(
    (note) =>
      note.kind !== "mine" && note.time >= span.start && note.time <= span.end,
  );
}

function selectionStats(
  span: Selection,
  charts: readonly LabChart[],
  hidden: ReadonlySet<string>,
) {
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
  editor: Editor,
  add: (note: LabNote, png: string | undefined) => void,
  span: Selection,
  timing: LabChart["timing"] | undefined,
  { picked, text }: { picked: Set<NoteTag>; text: HTMLTextAreaElement },
) {
  const note: LabNote = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    created: new Date().toISOString(),
    song: editor.songId,
    start: roundToThousandth(span.start),
    end: roundToThousandth(span.end),
    startBeat: roundToThousandth(timing?.beatAt(span.start) ?? 0),
    endBeat: roundToThousandth(timing?.beatAt(span.end) ?? 0),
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
    png = editor.canvas.toDataURL("image/png");
  } catch {
    png = undefined;
  }
  add(note, png);
  editor.clearSelection();
}

function bindNoteKeys(
  deleteSelectedTaps: () => boolean,
  text: HTMLTextAreaElement,
  saveNote: () => void,
) {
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

function selectionCard(
  editor: Editor,
  add: (note: LabNote, png: string | undefined) => void,
  selection: Selection | undefined,
  charts: readonly LabChart[],
  hidden: ReadonlySet<string>,
) {
  const { selectionBox } = editor;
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
  const rows = selectionStats(span, charts, hidden);
  const text = el("textarea", {
    rows: 4,
    placeholder: "What do you hear? What should the chart do here?",
  });
  const picked = new Set<NoteTag>();
  const tags = selectionTags(picked);
  const saveNote = () =>
    saveSelection(editor, add, span, timing, { picked, text });
  bindNoteKeys(editor.deleteSelectedTaps, text, saveNote);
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
        editor.playFrom(span.start);
      }),
      button("Clear", () => {
        editor.clearSelection();
      }),
    ),
  );
  text.focus();
}

const roundToThousandth = (value: number) => Number(value.toFixed(3));

export class Notebook {
  private notes: NotesFile;
  private linkedFile: FileSystemFileHandle | undefined;
  private readonly editor: Editor;
  private readonly diskState = el("p", { className: "lab-dim" });
  private readonly fileState = el("p", {
    className: "lab-dim",
    textContent:
      "Notes are kept in this browser. Link a file to keep them on disk.",
  });

  constructor(editor: Editor) {
    this.editor = editor;
    this.notes = readStoredNotes(editor);
    editor.notesInput.addEventListener("change", () => void this.importNotes());
  }
  get list() {
    return this.notes.notes;
  }
  showSelection(
    selection: Selection | undefined,
    charts: readonly LabChart[],
    hidden: ReadonlySet<string>,
  ) {
    selectionCard(
      this.editor,
      (note, png) => {
        this.setNotes(
          mergeNotes(this.notes, { version: 1, notes: [note] }),
          png ? { id: note.id, png } : undefined,
        );
      },
      selection,
      charts,
      hidden,
    );
  }
  private setNotes(next: NotesFile, shot?: { id: string; png: string }): void {
    this.notes = next;
    this.editor.save(NOTES_KEY, writeNotes(this.notes));
    void this.writeLinked();
    void this.writeToDevServer(shot);
    this.render();
  }

  /**
   * In local development the notes also go to the dev server, which writes them (and a new note's picture) to a
   * folder on this machine. The deployed page has no such server and skips this.
   */
  async writeToDevServer(
    shot?: { id: string; png: string },
    tapped?: TapsFile,
  ): Promise<void> {
    if (!import.meta.env.DEV) return;
    try {
      const response = await fetch(`${BASE}${NOTES_UPLOAD_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: writeNotesUpload({
          notes: this.notes,
          ...(shot ? { shot } : {}),
          ...(tapped ? { taps: tapped } : {}),
        }),
      });
      const reply = (await response.json()) as { dir?: string; error?: string };
      this.diskState.textContent = response.ok
        ? `Also saved on this Mac: ${reply.dir ?? ""}`
        : `Could not save to this Mac: ${reply.error ?? response.status}`;
    } catch (error) {
      this.diskState.textContent = `Could not save to this Mac: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private async writeLinked(): Promise<void> {
    if (!this.linkedFile) return;
    try {
      const writable = await this.linkedFile.createWritable();
      await writable.write(writeNotes(this.notes));
      await writable.close();
      this.fileState.textContent = `saving to ${this.linkedFile.name}`;
    } catch (error) {
      this.fileState.textContent = `could not write ${this.linkedFile.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private async linkNewFile(): Promise<void> {
    if (!pickers.showSaveFilePicker) return;
    try {
      this.linkedFile = await pickers.showSaveFilePicker({
        suggestedName: "chart-lab-notes.json",
        types: JSON_TYPES,
      });
      await this.writeLinked();
    } catch {
      /* cancelled */
    }
  }

  private async openLinkedFile(): Promise<void> {
    if (!pickers.showOpenFilePicker) return;
    try {
      const [handle] = await pickers.showOpenFilePicker({ types: JSON_TYPES });
      if (!handle) return;
      const text = await (await handle.getFile()).text();
      const incoming = text.trim()
        ? parseNotes(text)
        : { version: 1 as const, notes: [] };
      this.linkedFile = handle;
      this.setNotes(mergeNotes(this.notes, incoming));
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError")
        this.fileState.textContent = error.message;
    }
  }

  private async importNotes(): Promise<void> {
    const file = this.editor.notesInput.files?.[0];
    this.editor.notesInput.value = "";
    if (!file) return;
    try {
      this.setNotes(mergeNotes(this.notes, parseNotes(await file.text())));
    } catch (error) {
      this.fileState.textContent = `${file.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private item(note: LabNote) {
    const { songId } = this.editor;
    const item = el(
      "li",
      {},
      el("span", {
        textContent: describeNote(note).replace(`${songId} `, ""),
      }),
    );
    item.title = "Click to jump there";

    item.onclick = () => this.editor.jump(note);
    const remove = el("button", {
      type: "button",
      textContent: "✕",
      title: "Delete this note",
    });
    remove.onclick = (event) => {
      event.stopPropagation();
      this.setNotes({
        version: 1,
        notes: this.notes.notes.filter((n) => n.id !== note.id),
      });
    };
    item.append(remove);
    return item;
  }
  private tools(mine: LabNote[]) {
    const { fileState } = this;
    const { notesInput } = this.editor;
    const copy = button(
      "Copy as text",
      () => {
        const text = mine.map(describeNote).join("\n");
        void navigator.clipboard.writeText(text).then(
          () => (fileState.textContent = `copied ${mine.length} notes`),
          () =>
            download({
              name: `${this.editor.songId}-notes.txt`,
              text,
              type: "text/plain",
            }),
        );
      },
      "Copy this song's notes to paste into a chat",
    );
    return el(
      "div",
      { className: "lab-row" },
      copy,
      button(
        "Download",
        () =>
          download({
            name: "chart-lab-notes.json",
            text: writeNotes(this.notes),
            type: "application/json",
          }),
        "All songs' notes as JSON",
      ),
      button(
        "Import…",
        () => notesInput.click(),
        "Merge notes from a JSON file",
      ),
    );
  }
  render() {
    const { notesBox, songId } = this.editor;
    const { fileState, diskState, notes } = this;
    const mine = this.list.filter((n) => n.song === songId);
    const list = el(
      "ol",
      { className: "lab-notes" },
      ...mine.map((note) => this.item(note)),
    );
    const tools = this.tools(mine);
    const linking = el("div", { className: "lab-row" });
    if (pickers.showSaveFilePicker && pickers.showOpenFilePicker)
      linking.append(
        button(
          "Save to new file…",
          () => void this.linkNewFile(),
          "Keep the notes in a file that updates on every change",
        ),
        button(
          "Open notes file…",
          () => void this.openLinkedFile(),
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

  // In local development the folder on this machine and this browser share their notes: whatever was written before,
  // in any browser, shows up here, and notes only this browser has reach the folder.
  async sync() {
    if (!import.meta.env.DEV) return;
    try {
      const response = await fetch(`${BASE}${NOTES_UPLOAD_PATH}`);
      if (response.ok) {
        const merged = mergeNotes(
          parseNotes(await response.text()),
          this.notes,
        );
        if (merged.notes.length !== this.notes.notes.length) {
          this.setNotes(merged);
          this.editor.draw();
          return;
        }
      }
    } catch {
      /* no folder yet, or an unreadable file: this browser's notes stand */
    }
    if (this.notes.notes.length) void this.writeToDevServer();
  }
}
