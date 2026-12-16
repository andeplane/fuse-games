import { partyResult } from "./party.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES, type TransportEvents } from "fuse-netcode";
import { BallRuntime } from "../online/runtime.js";
import { chosenAvatar } from "./avatars.js";
import { createResultsHistory } from "fuse-ui/results-history";
import type { createPartyGame } from "fuse-ui/party-game";
import type { Session } from "./session.js";
import type { Settings } from "../online/game.js";
import type { ScreenOptions } from "./game-screen.js";
import type { PlayerServices } from "./player-services.js";

interface MatchOptions {
  party: ReturnType<typeof createPartyGame>;
  online: Extract<Session, { kind: "room" }> | undefined;
  settings: Settings;
  services: PlayerServices;
}
export function createMatchSession({
  online,
  party,
  settings,
  services: { social, endpoints, store },
}: MatchOptions) {
  let historyPlayer = "";
  const history = party
    ? undefined
    : createResultsHistory({
        fetch: social.reportFetch,
        apiUrl: endpoints.apiUrl,
        gameId: "ball-bros",
        ...(online ? { room: { code: online.code, token: online.token } } : {}),
        signedIn: social.isSignedIn,
        playerId: () => historyPlayer,
        now: () => performance.now(),
      });
  const createRuntime: ScreenOptions["runtime"] = (callbacks) => {
    const runtime: BallRuntime = new BallRuntime(
      {
        ...callbacks,
        state(frame, rules) {
          party?.tick(runtime, partyResult(runtime.confirmedFrame()));
          callbacks.state(frame, rules);
        },
        ended() {
          party?.error("The Ball Bros room ended.");
          callbacks.ended?.();
        },
        kicked() {
          party?.error("Your seat was removed from Ball Bros.");
          callbacks.kicked?.();
        },
        ready(id, hostId) {
          historyPlayer = id;
          callbacks.ready(id, hostId);
        },
      },
      online
        ? {
            displayOnly: online.display,
            transport: (events) => {
              const connect = (callbacks: TransportEvents) =>
                new PeerTransport(online.code, online.token, callbacks, {
                  apiUrl: endpoints.apiUrl,
                  gameId: "ball-bros",
                  maxFastBytes: MAX_PACKET_BYTES,
                });
              return party
                ? connect(events)
                : social.transport(online.code, online.token, events, connect);
            },
          }
        : {},
      online?.code,
      settings,
      chosenAvatar(store),
    );
    return runtime;
  };
  return { history, createRuntime };
}
