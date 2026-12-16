import { social } from "./social.js";
import { createResultsHistory } from "fuse-ui/results-history";
import {
  createPartyGame,
  partyGameSession,
  partyRoomSession,
} from "fuse-ui/party-game";
import {
  keeperName,
  missingKeeper,
  partyResult,
  partySettings,
} from "./party.js";

import { reportPlay } from "./analytics.js";
import { observeConfirmedPlay } from "fuse-ui/play-metrics";

import {
  PeerTransport,
  createRoom,
  createEndpoints,
  memberToken,
} from "fuse-network-fe";

import {
  MAX_PACKET_BYTES,
  type TransportEvents,
  type Callbacks,
  type Frame,
} from "fuse-netcode";
import { HookRuntime } from "../online/runtime.js";

import type { View } from "../online/game.js";
import { DEFAULT_TUNING, type Tuning } from "../engine/world.js";
import {
  sessionStore,
  sessionToken,
  saveCreator,
  inviteUrl,
} from "./session.js";

import { el } from "./playground-layout.js";
type RoomTicket = { code: string; token: string };
export type SessionRuntime = HookRuntime;
export type SessionFrame = Frame<View>;
export type SessionSettings = Tuning;
export type SessionReports = ReturnType<typeof createResultsHistory>;
export function initializeSession(query: URLSearchParams) {
  const assignment = partyGameSession("hook-havok");
  if (!assignment && query.get("party") === "1") {
    throw new Error("Open this round from your party.");
  }
  const party = createPartyGame(
    assignment && {
      ...assignment,
      seats: assignment.seats.map((seat) => ({
        ...seat,
        name: keeperName(seat.name),
      })),
    },
  );
  const store = sessionStore(() => sessionStorage);
  const preferences = sessionStore(() => localStorage);

  return { assignment, party, store, preferences };
}
type Session = ReturnType<typeof initializeSession>;
interface CurrentGame {
  readonly runtime: SessionRuntime | undefined;
  readonly resultsHistory: SessionReports | undefined;
  readonly selfId: string;
  readonly display: boolean;
  restScene(): void;
  onCreator(id: string): void;
}
export function showInvitation(room: RoomTicket, display: boolean) {
  history.replaceState(null, "", inviteUrl(location.href, room.code, display));
  el<HTMLInputElement>("room-code").value = room.code;
  el<HTMLInputElement>("invite-url").value = inviteUrl(
    location.href,
    room.code,
  );
  el<HTMLAnchorElement>("display-link").href = inviteUrl(
    location.href,
    room.code,
    true,
  );
  el("invitation").hidden = false;
}
export function roomConnection(
  { assignment, party, store }: Session,
  game: CurrentGame,
) {
  const endpoints = createEndpoints(
    {
      basePath: `${import.meta.env.BASE_URL}hookhavok/`,
      apiOrigin: import.meta.env.VITE_API_ORIGIN,
    },
    location.origin,
  );

  function previousRoom(
    roomCode: string | undefined,
    display: boolean,
  ): RoomTicket | undefined {
    if (assignment) return partyRoomSession(assignment);
    if (!roomCode) return;
    return {
      code: roomCode,
      token: sessionToken(store, roomCode, display, memberToken),
    };
  }
  function create() {
    return createRoom(
      endpoints.apiUrl,
      (url, init) =>
        fetch(url, { ...init, signal: AbortSignal.timeout(10000) }),
      "hook-havok",
    );
  }
  function save(room: RoomTicket) {
    saveCreator(store, room.code, room.token);
  }
  function reports(room: RoomTicket) {
    return createResultsHistory({
      fetch: social.reportFetch,
      apiUrl: endpoints.apiUrl,
      gameId: "hook-havok",
      room: { code: room.code, token: room.token },
      signedIn: social.isSignedIn,
      playerId: () => (game.display ? "" : game.selfId),
      now: () => performance.now(),
    });
  }
  function observe(frame: SessionFrame) {
    const confirmed = game.runtime?.confirmedFrame();
    if (party && assignment && game.runtime) {
      game.restScene();
      if (missingKeeper(confirmed, assignment.seats))
        party.error(
          "A keeper missed the start. The host can replay this round.",
        );
      else party.tick(game.runtime, partyResult(confirmed));
    }
    game.resultsHistory?.observe(
      (game.runtime?.historyReceipts() ?? []).flatMap((receipt) => [
        { tick: receipt.tick, result: { ...receipt.result, round: 1 } },
        receipt,
      ]),
      confirmed?.logTick ?? -1,
    );
    observeConfirmedPlay(
      reportPlay,
      frame,
      () => game.runtime?.confirmedFrame(),
      (frame) => ({
        matchId: frame.matchId,
        roundActive:
          frame.stage === "running" && frame.contest.phase === "active",
        roundEnded:
          frame.contest.rules !== "free" && frame.contest.phase === "over",
        active:
          frame.stage === "running" &&
          (frame.contest.phase === "countdown" ||
            frame.contest.phase === "active"),
        ended: frame.contest.rules !== "free" && frame.contest.phase === "over",
        round: frame.round,
        playerCount: frame.seats.filter((seat) => !seat.watcher).length,
        botCount: frame.seats.filter((seat) => seat.bot).length,
        seated: frame.seats.some(
          (seat) => seat.id === game.selfId && !seat.watcher,
        ),
        mode: frame.contest.rules,
      }),
    );
  }
  function connect(
    room: RoomTicket,
    callbacks: Callbacks<View, never, Tuning>,
  ) {
    return new HookRuntime(
      room.code,
      assignment ? partySettings(assignment.pick.preset) : DEFAULT_TUNING,

      callbacks,
      {
        displayOnly: game.display,
        transport: (events) => {
          const connect = (events: TransportEvents) =>
            new PeerTransport(
              room.code,
              room.token,
              {
                ...events,
                welcome(id, creator) {
                  game.onCreator(creator);
                  events.welcome(id, creator);
                },
              },
              {
                apiUrl: endpoints.apiUrl,
                gameId: "hook-havok",
                maxFastBytes: MAX_PACKET_BYTES,
              },
            );
          return party
            ? connect(events)
            : social.transport(room.code, room.token, events, connect);
        },
      },
    );
  }
  return { previousRoom, create, save, reports, observe, connect };
}
