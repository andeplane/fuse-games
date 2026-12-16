import {
  FLOPPY_JOKE_FOLDER,
  FLOPPY_ZIP_NAME,
  FLOPPY_ZIP_SIZE,
  HOMEWORK_NAME,
  HOMEWORK_TEXT,
} from "../disk/floppy";

import type { DefragFile } from "./defragDisk";
import { DefragDisk } from "./defragDisk";

/** The drives Disk Defragmenter can be pointed at. */
export type DefragDrive = "C" | "A";
/** What the Select Drive list offers: a drive, or every hard drive (there is one). */
export type DefragChoice = DefragDrive | "all";

export type DefragStage = "select" | "settings" | "running";

export type DefragOptions = {
  /** "Rearrange program files so my programs start faster." */
  rearrange: boolean;
  /** "Check the drive for errors." */
  checkErrors: boolean;
  /** "Every time I defragment my hard drive" rather than "This time only". */
  everyTime: boolean;
};

export type DefragDialog =
  | { kind: "restart"; message: string; detail: string }
  | { kind: "confirmStop" }
  | { kind: "complete" };

export type DefragSnapshot = {
  stage: DefragStage;
  choice: DefragChoice;
  /** The drive being defragmented (C for "All Hard Drives"). */
  drive: DefragDrive;
  options: DefragOptions;
  details: boolean;
  legend: boolean;
  paused: boolean;
  percent: number;
  status: string;
  /** One code per cluster (an index into `CELL_STATES`); empty until the drive has been read. */
  cells: Uint8Array;
  dialog: DefragDialog | undefined;
  /** The program asked to quit; whoever hosts the session closes its window. */
  exited: boolean;
};

/** A pending timer, opaque to the code that holds it. */
export type DefragTimerHandle = unknown;

export type DefragSessionDeps = {
  setTimeout: (callback: () => void, ms: number) => DefragTimerHandle;
  clearTimeout: (handle: DefragTimerHandle) => void;
  /** Decides when the disk "changes" and who gets the blame; [0, 1). */
  random: () => number;
  /** The user asked the system for less motion: no read/write flashes, fewer and bigger steps. */
  reducedMotion: () => boolean;
  /** The track Winamp is playing right now; undefined when it is silent or closed. */
  winampTrack: () => string | undefined;
  /** The floppy drive's grinding; absent where nothing can make a sound. */
  floppySound?: () => void;
};

export type DefragSession = {
  getSnapshot(): DefragSnapshot;
  subscribe(listener: () => void): () => void;
  /** The C: drive's real file list, once the manifest is in; `seed` makes the mess this commit's own. */
  setHardDrive(files: readonly DefragFile[], seed: number): void;
  choose(choice: DefragChoice): void;
  openSettings(): void;
  saveSettings(options: DefragOptions): void;
  cancelSettings(): void;
  start(): void;
  exit(): void;
  togglePause(): void;
  requestStop(): void;
  answerStop(stop: boolean): void;
  toggleDetails(): void;
  setLegend(open: boolean): void;
  dismissRestart(): void;
  answerComplete(quit: boolean): void;
  dispose(): void;
};

/** The grid Show Details draws: 68 squares across, 32 down. */
export const GRID_COLUMNS = 68;
export const GRID_ROWS = 32;
export const CLUSTERS = GRID_COLUMNS * GRID_ROWS;

/** One beat of the head: a read or a write. */
export const TICK_MS = 110;
/** With reduced motion the grid changes in a few larger steps instead of flickering. */
export const REDUCED_TICK_MS = 500;
export const REDUCED_STEPS_PER_TICK = 16;
/** Beats spent on "Checking drive for errors..." before the first cluster moves. */
export const CHECK_TICKS = 30;
/** A restart notice dismisses itself, so a minimized run is not left waiting for a click. */
export const RESTART_NOTICE_MS = 6000;
/** At most this many "another program wrote to the disk" restarts per run, however long Winamp plays. */
export const MAX_WINAMP_RESTARTS = 2;
/** How many beats pass between two grinds of the floppy drive. */
export const FLOPPY_GRIND_TICKS = 40;

