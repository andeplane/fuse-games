import { type Callbacks } from "./room-runtime.js";

export type RoomFrame = Parameters<Callbacks["state"]>[0];

export type SpectatorView = RoomFrame["spectators"][number];

export type RoomPlayer = RoomFrame["players"][number];
