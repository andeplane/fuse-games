import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES, type Callbacks } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  type BirdsSettings,
  type BirdsView,
} from "../online/game.js";
import type { Fact } from "../engine/view.js";
import { BirdsRuntime, type Session } from "../online/runtime.js";
import { storageKeys } from "./session.js";
import { GAME, endpoints, social, store, playerName } from "./site.js";
import type { RoomOptions } from "./room-layout.js";
import { SoloBattle } from "./solo.js";
import { PracticeRuntime } from "./practice.js";
export function openSession(
  { practice, solo, display, code }: RoomOptions,
  callbacks: Callbacks<BirdsView, Fact, BirdsSettings>,
  historyToken: string | undefined,
  blocked: () => boolean,
): Session {
  return practice
    ? new PracticeRuntime(callbacks, {
        name: playerName() ?? "YOU",
        seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
        active: () => !document.hidden,
      })
    : solo
      ? new SoloBattle(callbacks, {
          name: playerName() ?? "You",
          seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
          active: () => !document.hidden && !blocked(),
          schedule: (tick) => {
            const timer = setInterval(tick, 50);
            return () => clearInterval(timer);
          },
        })
      : new BirdsRuntime(
          code,
          {
            ...DEFAULT_SETTINGS,
            display:
              !!store.get(storageKeys.host(code)) &&
              store.get(storageKeys.shared) === "1",
          },
          callbacks,
          {
            displayOnly: display,
            transport: (events) => {
              const token = historyToken!;
              return social.transport(
                code,
                token,
                events,
                (events) =>
                  new PeerTransport(code, token, events, {
                    apiUrl: endpoints.apiUrl,
                    gameId: GAME,
                    maxFastBytes: MAX_PACKET_BYTES,
                  }),
              );
            },
          },
        );
}
