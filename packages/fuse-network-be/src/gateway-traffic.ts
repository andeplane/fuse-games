import {
  RoomError,
  type RoomStore,
  isGrantIdentity,
  sameAttachment,
  type RoomRecord,
  type Member,
  digest,
} from "./room-store.js";
import {
  BUS_FRAME_TTL_MS,
  type RoomBus,
  type RoutedMessage,
} from "./room-bus.js";
import { validSignal } from "./signal.js";
import { readLinkReport } from "fuse-network-protocol";
import {
  type GatewayLimits,
  exceededFrameBudget,
  membershipScale,
  take,
  FLOOD_BURST,
  FLOOD_PER_SECOND,
  TIME_BURST,
  TIME_PER_SECOND,
  NOTICE_INTERVAL_MS,
  type SignallingCounters,
  type Bucket,
} from "./gateway-limits.js";

import type {
  GatewayDependencies,
  GatewaySocket,
  GatewayState,
} from "./gateway.js";
export interface Client extends SignallingCounters {
  releaseCapacity: () => void;
  room: string;
  incarnation: string;
  member: Member;
  socket: GatewaySocket;
  chain: Promise<void>;
  /** `time` frames: each is a database transaction. */
  times: Bucket;
  diagnostics: Bucket;
  /** Spent by each refused frame; running out is what a flood looks like. */
  refusals: Bucket;
  refused: number;
  noticeAt: number;
  closed: boolean;
}

export interface View {
  room: RoomRecord;
  stop: () => void;
  cancelExpiry?: () => void;
  seen: Map<string, number>;
}

export interface GatewayHost {
  readonly clients: ReadonlyMap<string, Client>;
  readonly views: ReadonlyMap<string, View>;
  readonly id: string;
  readonly deps: GatewayDependencies;
  readonly limits: GatewayLimits;
  readonly bus: RoomBus;
  readonly state: GatewayState;
  readonly store: RoomStore;
  observe(code: string, room: RoomRecord): void;
  send(client: Client, message: unknown): void;
  retire(client: Client): void;
  release(client: Client, action: "leave" | "hold"): Promise<void>;
}
/** Process each socket's queue in arrival order. Lifecycle and seat ownership stay with the gateway. */
export class GatewayTraffic {
  constructor(private readonly host: GatewayHost) {}

