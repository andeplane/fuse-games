import { createRoomEvents } from "./room-events.js";
import type { Frame, RuntimeMetrics } from "fuse-netcode";
import { partySettings } from "./party.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  KillerFuseRuntime,
  type View,
} from "../online/index.js";
import type { GameRoom } from "./room.js";
import {
  store,
  names,
  assignment,
  social,
  endpoints,
  GAME,
  query,
} from "./page-services.js";

/** The page's state for a browser smoke, on `window.__killerFuse` when the address has `?debug`. */
interface KillerFuseDebug {
  frame(): Frame<View> | undefined;
  metrics(): RuntimeMetrics;
  confirmedTick(): number;
  me(): string;
}
declare global {
  interface Window {
    __killerFuse?: KillerFuseDebug;
    /** With `?probe`: where this device's unit was last drawn, and when. */
    __killerFuseProbe?: { at: number; step: number; x?: number; y?: number };
  }
}
export function createRoomTransport(game: GameRoom) {
  const { session } = game.access;

  const callbacks = createRoomEvents(game);
  const shared =
    !game.access.solo &&
    game.access.role === "host" &&
    store.getItem(names.shared) === "1";
  const runtime = new KillerFuseRuntime(
    game.access.code,
    assignment
      ? partySettings(
          assignment.round,
          assignment.pick.preset,
          assignment.shared,
        )
      : { ...DEFAULT_SETTINGS, display: shared },
    callbacks,
    session.kind === "room"
      ? {
          transport: (events) =>
            social.transport(
              game.access.code,
              session.token,
              events,
              (events) =>
                new PeerTransport(game.access.code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: game.access.display,
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
        },
  );
  // `?debug`: what a browser smoke reads (the newest frame and the netcode's own health, hash checks included).
  if (query.has("debug"))
    window.__killerFuse = {
      frame: () => game.match.lastFrame,
      metrics: () => runtime.metrics(),
      confirmedTick: () => runtime.confirmedTick(),
      me: () => game.access.viewer.me,
    };
  return { runtime };
}
