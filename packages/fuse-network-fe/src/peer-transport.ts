import { ROOM_ENDED_TEXT, handleRoomSocketClose } from "./room-socket-close.js";
import {
  AuthorityClock,
  CLOSE_AUTHORITY_REPLACED,
  ROOM_PROTOCOL_VERSION,
  isAuthorityGrant,
  type AuthorityGrant,
} from "fuse-network-protocol";
import { ICE_FETCH_TIMEOUT_MS, IceConfig } from "./ice-config.js";
import { fetchIceServers, openRoomSocket } from "./room-api.js";
import { ReconnectBackoff } from "./reconnect-backoff.js";
import { PeerMesh } from "./peer-mesh.js";
import {
  browserTransportDependencies,
  initiator,
  SOCKET_OPEN,
  type RoomServiceSocket,
  type TransportDependencies,
} from "./peer-session.js";
export {
  browserTransportDependencies,
  type RoomServiceSocket,
  type TransportDependencies,
} from "./peer-session.js";
export { FAST_BUFFER_LIMIT } from "./peer-channels.js";
import type { RoomTransport, TransportEvents } from "./transport.js";
export type TransportCallbacks = TransportEvents;
/** One datagram under the 1,280-byte IPv6 minimum MTU with DTLS/SCTP headers to spare. */
export const DEFAULT_MAX_FAST_BYTES = 1100;
/** Player-facing wording the transport emits; a game overrides what should speak its own language. */
export interface TransportCopy {
  linking: string;
  /** Shown once the room socket is back after a drop and every link the page had is still its own. */
  resumed: string;
  protocolChanged: string;
  roomEnded: string;
  /** Shown when the room has no free place. A game that sets it names its own roster; otherwise the service's reason is shown. */
  roomFull: string;
  hostAbsent: string;
}
export const DEFAULT_TRANSPORT_COPY: TransportCopy = {
  linking: "Connected · linking peers",
  resumed: "Reconnected",
  protocolChanged: "Room protocol changed — reload this page",
  roomEnded: ROOM_ENDED_TEXT,
  roomFull: "Room full",
  hostAbsent: "the host is not in the room yet",
};
/** Optional application-owned media on the same peer connections; no game dependency. */
export interface PeerTransportExtension {
  attach(id: string, pc: RTCPeerConnection, offerer: boolean): void;
  answer(id: string): void;
  drop(id: string): void;
  reset(): void;
  close(): void;
  /** Validate and consume a connection-scoped direct message. False passes it to the application. */
  receive(id: string, data: unknown): boolean;
  /** Small status message sent on channel open and once per visible second. */
  status(): unknown;
}
export interface PeerTransportOptions {
  /** Resolves a room service path (`/api/rooms/…`) to an absolute URL; see `createEndpoints`. */
  apiUrl: (path: string) => string;
  /** The game this page plays, sent when the room socket authenticates. Absent means `LEGACY_GAME_ID`. */
  gameId?: string;
  /** Largest `sendFast` payload, sent or accepted. */
  maxFastBytes?: number;
  copy?: Partial<TransportCopy>;
  /** Jitter source for the room socket's reconnect backoff, in [0, 1). Defaults to `Math.random`. */
  random?: () => number;
  extension?: PeerTransportExtension;
  /** The browser surfaces the transport uses. Defaults to the real globals; tests pass typed fakes. */
  dependencies?: TransportDependencies;
}

interface RoomWelcome {
  id: string;
  protocol: unknown;
  connectionId: string;
  hostId: string;
  peers: { id: string; connectionId: string }[];
  grant?: unknown;
}
interface RoomTime {
  id: number;
  sentAt: number;
  serviceTime: number;
  grant?: unknown;
}
interface RoomPeerUpdate {
  id: string;
  connectionId: string;
  online: boolean;
}
/**
 * Full mesh over WebRTC: one RTCPeerConnection per member pair, negotiated through the room service. The member with
 * the lexicographically smaller id initiates the offer and any ICE restart. Each link carries a reliable ordered
 * `game` channel (JSON envelopes) and an unordered, unreliable `input` channel (binary per-tick packets).
 */
