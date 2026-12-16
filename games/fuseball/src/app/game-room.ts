import { createRoomAccess } from "./room-access.js";
import { createRoomHeader } from "./room-header.js";
import { createRoomLobby } from "./room-lobby.js";
import { createMatchControls } from "./match-controls.js";
import { mountRoomLayout } from "./room-layout.js";
import { createMatchFrames } from "./match-frames.js";
import { RoomView } from "./room-view.js";
import { createRoomEvents } from "./room-events.js";
import { createRoomRuntime } from "./room-runtime.js";
import { createRoomKeys } from "./room-keys.js";

/** One controller per room. Construct the screens in DOM order before connecting and enabling input. */
class GameRoom {
  readonly access: NonNullable<ReturnType<typeof createRoomAccess>>;
  readonly page;
  readonly lobby;
  readonly stage;
  readonly layout;
  readonly picture;
  readonly views;
  readonly events;
  readonly network;
  readonly keys;
  constructor(access: GameRoom["access"]) {
    this.access = access;
    this.page = createRoomHeader(this);
    this.lobby = createRoomLobby(this);
    this.stage = createMatchControls(this);
    this.layout = mountRoomLayout(this);
    this.picture = createMatchFrames(this);
    this.views = new RoomView(this);
    this.events = createRoomEvents(this);
    this.network = createRoomRuntime(this);
    this.keys = createRoomKeys(this);
    this.network.runtime.start();
  }
}
export function room(solo: boolean): void {
  const access = createRoomAccess(solo);
  if (access) new GameRoom(access);
}
export type { GameRoom };
