import { ROOM_PROTOCOL_VERSION } from "fuse-network-protocol";
import type { RoomStore, RoomRecord } from "./room-store.js";
import {
  type GatewayLimits,
  membershipScale,
  FLOOD_BURST,
  TIME_BURST,
} from "./gateway-limits.js";
import type { Client } from "./gateway-traffic.js";
import type { GatewayDependencies, GatewaySocket } from "./gateway.js";
export type Admission = Awaited<ReturnType<RoomStore["admit"]>>;
export interface IncomingSocket {
  code: string;
  token: string;
  socket: GatewaySocket;
  gameId?: string;
  resume?: string;
  releaseCapacity: () => void;
}

export function makeClient(
  deps: GatewayDependencies,
  limits: GatewayLimits,
  incoming: IncomingSocket,
  { room, member }: Admission,
): Client {
  const { code, releaseCapacity, socket } = incoming;
  return {
    releaseCapacity,
    room: code,
    incarnation: room.incarnation,
    member,
    socket,
    window: deps.now(),
    count: 0,
    bytes: 0,
    chain: Promise.resolve(),
    pending: 0,
    pendingBytes: 0,
    signals: new Map(),
    times: { tokens: TIME_BURST, at: deps.now() },
    diagnostics: { tokens: 2, at: deps.now() },
    refusals: {
      tokens: FLOOD_BURST * membershipScale(room),
      at: deps.now(),
    },
    refused: 0,
    noticeAt: -Infinity,
    flagged: limits.flagged({ room: code, member: member.id }),
    closed: false,
  };
}
export function welcome(deps: GatewayDependencies, admission: Admission) {
  const { room, member } = admission;
  return {
    type: "welcome",
    protocol: ROOM_PROTOCOL_VERSION,
    id: member.id,
    hostId: room.hostId,
    connectionId: member.connectionId,
    resumed: admission.resumed,
    peers: Object.values(room.members)
      .filter(
        (p) =>
          p.connectionId !== member.connectionId && p.expiresAt > deps.now(),
      )
      .map((p) => ({ id: p.id, connectionId: p.connectionId })),
    grant: room.grant,
  };
}
export function closeReplaced(
  deps: GatewayDependencies,
  client: Client,
  room: RoomRecord | undefined,
) {
  const ended = !room || room.expiresAt <= deps.now(),
    // Pruned by another admission after its lease lapsed: retryable, unlike a seat taken by a newer connection.
    lapsed =
      !ended &&
      room.incarnation === client.incarnation &&
      !room.members[client.member.id];
  client.socket.close(
    ended ? 4004 : lapsed ? 4000 : 4001,
    ended
      ? "Room ended or expired"
      : lapsed
        ? "Connection lease expired"
        : "Reconnected elsewhere",
  );
}
export function notifyPeers(
  send: (message: unknown) => void,
  client: Client,
  previous: RoomRecord,
  room: RoomRecord,
) {
  for (const old of Object.values(previous.members))
    if (old.id !== client.member.id && !room.members[old.id])
      send({
        type: "peer",
        id: old.id,
        connectionId: old.connectionId,
        online: false,
      });
  for (const next of Object.values(room.members))
    if (
      next.id !== client.member.id &&
      previous.members[next.id]?.connectionId !== next.connectionId
    )
      send({
        type: "peer",
        id: next.id,
        connectionId: next.connectionId,
        online: true,
      });
  if (JSON.stringify(previous.grant) !== JSON.stringify(room.grant))
    send({ type: "authority", grant: room.grant });
}