export const DEFAULT_OPTIONS: DefragOptions = {
  rearrange: true,
  checkErrors: true,
  everyTime: true,
};

/** What is on the floppy: the archive that never unzips and the homework. */
export const FLOPPY_FILES: readonly DefragFile[] = [
  { path: FLOPPY_ZIP_NAME, size: FLOPPY_ZIP_SIZE },
  {
    path: `${FLOPPY_JOKE_FOLDER}/${HOMEWORK_NAME}`,
    size: HOMEWORK_TEXT.length,
  },
];

/** A drive to tidy when the manifest cannot be read: the files every such disk had. */
export const FALLBACK_FILES: readonly DefragFile[] = [
  { path: "WINDOWS/SYSTEM/KERNEL32.DLL", size: 471_040 },
  { path: "WINDOWS/SYSTEM/USER32.DLL", size: 45_568 },
  { path: "WINDOWS/SYSTEM/VMM32.VXD", size: 924_661 },
  { path: "WINDOWS/WIN386.SWP", size: 16_777_216 },
  { path: "WINDOWS/EXPLORER.EXE", size: 180_224 },
  { path: "PROGRAM FILES/WINAMP/WINAMP.EXE", size: 892_928 },
  { path: "MY DOCUMENTS/HOMEWORK.DOC", size: 24_064 },
  { path: "GAMES/DOOM/DOOM.WAD", size: 12_408_292 },
  { path: "AUTOEXEC.BAT", size: 312 },
  { path: "CONFIG.SYS", size: 218 },
];

/** "Program files" on this drive are the games; with the option on they move to the front. */
export const isProgramFile = (path: string): boolean =>
  /^(games|PROGRAM FILES|GAMES)\//.test(path);

export const CONTENTS_CHANGED = (drive: DefragDrive): string =>
  `Drive ${drive}'s contents have changed. Defragmenter will restart.`;
export const ANOTHER_PROGRAM_WROTE =
  "Windows is restarting Disk Defragmenter because another program wrote to the disk.";
export const BLAMES: readonly string[] = [
  "Clippy saved a tip you did not ask for.",
  "Winamp rewrote WINAMP.INI. Again.",
];

type Run = {
  disk: DefragDisk;
  checking: number;
  /** The percent at which the drive's contents "change", or undefined once it has happened. */
  changeAt: number | undefined;
  /** The next quarter at which a playing Winamp gets caught writing. */
  nextWinampCheck: number;
  winampRestarts: number;
  restarting: boolean;
  ticks: number;
};