  /** `socket`: the one the frame arrived on, so a socket whose connection was resumed elsewhere is not heard. */
  receive(
    connectionId: string,
    raw: string,
    socket?: GatewaySocket,
  ): Promise<void> {
    const client = this.host.clients.get(connectionId);
    if (!client || client.closed || (socket && client.socket !== socket))
      return Promise.resolve();
    const bytes = Buffer.byteLength(raw);
    if (bytes > 32_000) {
      client.socket.close(1009, "Message too large");
      return Promise.resolve();
    }
    const now = this.host.deps.now();
    if (exceededFrameBudget(client, { bytes, now })) {
      this.refuse(client, now);
      return Promise.resolve();
    }
    client.pending++;
    client.pendingBytes += bytes;
    const result = client.chain.then(() => this.handle(client, raw, bytes));
    client.chain = result
      .catch((error) => this.interrupt(client, error))
      .finally(() => {
        client.pending--;
        client.pendingBytes -= bytes;
      });
    return client.chain;
  }
  private interrupt(client: Client, error: unknown) {
    this.host.deps.error("message", error);
    client.socket.close(
      error instanceof RoomError && error.status === 404
        ? 4004
        : error instanceof RoomError && error.status === 409
          ? 4001
          : 4000,
      "Room connection interrupted",
    );
    // The room refused the member: the seat goes. Anything else is this service's trouble, not the page's.
    void this.host.release(
      client,
      error instanceof RoomError ? "leave" : "hold",
    );
  }
  /**
   * Every limit drops the frame it refuses and leaves the socket open: a close makes the page reconnect, and a
   * reconnect that cannot resume tears down every link and negotiates the whole mesh again, which is the largest
   * burst there is. Trickle
   * ICE survives a lost candidate; a lost description is offered again by the link's restart policy. The sender is
   * told at most once a second. Only a flood of refused frames ends the connection, and the member it belonged to
   * then reconnects without the negotiation burst.
   */
  private refuse(client: Client, now: number): void {
    client.refused++;
    const scale = membershipScale(this.host.views.get(client.room)?.room);
    if (
      !take(client.refusals, now, {
        burst: FLOOD_BURST * scale,
        perSecond: FLOOD_PER_SECOND * scale,
      })
    ) {
      client.closed = true;
      this.host.limits.flag(
        { room: client.room, member: client.member.id },
        now,
      );
      client.socket.close(1008, "Signalling flood");
      void this.host.release(client, "leave");
      return;
    }
    if (now - client.noticeAt < NOTICE_INTERVAL_MS) return;
    client.noticeAt = now;
    this.host.send(client, {
      type: "notice",
      notice: "signal-throttled",
      dropped: client.refused,
    });
    client.refused = 0;
  }
  private currentRoom(client: Client): RoomRecord | undefined {
    const room = this.host.views.get(client.room)?.room;
    if (!room || room.expiresAt <= this.host.deps.now())
      throw new RoomError(404, "Room expired");
    const seat = room.members[client.member.id];
    // A seat that lapsed or was pruned is not a replacement: the socket closes retryable and the device re-admits,
    // where "replaced" would tell it, wrongly and terminally, that a newer tab holds its seat.
    if (seat && seat.connectionId !== client.member.connectionId)
      throw new RoomError(409, "Connection replaced");
    if (seat && !sameAttachment(seat, client.member)) {
      this.host.retire(client);
      return;
    }
    if (!seat || seat.expiresAt <= this.host.deps.now())
      throw new RoomError(410, "Connection lease expired");
    return room;
  }
  private logReport(
    client: Client,
    room: RoomRecord,
    m: Record<string, unknown>,
  ): void {
    // No database read or bus publication. At most two reports initially, then one every ten seconds.
    if (
      !take(client.diagnostics, this.host.deps.now(), {
        burst: 2,
        perSecond: 0.1,
      })
    )
      return;
    const report = readLinkReport(m);
    if (!report) return;
    const links = report.links.filter(
      (link) =>
        room.members[link.peerId]?.connectionId === link.connectionId &&
        room.members[link.peerId]!.expiresAt > this.host.deps.now() &&
        link.peerId !== client.member.id,
    );
    try {
      this.host.deps.log?.({
        kind: "room-link-report",
        severity: "INFO",
        version: 1,
        roomKey: digest(client.room),
        incarnation: client.incarnation,
        gameId: room.gameId,
        memberId: client.member.id,
        connectionId: client.member.connectionId,
        role: client.member.id === room.hostId ? "host" : "client",
        hidden: report.hidden,
        links,
      });
    } catch {
      // Operational telemetry must not interrupt a room if the log sink fails.
    }
  }
  private acceptHeartbeat(client: Client, m: Record<string, unknown>): boolean {
    if (
      !take(client.times, this.host.deps.now(), {
        burst: TIME_BURST,
        perSecond: TIME_PER_SECOND,
      })
    ) {
      this.refuse(client, this.host.deps.now());
      return false;
    }
    if (
      !(
        (typeof m.id === "string" && m.id.length > 0 && m.id.length <= 64) ||
        (Number.isSafeInteger(m.id) && Number(m.id) >= 0)
      ) ||
      typeof m.sentAt !== "number" ||
      !Number.isFinite(m.sentAt) ||
      m.sentAt < 0
    )
      return false;
    return true;
  }
  private chargeSignal(
    client: Client,
    room: RoomRecord,
    m: Record<string, unknown>,
    to: string,
  ): boolean {
    if (!validSignal(m.data)) return false;
    // Charged before the target is resolved, so a refused frame never costs a database read or a bus publish.
    // A rejoin negotiates every link at once: each target has its own allowance rather than a share of one.
    const now = this.host.deps.now();
    if (
      !this.host.limits.takeSignal(client, room, to, m.targetConnectionId, now)
    ) {
      this.refuse(client, now);
      return false;
    }
    return true;
  }
  private signalFor(
    client: Client,
    current: RoomRecord,
    target: Member | undefined,
    m: Record<string, unknown>,
  ): RoutedMessage | undefined {
    // Any two current members may signal: the gameplay mesh links every pair directly.
    if (
      !target ||
      target.expiresAt <= this.host.deps.now() ||
      (m.targetConnectionId !== undefined &&
        m.targetConnectionId !== target.connectionId) ||
      target.id === client.member.id ||
      current.members[client.member.id]?.connectionId !==
        client.member.connectionId
    )
      return;
    return {
      id: this.host.deps.id(),
      code: client.room,
      incarnation: current.incarnation,
      destination: target.gatewayId,
      from: client.member,
      to: target,
      expiresAt: this.host.deps.now() + BUS_FRAME_TTL_MS,
      wire: {
        type: "signal",
        from: client.member.id,
        connectionId: client.member.connectionId,
        data: m.data,
      },
    };
  }
  private request(client: Client, raw: string) {
    if (
      this.host.state !== "ready" ||
      client.closed ||
      this.host.clients.get(client.member.connectionId) !== client
    )
      return;
    const m = readMessage(raw);
    if (!m) return;
    const room = this.currentRoom(client);
    if (!room) return;
    if (m.type === "link-report") {
      this.logReport(client, room, m);
      return;
    }
    if (m.type === "time") {
      if (this.acceptHeartbeat(client, m))
        return { kind: "time" as const, room, m };
      return;
    }
    if (m.type === "relay") {
      this.host.send(client, {
        type: "error",
        error: "Direct WebRTC connection required; retry the connection",
      });
      return;
    }
    const to = m.to;
    if (m.type !== "signal" || typeof to !== "string") return;
    if (!this.chargeSignal(client, room, m, to)) return;
    return { kind: "signal" as const, room, m, to };
  }
  private async handle(
    client: Client,
    raw: string,
    bytes: number,
  ): Promise<void> {
    const request = this.request(client, raw);
    if (!request) return;
    const { room, m } = request;
    if (request.kind === "time") {
      // The watched view lets the store answer without a transaction while nothing is due for renewal.
      const current = await this.host.store.time(
        client.room,
        client.member,
        isGrantIdentity(m.renew) ? m.renew : undefined,
        room,
      );
      if (!this.observeForClient(client, current)) return;
      this.sendTime(client, current, m);
      return;
    }
    const { to } = request;
    const member = (from: RoomRecord): Member | undefined =>
      Object.hasOwn(from.members, to) ? from.members[to] : undefined;
    let current = room,
      target = member(current);
    // Only a connection transition needs an authoritative metadata refresh; no database read per input.
    if (
      !target ||
      (m.targetConnectionId !== undefined &&
        target.connectionId !== m.targetConnectionId)
    ) {
      current = await this.host.store.get(client.room);
      if (!this.observeForClient(client, current)) return;
      target = member(current);
    }
    const routed = this.signalFor(client, current, target, m);
    if (!routed) return;
    if (routed.destination === this.host.id) await this.route(routed, false);
    else if (
      this.host.limits.takePublish({
        code: client.room,
        destination: routed.destination,
        bytes,
        now: this.host.deps.now(),
        scale: membershipScale(current),
      })
    )
      await this.host.bus.publish(routed);
    else this.refuse(client, this.host.deps.now());
  }
  private sendTime(
    client: Client,
    current: RoomRecord,
    m: Record<string, unknown>,
  ) {
    this.host.send(client, {
      type: "time",
      id: m.id,
      sentAt: m.sentAt,
      serviceTime: this.host.deps.now(),
      grant: current.grant,
    });
  }
  /** A read may update a view only while the same connection and room incarnation still own it. */
  private observeForClient(
    client: Client,
    room: RoomRecord,
    routed?: Pick<RoutedMessage, "code" | "incarnation" | "to">,
  ): boolean {
    const code = routed ? routed.code : client.room;
    const incarnation = routed ? routed.incarnation : client.incarnation;
    const connectionId = routed
      ? routed.to.connectionId
      : client.member.connectionId;
    if (
      this.host.clients.get(connectionId) !== client ||
      this.host.views.get(code)?.room.incarnation !== incarnation ||
      room.incarnation !== incarnation
    )
      return false;
    this.host.observe(code, room);
    return true;
  }

