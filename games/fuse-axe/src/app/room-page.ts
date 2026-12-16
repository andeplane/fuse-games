import type { AxeRuntime } from "../online/runtime.js";
import type { HeldControls } from "./controls.js";
import type { PendingPick } from "./flow.js";
import { type Model, type Viewer } from "./presenter.js";

export interface RoomPage {
  readonly runtime: AxeRuntime;
  readonly main: HTMLElement;
  readonly viewer: Viewer;
  readonly controls: HeldControls;
  readonly code: string;
  readonly joinLink: string;
  readonly display: boolean;
  readonly solo: boolean;
  readonly pending: PendingPick;
  letGo(): void;
  leaveRoom(): void;
  ownSeat?: { name: string; slot: number };
  tick: number;
  over: boolean;
  model?: Model;
}