export class PeerTransport implements RoomTransport {
  id = "";
  hostId = "";
  connectionId = "";
  sentBytes = 0;
  grant?: AuthorityGrant;
  private authorityClock = new AuthorityClock(() => this.deps.now());
  private connections = new Map<string, string>();
  private probes = new Map<number, number>();
  private nextProbe = 0;
  private cancelTime?: () => void;
  private cancelHealth?: () => void;
  private cancelVisibility?: () => void;
  private readonly visibility = () => {
    this.authorityClock.invalidate();
    if (!this.deps.hidden()) this.sampleTime();
  };
  private acceptGrant(raw: unknown): void {
    if (!isAuthorityGrant(raw)) return;
    const previous = this.grant;
    if (
      previous &&
      previous.incarnation === raw.incarnation &&
      (raw.epoch < previous.epoch ||
        (raw.epoch === previous.epoch && raw.expiresAt < previous.expiresAt))
    )
      return;
    this.grant = raw;
  }
  /** Service time keeps the room alive and, for the creator, renews the lease that resolves duplicate creator tabs. */
  private sampleTime(renew = true): void {
    if (this.stopped || this.socket?.readyState !== SOCKET_OPEN) return;
    const id = ++this.nextProbe,
      sentAt = this.deps.now();
    this.probes.set(id, sentAt);
    for (const [key, at] of this.probes)
      if (sentAt - at > 4000) this.probes.delete(key);
    try {
      this.socket.send(
        JSON.stringify({
          type: "time",
          id,
          sentAt,
          ...(renew && this.id === this.hostId && this.grant
            ? { renew: this.grant }
            : {}),
        }),
      );
    } catch {
      // Best effort. The readyState check above and this send run in one synchronous turn, so a throw
      // is not a close racing the send: it is the WebSocket implementation refusing the frame, or the
      // message failing to serialise. Either way the probe expires above and the next sample, or the
      // reconnect, takes over.
    }
  }
  private socket?: RoomServiceSocket;
  private stopped = false;
  private cancelRetry?: () => void;
  private readonly backoff: ReconnectBackoff;
  private ice = new IceConfig();
  private readonly apiUrl: (path: string) => string;
  private readonly gameId: string | undefined;
  private readonly copy: TransportCopy;
  /** The game's own wording for a full room, when it gave one. */
  private readonly ownRoomFull: string | undefined;
  private readonly extension?: PeerTransportExtension;
  private readonly mesh: PeerMesh;
  private readonly deps: TransportDependencies;
  constructor(
    readonly code: string,
    readonly token: string,
    private callbacks: TransportCallbacks,
    options: PeerTransportOptions,
  ) {
    this.deps = options.dependencies ?? browserTransportDependencies();
    this.extension = options.extension;
    this.apiUrl = options.apiUrl;
    this.gameId = options.gameId;
    const maxFastBytes = options.maxFastBytes ?? DEFAULT_MAX_FAST_BYTES;
    this.copy = { ...DEFAULT_TRANSPORT_COPY, ...options.copy };
    this.ownRoomFull = options.copy?.roomFull;
    this.backoff = new ReconnectBackoff(options.random ?? Math.random);
    const page = this;
    this.mesh = new PeerMesh({
      local: this,
      get socket() {
        return page.socket;
      },
      get stopped() {
        return page.stopped;
      },
      connections: this.connections,
      deps: this.deps,
      ice: this.ice,
      maxFastBytes,
      extension: this.extension,
      callbacks: this.callbacks,
      copy: this.copy,
    });
  }

