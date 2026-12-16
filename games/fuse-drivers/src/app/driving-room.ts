import { createRoomAccess } from "./room-access.js";
import { createRoomStatus } from "./room-status.js";
import { createLobbyOptions } from "./lobby-options.js";
import { createRacePanels } from "./race-panels.js";
import { createDrivingControls } from "./driving-controls.js";
import { mountRoom } from "./room-layout.js";
import { createRoomEvents } from "./room-events.js";
import { createRoomNetwork } from "./room-network.js";
import { createDriverInput } from "./driver-input.js";
import { createRaceReports } from "./race-reports.js";
import { createRaceCamera } from "./race-camera.js";
import { createRaceLoop } from "./race-loop.js";

/** One controller per room. Construct the screens in DOM order before connecting and enabling input. */
class GameRoom {
  readonly access: NonNullable<ReturnType<typeof createRoomAccess>>;
  readonly messages;
  readonly lobby;
  readonly race;
  readonly pads;
  readonly layout;
  readonly events;
  readonly network;
  readonly input;
  readonly presentation;
  readonly draw;

  constructor(access: GameRoom["access"]) {
    this.access = access;
    this.messages = createRoomStatus();
    this.lobby = createLobbyOptions(this);
    this.race = createRacePanels(this);
    this.pads = createDrivingControls(this);
    this.layout = mountRoom(this);
    this.events = createRoomEvents(this);
    this.network = createRoomNetwork(this);
    this.input = createDriverInput(this);
    this.presentation = createRaceReports(this);
    this.draw = createRaceCamera(this);
    createRaceLoop(this);
    this.network.runtime.start();
  }
}
export function room(solo: boolean): void {
  const access = createRoomAccess(solo);
  if (access) new GameRoom(access);
}
export type { GameRoom };
