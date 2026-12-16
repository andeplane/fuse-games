import { createRoomAccess } from "./room-access.js";
import { createRoomMenu } from "./room-menu.js";
import { createLobbyPanel } from "./lobby-panel.js";
import { createMatchPanel } from "./match-panel.js";
import { mountRoomLayout } from "./room-layout.js";
import { createPlayHistory } from "./play-history.js";
import { createRoomScreens } from "./room-screens.js";
import { createPilotHud } from "./pilot-hud.js";
import { createMatchResults } from "./match-results.js";
import { createRoomEvents } from "./room-events.js";
import { createRoomNetwork } from "./room-network.js";

/** One controller per room. Construct the screens in DOM order before connecting and enabling input. */
class GameRoom {
  readonly access: NonNullable<ReturnType<typeof createRoomAccess>>;
  readonly menu;
  readonly lobby;
  readonly table;
  readonly layout;
  readonly history;
  readonly screens;
  readonly hud;
  readonly results;
  readonly events;
  readonly network;
  constructor(access: GameRoom["access"]) {
    this.access = access;
    this.menu = createRoomMenu(this);
    this.lobby = createLobbyPanel(this);
    this.table = createMatchPanel(this);
    this.layout = mountRoomLayout(this);
    this.history = createPlayHistory(this);
    this.screens = createRoomScreens(this);
    this.hud = createPilotHud(this);
    this.results = createMatchResults(this);
    this.events = createRoomEvents(this);
    this.network = createRoomNetwork(this);
    this.network.runtime.start();
  }
}
export function room(solo: boolean): void {
  const access = createRoomAccess(solo);
  if (access) new GameRoom(access);
}
export type { GameRoom };