  connect(): void {
    this.authorityClock.invalidate();
    if (!this.cancelHealth)
      this.cancelHealth = this.deps.schedule(() => this.mesh.checkLinks(), 200);
    if (!this.cancelTime) {
      this.cancelTime = this.deps.schedule(() => this.sampleTime(), 2000);
      this.cancelVisibility = this.deps.onVisibilityChange(this.visibility);
    }
    const ws = openRoomSocket(
      this.apiUrl,
      this.code,
      this.token,
      (url) => this.deps.socket(url),
      this.gameId,
      this.resumable(),
    );
    this.socket = ws;
    ws.onmessage = (event) => this.roomMessage(ws, event);
    ws.onclose = (event) => this.roomClosed(ws, event);
    ws.onerror = () => ws.close();
  }
  private async roomMessage(
    ws: RoomServiceSocket,
    event: MessageEvent,
  ): Promise<void> {
    if (ws !== this.socket) return;
    try {
      const message = JSON.parse(event.data);
      switch (message.type) {
        case "welcome":
          await this.onRoomWelcome(ws, message);
          break;
        case "time":
          this.onRoomTime(ws, message);
          break;
        case "authority":
          this.acceptGrant(message.grant);
          this.sampleTime(false);
          break;
        case "peer":
          await this.onRoomPeer(message);
          break;
        case "signal":
          if (this.connections.get(message.from) === message.connectionId)
            await this.mesh.signal(message.from, message.data);
          break;
      }
    } catch (error) {
      this.callbacks.status(
        `Connection recovery: ${error instanceof Error ? error.message : "invalid frame"}`,
      );
    }
  }
  private roomClosed(ws: RoomServiceSocket, event: CloseEvent): void {
    if (ws !== this.socket) return;
    handleRoomSocketClose(event.code, {
      stopped: () => this.stopped,
      stop: () => this.close(),
      revoked: () => this.callbacks.revoked(),
      ended: () => this.callbacks.ended(),
      status: this.callbacks.status,
      terminated: () => this.terminate(this.copy.roomEnded),
      // A game that names its own roster says so; otherwise the service's reason, shown as text and never parsed.
      full: () =>
        this.terminate(
          this.ownRoomFull ?? (event.reason || this.copy.roomFull),
        ),
      // A refusal before the upgrade (HTTP 429) reads as a plain drop here; it backs off like one.
      retry: (refused) => {
        this.cancelRetry = this.deps.delay(
          () => this.connect(),
          this.backoff.next(refused),
        );
      },
    });
  }
  private async onRoomWelcome(
    ws: RoomServiceSocket,
    message: RoomWelcome,
  ): Promise<void> {
    if (
      message.protocol !== ROOM_PROTOCOL_VERSION ||
      typeof message.connectionId !== "string"
    ) {
      this.terminate(this.copy.protocolChanged);
      this.close();
      return;
    }
    this.backoff.reset();
    this.mesh.reports.reset();
    if (
      this.connectionId !== "" &&
      message.connectionId === this.connectionId &&
      message.id === this.id
    ) {
      await this.resume(ws, message);
      return;
    }
    this.mesh.channels.reset();
    // Peers that left while our socket was down never produce a peer-offline message; reconcile against the roster first.
    const roster = new Set<string>(message.peers.map((peer) => peer.id));
    for (const id of this.connections.keys())
      if (!roster.has(id)) this.callbacks.peer(id, false);
    this.extension?.reset();
    this.mesh.reset();
    this.connections.clear();
    this.id = message.id;
    this.hostId = message.hostId;
    this.connectionId = message.connectionId;
    for (const peer of message.peers)
      this.connections.set(peer.id, peer.connectionId);
    this.acceptGrant(message.grant);
    this.sampleTime();
    // Offers and signals can arrive during this fetch; link() awaits the ICE config so no peer connection is built without STUN (#27).
    await this.ice.load(
      (signal) =>
        fetchIceServers(
          this.apiUrl,
          this.code,
          this.token,
          signal,
          this.deps.fetcher,
        ),
      AbortSignal.timeout(ICE_FETCH_TIMEOUT_MS),
    );
    if (ws !== this.socket) return;
    this.callbacks.status(this.copy.linking);
    this.callbacks.welcome(this.id, this.hostId);
    for (const id of this.connections.keys()) {
      this.callbacks.peer(id, true);
      if (initiator(this, id)) await this.mesh.offer(id);
    }
  }
  private onRoomTime(ws: RoomServiceSocket, message: RoomTime): void {
    const sent = this.probes.get(message.id);
    if (sent === undefined || sent !== message.sentAt) return;
    this.probes.delete(message.id);
    this.acceptGrant(message.grant);
    this.authorityClock.synchronize({ sent, service: message.serviceTime });
    if (
      this.id === this.hostId &&
      this.grant &&
      this.grant.holder !== this.connectionId &&
      this.authorityClock.permits(this.grant)
    ) {
      ws.close(CLOSE_AUTHORITY_REPLACED, "Authority held elsewhere");
      return;
    }
  }
  private async onRoomPeer(message: RoomPeerUpdate): Promise<void> {
    if (typeof message.connectionId !== "string") return;
    if (message.online) {
      const previous = this.connections.get(message.id);
      this.connections.set(message.id, message.connectionId);
      if (previous !== message.connectionId) {
        this.mesh.drop(message.id);
      }
      this.callbacks.peer(message.id, true);
      if (initiator(this, message.id)) await this.mesh.offer(message.id);
    } else if (this.connections.get(message.id) === message.connectionId) {
      // The service is the membership authority: the connection is retired even if the RTC channel still reads "open".
      this.mesh.drop(message.id);
      this.connections.delete(message.id);
      this.callbacks.peer(message.id, false);
    }
  }
  /**
   * The connection to ask the service for again, if any: it keeps the seat for a while after a socket drops. A socket
   * cut on its own (the platform's hourly cut, a stopped instance) leaves the links carrying, and those are what a
   * resume keeps. When this page has links and none is carrying, the network path went with the socket (a phone that
   * changed networks, a page back from suspension): a new connection, which every peer rebuilds its link to at once,
   * recovers sooner than waiting out each dead link's restart policy, so that is what the page asks for, as before.
   */
  private resumable(): string | undefined {
    if (this.connectionId === "") return undefined;
    if (this.mesh.allDown()) return undefined;
    return this.connectionId;
  }
  /** Preserve links whose members still have the same connection after a socket drop. */
  private async resume(
    ws: RoomServiceSocket,
    message: RoomWelcome,
  ): Promise<void> {
    const roster = new Map<string, string>();
    for (const peer of message.peers) roster.set(peer.id, peer.connectionId);
    // Members that left or reloaded while the socket was down produced no `peer` frame this page could hear.
    for (const [id, connectionId] of [...this.connections]) {
      if (roster.get(id) === connectionId) continue;
      this.mesh.drop(id);
      this.connections.delete(id);
      this.mesh.channels.forget(id);
      if (!roster.has(id)) this.callbacks.peer(id, false);
    }
    this.hostId = message.hostId;
    this.acceptGrant(message.grant);
    this.sampleTime();
    this.callbacks.status(this.copy.resumed);
    for (const [id, connectionId] of roster) {
      if (ws !== this.socket) return;
      if (!this.connections.has(id)) {
        this.connections.set(id, connectionId);
        this.callbacks.peer(id, true);
      }
      // A link that has its channels is left alone, and a member with no link yet is offered one now. A link the drop
      // caught half negotiated lost the frames sent meanwhile; the restart policy offers it again (`checkLinks`).
      if (initiator(this, id)) await this.mesh.offer(id);
    }
  }
  /** Terminal for this page: report it as a notice the room runtime keeps on screen over recurring status. */
  private terminate(status: string): void {
    this.callbacks.terminated(status);
  }
  /** A page that leaves on purpose (`farewell`) says goodbye on every direct link first (#143): the peer drains its gate on the bye instead of
   *  probing a channel WebKit still reports open after our side is gone, and the connections close a moment later so the bye can leave the
   *  send queue. A close forced by the room socket (4004/4001) sends nothing: every member already has that close, and a send then could be
   *  the very one that lands on a dead transport. */
  close(farewell = false): void {
    const grace = farewell && !this.stopped && this.mesh.farewell();
    this.extension?.close();
    this.stopped = true;
    this.mesh.channels.cancelDeferred();
    this.authorityClock.invalidate();
    // The handles are kept, not cleared: as before, a `connect()` after a `close()` does not start a second pair of
    // intervals. Cancelling twice is as harmless as the `clearInterval` pair it replaces.
    this.cancelTime?.();
    this.cancelHealth?.();
    this.cancelVisibility?.();
    this.cancelRetry?.();
    this.socket?.close();
    this.mesh.close(grace);
  }

  send(id: string, data: unknown, bufferLimit?: number): boolean {
    return this.mesh.channels.send(id, data, bufferLimit);
  }
  sendFast(id: string, bytes: Uint8Array): boolean {
    return this.mesh.channels.sendFast(id, bytes);
  }
  linked(id: string): boolean {
    return this.mesh.channels.linked(id);
  }
  explain(id: string): string {
    return this.mesh.reports.explain(id);
  }
  diagnostics() {
    return this.mesh.reports.diagnostics();
  }
  stats() {
    return this.mesh.reports.stats();
  }
}