  async route(message: RoutedMessage, busOrigin: boolean): Promise<void> {
    const client = this.recipient(message);
    if (!client) return;
    let room = this.host.views.get(message.code)?.room;
    if (
      !room ||
      room.expiresAt <= this.host.deps.now() ||
      room.incarnation !== message.incarnation
    )
      return;
    if (
      room.members[message.from.id]?.connectionId !== message.from.connectionId
    ) {
      room = await this.host.store.get(message.code);
      if (!this.observeForClient(client, room, message)) return;
    }
    if (!this.currentRoute(message, room)) return;
    if (busOrigin && !this.rememberMessage(message, room)) return;
    // observe above sends peer connection replacement before this source's first frame.
    this.host.send(client, message.wire);
  }
  private recipient(message: RoutedMessage): Client | undefined {
    if (
      this.host.state !== "ready" ||
      message.destination !== this.host.id ||
      message.expiresAt <= this.host.deps.now()
    )
      return;
    const client = this.host.clients.get(message.to.connectionId);
    if (
      !client ||
      client.room !== message.code ||
      client.member.id !== message.to.id
    )
      return;
    return client;
  }
  private currentRoute(message: RoutedMessage, room: RoomRecord): boolean {
    return !(
      room.expiresAt <= this.host.deps.now() ||
      room.incarnation !== message.incarnation ||
      room.members[message.from.id]?.connectionId !==
        message.from.connectionId ||
      room.members[message.to.id]?.connectionId !== message.to.connectionId ||
      message.from.id === message.to.id
    );
  }
  private rememberMessage(message: RoutedMessage, room: RoomRecord): boolean {
    // Each live room owns a bounded dedupe window. One abusive room cannot
    // consume another room's capacity or fail the gateway. Local delivery never retries.
    const seen = this.host.views.get(message.code)!.seen;
    for (const [id, expires] of seen)
      if (expires <= this.host.deps.now()) seen.delete(id);
    if (seen.has(message.id) || seen.size >= 512 * membershipScale(room))
      return false;
    seen.set(
      message.id,
      Math.min(message.expiresAt, this.host.deps.now() + BUS_FRAME_TTL_MS),
    );
    return true;
  }
}
function readMessage(raw: string): Record<string, unknown> | undefined {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return;
  return data as Record<string, unknown>;
}
