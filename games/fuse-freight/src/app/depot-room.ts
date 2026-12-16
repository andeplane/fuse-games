import { createRoomAccess } from "./room-access.js";
import { createRoomHistory } from "./room-history.js";
import { createRoomStatus } from "./room-status.js";
import { createRoomMenu } from "./room-menu.js";
import { createLobbyPanel } from "./lobby-panel.js";
import { createMatchSettings } from "./match-settings.js";
import { createDepotPanel } from "./depot-panel.js";
import { createSteeringControls } from "./steering-controls.js";
import { createPhoneController } from "./phone-controller.js";
import { createLayout } from "./layout.js";
import { createTrainCamera } from "./train-camera.js";
import { createRoomRenderer } from "./room-renderer.js";
import { createRoomNetwork } from "./room-network.js";
import { createDriverKeys } from "./driver-keys.js";

/** One controller per room. Construct the screens in DOM order before connecting and enabling input. */
class GameRoom {
  readonly access: NonNullable<ReturnType<typeof createRoomAccess>>;
  readonly records;
  readonly notice;
  readonly bar;
  readonly lobby;
  readonly settings;
  readonly arena;
  readonly input;
  readonly phone;
  readonly layout;
  readonly camera;
  readonly paint;
  readonly network;
  readonly keys;
  constructor(access: GameRoom["access"]) {
    this.access = access;
    this.records = createRoomHistory(this);
    this.notice = createRoomStatus();
    this.bar = createRoomMenu(this);
    this.lobby = createLobbyPanel(this);
    this.settings = createMatchSettings(this);
    this.arena = createDepotPanel(this);
    this.input = createSteeringControls(this);
    this.phone = createPhoneController(this);
    this.layout = createLayout(this);
    this.camera = createTrainCamera(this);
    this.paint = createRoomRenderer(this);
    this.network = createRoomNetwork(this);
    this.keys = createDriverKeys(this);
    this.network.runtime.start();
  }
}
export function room(solo: boolean): void {
  const access = createRoomAccess(solo);
  if (access) new GameRoom(access);
}
export type { GameRoom };
