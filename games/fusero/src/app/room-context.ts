import type { View } from "../online/game.js";
import type { FuseroRuntime } from "../online/runtime.js";
export interface RoomContext {
  me: string;
  host: boolean;
  joined: boolean;
  last: View | undefined;
  readonly solo: boolean;
  readonly display: boolean;
  readonly code: string;
  readonly runtime: FuseroRuntime;
}
