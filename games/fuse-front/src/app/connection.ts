import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES, type Frame } from "fuse-netcode";
import { DEFAULT_SETTINGS, type View } from "../online/game.js";
import { FrontRuntime } from "../online/runtime.js";
import { GAME_ID, keys, roomFailure } from "./session.js";
import { store, social, endpoints } from "./page.js";
import { type Board, showEvent } from "./board.js";

interface RoomConnection {
  code: string;
  token: string | undefined;
  display: boolean;
  board: Board;
  status: HTMLElement;
  show: (view: Frame<View>) => void;
  detached: () => boolean;
}

export function connectRoom({
  code,
  token,
  display,
  board,
  status,
  show,
  detached,
}: RoomConnection): FrontRuntime {
  const { playScreen } = board;
  // The name this device knows: the account's, or the one typed in a room before.
  const known = () =>
    social.playerName(store.getItem(keys.name))?.trim() || undefined;
  const online = token !== undefined;
  const runtime = new FrontRuntime(
    code,
    DEFAULT_SETTINGS,
    {
      ready: () => {
        // A guest this device has a name for is seated at once; anyone else is asked by the room's seat dialog.
        const who = known();
        if (online && !display && !store.getItem(keys.host(code)) && who)
          runtime.command({ type: "join", name: who });
      },
      state: (frame) => {
        if (!detached()) show(frame);
      },
      event: (event, matchId) => {
        if (!detached()) showEvent(board, runtime, matchId, event);
      },
      status: (text) => (status.textContent = roomFailure(text)),
      ended: () => {
        playScreen.destroy();
        status.textContent = "Room ended. Go back to create another room.";
      },
      kicked: () => (status.textContent = "You were removed from the room."),
    },
    online
      ? {
          displayOnly: display,
          transport: (events) =>
            new PeerTransport(code, token, events, {
              apiUrl: endpoints.apiUrl,
              gameId: GAME_ID,
              maxFastBytes: MAX_PACKET_BYTES,
            }),
        }
      : { humanName: known() ?? "Commander" },
  );
  return runtime;
}