function initialSnapshot(initial: { drive?: DefragDrive }): DefragSnapshot {
  return {
    stage: "select",
    choice: initial.drive ?? "C",
    drive: initial.drive ?? "C",
    options: DEFAULT_OPTIONS,
    details: false,
    legend: false,
    paused: false,
    percent: 0,
    status: "",
    cells: new Uint8Array(0),
    dialog: undefined,
    exited: false,
  };
}
function winampRestart(active: Run, percent: number, deps: DefragSessionDeps) {
  if (percent >= active.nextWinampCheck) {
    active.nextWinampCheck += 25;
    const track = deps.winampTrack();
    if (track !== undefined && active.winampRestarts < MAX_WINAMP_RESTARTS) {
      active.winampRestarts += 1;
      return `Winamp is playing ${track}.`;
    }
  }
  return undefined;
}
/** Own the run, timers and notices for one open Defragmenter window. */
class DriveSession {
  private readonly listeners = new Set<() => void>();
  private hardDrive: { files: readonly DefragFile[]; seed: number } | undefined;
  private run: Run | undefined;
  private tickTimer: DefragTimerHandle | undefined;
  private noticeTimer: DefragTimerHandle | undefined;
  private disposed = false;
  // "Drive's contents have changed" happens once per sitting; a second run is spared.
  private changeJokeSpent = false;
  private snapshot: DefragSnapshot;
  constructor(
    private readonly deps: DefragSessionDeps,
    initial: { drive?: DefragDrive },
  ) {
    this.snapshot = initialSnapshot(initial);
  }
  private update(patch: Partial<DefragSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    [...this.listeners].forEach((listener) => listener());
  }
  private stopTicking() {
    if (this.tickTimer !== undefined) this.deps.clearTimeout(this.tickTimer);
    this.tickTimer = undefined;
  }
  private clearNotice() {
    if (this.noticeTimer !== undefined)
      this.deps.clearTimeout(this.noticeTimer);
    this.noticeTimer = undefined;
  }
  private schedule() {
    this.stopTicking();
    if (
      this.disposed ||
      !this.run ||
      this.snapshot.stage !== "running" ||
      this.snapshot.paused ||
      this.snapshot.dialog
    )
      return;
    this.tickTimer = this.deps.setTimeout(
      this.tick,
      this.deps.reducedMotion() ? REDUCED_TICK_MS : TICK_MS,
    );
  }
  private fileStatus(active: Run): string {
    if (active.restarting)
      return `Drive ${this.snapshot.drive}'s contents have changed: restarting...`;
    const verb =
      this.snapshot.options.rearrange && isProgramFile(active.disk.currentFile)
        ? "Rearranging program file"
        : "Defragmenting file";
    return `${verb}: ${active.disk.currentFile}`;
  }
  private restart(active: Run, message: string, detail: string) {
    active.disk.disturb(24);
    active.restarting = true;
    this.update({
      percent: 0,
      cells: active.disk.cells(false),
      status: this.fileStatus(active),
      dialog: { kind: "restart", message, detail },
    });
    this.stopTicking();
    this.noticeTimer = this.deps.setTimeout(
      this.dismissRestart,
      RESTART_NOTICE_MS,
    );
  }
  private readonly tick = () => {
    this.tickTimer = undefined;
    const active = this.run;
    if (!active) return;
    const reduced = this.deps.reducedMotion();
    active.ticks += 1;
    if (this.snapshot.drive === "A" && active.ticks % FLOPPY_GRIND_TICKS === 0)
      this.deps.floppySound?.();

    if (active.checking > 0) {
      active.checking -= reduced ? REDUCED_STEPS_PER_TICK : 1;
      this.update({ status: "Checking drive for errors..." });
      this.schedule();
      return;
    }

    this.advance(active, reduced);
  };
  private advance(active: Run, reduced: boolean) {
    for (let step = 0; step < (reduced ? REDUCED_STEPS_PER_TICK : 1); step += 1)
      active.disk.step();
    const percent = active.disk.percent;
    if (active.restarting && percent > 0) active.restarting = false;

    if (active.disk.done) {
      this.update({
        percent: 100,
        cells: active.disk.cells(false),
        status: "Defragmentation complete.",
        dialog: { kind: "complete" },
      });
      return;
    }
    if (active.changeAt !== undefined && percent >= active.changeAt) {
      active.changeAt = undefined;
      this.changeJokeSpent = true;
      this.restart(
        active,
        CONTENTS_CHANGED(this.snapshot.drive),
        BLAMES[Math.floor(this.deps.random() * BLAMES.length)] ?? "",
      );
      return;
    }
    const track = winampRestart(active, percent, this.deps);
    if (track !== undefined) {
      this.restart(active, ANOTHER_PROGRAM_WROTE, track);
      return;
    }
    this.update({
      percent,
      cells: active.disk.cells(!reduced),
      status: this.fileStatus(active),
    });
    this.schedule();
  }
  private begin() {
    const drive = this.snapshot.drive;
    const source =
      drive === "A" ? { files: FLOPPY_FILES, seed: 1440 } : this.hardDrive;
    if (!source) {
      this.update({ status: "Reading drive information..." });
      return;
    }
    const disk = new DefragDisk(source.files, {
      clusters: CLUSTERS,
      seed: source.seed,
      usedFraction: drive === "A" ? 0.9 : 0.62,
      programsFirst: this.snapshot.options.rearrange
        ? isProgramFile
        : undefined,
    });
    this.run = {
      disk,
      checking: this.snapshot.options.checkErrors ? CHECK_TICKS : 0,
      changeAt: this.changeJokeSpent
        ? undefined
        : 20 + Math.floor(this.deps.random() * 40),
      nextWinampCheck: 25,
      winampRestarts: 0,
      restarting: false,
      ticks: 0,
    };
    if (drive === "A") this.deps.floppySound?.();
    this.update({
      percent: 0,
      cells: disk.cells(false),
      status: "Reading drive information...",
    });
    this.schedule();
  }
  private readonly dismissRestart = () => {
    if (this.snapshot.dialog?.kind !== "restart") return;
    this.clearNotice();
    this.update({ dialog: undefined });
    this.schedule();
  };
  private toSelect() {
    this.stopTicking();
    this.clearNotice();
    this.run = undefined;
    this.update({
      stage: "select",
      details: false,
      legend: false,
      paused: false,
      percent: 0,
      status: "",
      cells: new Uint8Array(0),
      dialog: undefined,
    });
  }
  private start() {
    this.stopTicking();
    this.clearNotice();
    this.run = undefined;
    this.update({
      stage: "running",
      drive: this.snapshot.choice === "all" ? "C" : this.snapshot.choice,
      paused: false,
      legend: false,
      percent: 0,
      cells: new Uint8Array(0),
      dialog: undefined,
    });
    this.begin();
  }
  private exit() {
    this.stopTicking();
    this.clearNotice();
    this.update({ exited: true });
  }
  readonly session: DefragSession = {
    getSnapshot: () => this.snapshot,
    subscribe: (listener) => {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    },
    setHardDrive: (files, seed) => {
      this.hardDrive = {
        files: files.length > 0 ? files : FALLBACK_FILES,
        seed,
      };
      if (
        this.snapshot.stage === "running" &&
        this.snapshot.drive === "C" &&
        !this.run
      )
        this.begin();
    },
    choose: (choice) => this.update({ choice }),
    openSettings: () => this.update({ stage: "settings" }),
    saveSettings: (options) => this.update({ stage: "select", options }),
    cancelSettings: () => this.update({ stage: "select" }),
    start: () => this.start(),
    exit: () => this.exit(),
    togglePause: () => {
      if (this.snapshot.stage !== "running") return;
      this.update({ paused: !this.snapshot.paused });
      this.schedule();
    },
    requestStop: () => {
      if (this.snapshot.stage !== "running" || this.snapshot.dialog) return;
      this.update({ dialog: { kind: "confirmStop" } });
      this.stopTicking();
    },
    answerStop: (stop) => {
      if (this.snapshot.dialog?.kind !== "confirmStop") return;
      if (stop) {
        this.exit();
        return;
      }
      this.update({ dialog: undefined });
      this.schedule();
    },
    toggleDetails: () =>
      this.update({ details: !this.snapshot.details, legend: false }),
    setLegend: (open) => this.update({ legend: open && this.snapshot.details }),
    dismissRestart: () => this.dismissRestart(),
    answerComplete: (quit) => {
      if (this.snapshot.dialog?.kind !== "complete") return;
      if (quit) this.exit();
      else this.toSelect();
    },
    dispose: () => {
      this.disposed = true;
      this.stopTicking();
      this.clearNotice();
      this.listeners.clear();
    },
  };
}
export function createDefragSession(
  deps: DefragSessionDeps,
  initial: { drive?: DefragDrive } = {},
): DefragSession {
  const { session } = new DriveSession(deps, initial);
  if (initial.drive) session.start();
  return session;
}
