import type { Session } from "fuse-ui/room-session";
import { type Settings, type View } from "../online/game.js";
import type { FuseVolleyRuntime } from "../online/runtime.js";
import { type Model, type Viewer } from "./presenter.js";

export type ActiveSession =
  Extract<Session, { kind: "room" }> | { kind: "solo" };

export interface RoomState {
  model?: Model;
  outcome: View | null;
  over: boolean;
  settings: Settings;
  ownSeat: { name: string; slot: number } | undefined;
}
export interface RoomContext {
  viewer: Viewer;
  state: RoomState;
  code: string;
  readRuntime: () => FuseVolleyRuntime;
}
