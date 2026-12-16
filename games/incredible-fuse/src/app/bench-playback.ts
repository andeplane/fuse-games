import { BodyPlayback } from "./body-playback.js";
import type { Machine, PartKind } from "../game/machine.js";
import { paintMachine, type WorkbenchView } from "./bench-board.js";
import type { BenchUI } from "./bench-ui.js";
import type { BenchState } from "./bench-state.js";
import { workbenchView } from "./bench-input.js";

export interface BenchClock {
  frames: Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame">;
  now: () => number;
}

function positionCatch({ boardFrame }: BenchUI, view: WorkbenchView) {
  const { board } = view;
  const position = (name: string, value: number) =>
    boardFrame.style.setProperty("--if-" + name, value + "px");
  position("board-left", board.x);
  position("board-top", board.y);
  position("board-width", board.width);
  position("board-height", board.height);
  const x =
    Number.parseFloat(boardFrame.style.getPropertyValue("--catch-x")) / 100;
  const y =
    Number.parseFloat(boardFrame.style.getPropertyValue("--catch-y")) / 100;
  position("catch-left", board.x + x * board.width);
  position("catch-top", board.y + y * board.height);
}

export class BenchPlayback {
  private readonly playback = new BodyPlayback();
  private frame: number | undefined;
  constructor(
    private readonly options: BenchClock,
    private readonly ui: BenchUI,
    private readonly state: BenchState,
  ) {}

  private readonly animate = () => {
    this.frame = undefined;
    if (!this.state.machine || !this.ui.root.getClientRects().length) return;
    this.redraw();
    if (this.playback.pending(this.options.now()))
      this.frame = this.options.frames.requestAnimationFrame(this.animate);
  };

  update(next: Machine) {
    this.playback.update(next, this.options.now());
    if (this.playback.pending(this.options.now()) && this.frame === undefined)
      this.frame = this.options.frames.requestAnimationFrame(this.animate);
    if (next.mode === "build" && this.frame !== undefined) {
      this.options.frames.cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
  }
  dispose() {
    if (this.frame !== undefined)
      this.options.frames.cancelAnimationFrame(this.frame);
  }

  redraw() {
    const { state, ui, playback, options } = this;
    const { canvas } = ui;
    if (!state.machine) return;
    let ghost: { kind: PartKind; flip: boolean } | undefined;
    const part = state.activePart();
    if (state.building() && state.cursorVisible) {
      if (state.tool) ghost = { kind: state.tool, flip: false };
      else if (
        part &&
        !part.fixed &&
        !state.link &&
        (!state.drag || state.drag.moved)
      )
        ghost = { kind: part.kind, flip: part.flip };
    }

    const view = workbenchView(ui);
    if (view && state.machine.mode === "solved") positionCatch(ui, view);
    paintMachine(
      canvas,
      playback.sample(state.machine, options.now()),
      {
        selected: state.building() ? state.selected : undefined,
        cursor:
          state.building() && state.cursorVisible ? state.cursor : undefined,
        ghost,
        link: state.link,
      },
      view,
    );
  }
}
