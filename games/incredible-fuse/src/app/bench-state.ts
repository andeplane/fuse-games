import type { Machine, PartKind, MachineCommand } from "../game/machine.js";
import type { LinkKind } from "../game/machine-links.js";
import { WIDTH, HEIGHT, type BoardPoint } from "./bench-board.js";

export class BenchState {
  machine: Machine | undefined;
  editable = false;
  selected: number | undefined;
  tool: PartKind | undefined;
  link: LinkKind | undefined;
  cursor: BoardPoint = { x: WIDTH / 2, y: HEIGHT / 2 };
  cursorVisible = false;
  drag:
    | {
        id: number;
        pointer: number;
        start: BoardPoint;
        offset: BoardPoint;
        moved: boolean;
      }
    | undefined;

  keyboardMove = false;
  announcement = "";

  activePart() {
    return this.machine?.parts.find((part) => part.id === this.selected);
  }
  building() {
    return this.machine?.mode === "build" && this.editable;
  }
  resetSelection() {
    this.keyboardMove = false;
    this.selected = undefined;
    this.tool = undefined;
    this.link = undefined;
    this.drag = undefined;
    this.announcement = "";
  }
}

export type PartAction = "flip" | "remove" | "rotate";

export interface BenchActions {
  send(command: MachineCommand): boolean;
  actOnPart(type: PartAction): void;
  refresh(): void;
  redraw(): void;
  focusBoard(): void;
}
