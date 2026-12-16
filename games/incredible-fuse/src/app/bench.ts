import {
  available,
  FREE_WORKSHOP,
  getPuzzle,
  placementIssue,
  type Machine,
  type MachineCommand,
  type PartKind,
} from "../game/machine.js";
import {
  BenchState,
  type BenchActions,
  type PartAction,
} from "./bench-state.js";
import { buildBench } from "./bench-ui.js";
import { installInput } from "./bench-input.js";
import { BenchPanel } from "./bench-panel.js";
import { BenchPlayback, type BenchClock } from "./bench-playback.js";
import "./bench.css";
export { paintMachine } from "./bench-board.js";

interface BenchOptions extends BenchClock {
  onCommand: (command: MachineCommand) => boolean | void;
}

function buildStamp(next: Machine, canEdit: boolean) {
  // Room frames also arrive while everyone is studying the same motionless bench.
  // Capture values so this also detects in-place edits and rollback to the same tick.
  return next.mode === "build"
    ? JSON.stringify([
        next.puzzle,
        next.parts,
        next.links,
        next.undo.length,
        next.imported,
        canEdit,
      ])
    : "";
}

class Bench implements BenchActions {
  private readonly state = new BenchState();
  readonly ui = buildBench(this.state, this);
  private readonly panel = new BenchPanel(this.ui, this.state, this);
  private readonly playback: BenchPlayback;
  private lastMode: Machine["mode"] | undefined;
  private lastBuild = "";
  private puzzle = -1;
  private readonly resize?: ResizeObserver;

  constructor(private readonly options: BenchOptions) {
    this.playback = new BenchPlayback(options, this.ui, this.state);
    installInput({ state: this.state, ui: this.ui, actions: this });
    this.resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => this.redraw());
    this.resize?.observe(this.ui.canvas);
    this.resize?.observe(this.ui.boardFrame);
  }

  send(command: MachineCommand): boolean {
    if (!this.state.editable || !this.state.machine) return false;
    if (command.type !== "rewind" && this.state.machine.mode !== "build")
      return false;
    if (command.type === "undo" && !this.state.machine.undo.length)
      return false;
    if (command.type === "place" || command.type === "move") {
      const reason = placementIssue(this.state.machine, command);
      if (reason) {
        this.state.announcement = reason;
        this.refresh();
        return false;
      }
    }
    this.state.announcement = "";
    if (this.options.onCommand(command) === false) {
      this.state.announcement =
        "The room could not accept this action. Try again.";
      this.refresh();
      return false;
    }
    return true;
  }
  actOnPart(type: PartAction) {
    const part = this.state.activePart();
    if (!this.state.building() || !part || part.fixed) return;
    this.send({ type, id: part.id });
  }
  focusBoard() {
    this.ui.canvas.focus({ preventScroll: true });
  }

  redraw() {
    this.playback.redraw();
  }

  refresh() {
    this.panel.update();
  }

  private choose(kind: PartKind) {
    if (
      !this.state.machine ||
      !this.state.building() ||
      !available(this.state.machine, kind)
    )
      return;
    this.state.resetSelection();
    this.state.tool = kind;
    this.state.cursorVisible = true;
    this.refresh();
    this.focusBoard();
  }

  private showPuzzle(next: Machine) {
    this.puzzle = next.puzzle;
    const spec = getPuzzle(this.puzzle);
    this.ui.label.textContent =
      this.puzzle === FREE_WORKSHOP
        ? "Sandbox"
        : "Puzzle " + String(this.puzzle + 1).padStart(2, "0");
    this.ui.title.textContent = spec.title;
    this.ui.goal.textContent = spec.goal;
    this.panel.buildPalette(next, (kind) => this.choose(kind));
  }

  update(next: Machine, canEdit: boolean) {
    this.playback.update(next);
    const stamp = buildStamp(next, canEdit);
    if (stamp && stamp === this.lastBuild) {
      this.state.machine = next;
      return;
    }
    this.lastBuild = stamp;
    const changed = next.puzzle !== this.puzzle;
    if (
      changed ||
      next.mode !== this.lastMode ||
      canEdit !== this.state.editable
    ) {
      this.state.resetSelection();
      this.state.cursorVisible = false;
      this.panel.resetLinks();
    }
    this.state.machine = next;
    this.lastMode = next.mode;
    this.state.editable = canEdit;
    if (changed) this.showPuzzle(next);
    if (this.state.selected !== undefined && !this.state.activePart())
      this.state.resetSelection();
    if (this.state.tool && available(next, this.state.tool) <= 0) {
      this.state.tool = undefined;
      this.state.cursorVisible = false;
    }
    this.refresh();
  }

  cancel() {
    this.state.drag = undefined;
    this.state.cursorVisible = false;
    this.redraw();
  }

  dispose() {
    this.playback.dispose();
    this.resize?.disconnect();
  }
}

export function createBench(options: BenchOptions) {
  const bench = new Bench(options);
  return {
    element: bench.ui.root,
    update: (next: Machine, canEdit: boolean) => bench.update(next, canEdit),
    /** Drops a drag in progress when the board has moved under the finger. */
    cancel: () => bench.cancel(),
    dispose: () => bench.dispose(),
  };
}
