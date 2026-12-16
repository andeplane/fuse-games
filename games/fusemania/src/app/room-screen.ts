import { type Library } from "../engine/index.js";
import { connectRoom, prepareRoom, type Room } from "./room-connection.js";
import { type Choice, createPreview } from "./song-catalog.js";
import { createRoomPage } from "./room-page.js";
import { RoomLobby } from "./room-lobby.js";
import { createRoomStage } from "./room-stage.js";
import { RoomPads } from "./room-pads.js";
import { mountRoomLayout } from "./room-layout.js";
import { RoomRun } from "./room-run.js";
import { RoomMenus } from "./room-menus.js";
import { RoomPlayback } from "./room-playback.js";
import { RoomFrames } from "./room-frames.js";
import { RoomView } from "./room-view.js";
import { createRoomEvents } from "./room-events.js";
import { RoomKeys } from "./room-keys.js";
type Preview = ReturnType<typeof createPreview>;
/** One live room. Register its input and frame callbacks before starting the transport. */
class SongRoom {
  readonly connection: Room;
  readonly library: Library;
  readonly preview: Preview;
  readonly page: ReturnType<typeof createRoomPage>;
  readonly lobby: RoomLobby;
  readonly stage: ReturnType<typeof createRoomStage>;
  readonly pads: RoomPads;
  readonly layout: ReturnType<typeof mountRoomLayout>;
  readonly run: RoomRun;
  readonly menus: RoomMenus;
  readonly playback: RoomPlayback;
  readonly frames: RoomFrames;
  readonly view: RoomView;
  readonly events: ReturnType<typeof createRoomEvents>;
  readonly runtime: ReturnType<typeof connectRoom>;
  constructor(connection: Room, library: Library, preview: Preview) {
    this.connection = connection;
    this.library = library;
    this.preview = preview;
    this.page = createRoomPage(this);
    this.lobby = new RoomLobby(this);
    this.stage = createRoomStage(this);
    this.pads = new RoomPads(this);
    this.layout = mountRoomLayout(this);
    this.run = new RoomRun(this);
    this.menus = new RoomMenus(this);
    this.playback = new RoomPlayback(this);
    this.frames = new RoomFrames(this);
    this.view = new RoomView(this);
    this.events = createRoomEvents(this);
    this.runtime = connectRoom(
      connection,
      this.events.callbacks,
      this.page.pauseClock,
    );
    new RoomKeys(this);
  }
}
export type { SongRoom };

export function enterRoom(
  mode: "solo" | "room",
  library: Library,
  first?: Choice,
  preview = createPreview(library),
): void {
  const connection = prepareRoom(mode, library, first);
  if (!connection) return;
  const room = new SongRoom(connection, library, preview);
  room.runtime.start();
}
