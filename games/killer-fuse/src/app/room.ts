import { createRoomAccess, RoundState } from "./room-access.js";
import { createRoomControls } from "./room-controls.js";
import { createRoomMenu } from "./room-menu.js";
import { createRoomAudio } from "./room-audio.js";
import { createLobbyOptions } from "./lobby-options.js";
import { createRoomAdmission } from "./room-admission.js";
import { createArenaPanels } from "./arena-panels.js";
import { createArenaLayout } from "./arena-layout.js";
import { createRoomTransport } from "./room-transport.js";
import { createRoomLoop } from "./room-loop.js";

/** Build one room in DOM order. Input, playback and lesson callbacks use its one live network session. */
class GameRoom {
  readonly match = new RoundState();
  readonly access: NonNullable<ReturnType<typeof createRoomAccess>>;
  readonly input;
  readonly menu;
  readonly sound;
  readonly lobby;
  readonly admission;
  readonly arena;
  readonly layout;
  readonly network;
  constructor(access: GameRoom["access"]) {
    this.access = access;
    this.input = createRoomControls(this);
    this.menu = createRoomMenu(this);
    this.sound = createRoomAudio(this);
    this.lobby = createLobbyOptions(this);
    this.admission = createRoomAdmission(this);
    this.arena = createArenaPanels(this);
    this.layout = createArenaLayout(this);
    this.network = createRoomTransport(this);
    createRoomLoop(this);
  }
}
export function room(solo: boolean): void {
  const access = createRoomAccess(solo);
  if (access) new GameRoom(access);
}
export type { GameRoom };
