import { createRoomAccess } from "./room-access.js";
import { createRoomSettings } from "./room-settings.js";
import { createRoomNotice } from "./room-notice.js";
import { createLobbyActions } from "./lobby-actions.js";
import { createJoinForm } from "./join-form.js";
import { createRoomBoard } from "./room-board.js";
import { createRoomEvents } from "./room-events.js";
import { createRoomNetwork } from "./room-network.js";
class GameRoom {
  readonly access: NonNullable<ReturnType<typeof createRoomAccess>>;
  readonly settings;
  readonly notice;
  readonly lobby;
  readonly join;
  readonly stage;
  readonly events;
  readonly network;
  constructor(access: GameRoom["access"]) {
    this.access = access;
    this.settings = createRoomSettings(this);
    this.notice = createRoomNotice(this);
    this.lobby = createLobbyActions(this);
    this.join = createJoinForm(this);
    this.stage = createRoomBoard(this);
    this.events = createRoomEvents(this);
    this.network = createRoomNetwork(this);
    this.network.runtime.start();
  }
}
export type { GameRoom };
export function room(): void {
  const access = createRoomAccess();
  if (access) new GameRoom(access);
}
