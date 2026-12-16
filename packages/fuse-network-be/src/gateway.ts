import { RoomError, RoomStore } from "./room-store.js";
import type { RoomBus, RoutedMessage } from "./room-bus.js";
import { GatewayLimits, GatewayCapacity } from "./gateway-limits.js";
import { GatewayTraffic, type Client, type View } from "./gateway-traffic.js";
import { GatewayViews } from "./gateway-views.js";
import {
  type Admission,
  type IncomingSocket,
  makeClient,
  welcome,
} from "./gateway-membership.js";

export interface GatewaySocket {
  send(raw: string): void;
  close(code: number, reason: string): void;
  bufferedAmount: number;
}
export interface GatewayDependencies {
  now: () => number;
  id: () => string;
  error: (kind: string, error: unknown) => void;
  log?: (entry: Record<string, unknown>) => void;
  schedule?: (callback: () => void, delayMs: number) => () => void;
}
/** Reserve one long-lived request slot. Call the returned function when the poll ends. */
export type ReservePartyPoll = () => (() => void) | undefined;
/** What `disconnect` does with the member's seat. */
export interface DisconnectOptions {
  /** Only this socket's client; another socket has since resumed the connection otherwise. */
  socket?: GatewaySocket;
  /**
   * The socket dropped without a goodbye: keep the seat for the page to resume (`RoomStore.detach`) instead of
   * freeing it, so the other members hear nothing unless the page stays away.
   */
  hold?: boolean;
}
export type GatewayState =
  "idle" | "starting" | "ready" | "draining" | "failed";
/** Local sockets only; Firestore owns membership and the addressed bus reaches other processes. */
export class RoomGateway {
  private clients = new Map<string, Client>();
  private readonly slots = new GatewayCapacity();
  private readonly limits: GatewayLimits;
  private readonly traffic: GatewayTraffic;
  private readonly subscriptions: GatewayViews;
  private views = new Map<string, View>();
  private lifecycle: Promise<void> = Promise.resolve();
  private stateValue: GatewayState = "idle";
  private rooms = new Map<string, Promise<void>>();
  private activeOperations = 0;
  private busGeneration = 0;
  private stopping = false;
  constructor(
    readonly id: string,
    readonly store: RoomStore,
    private bus: RoomBus,
    private deps: GatewayDependencies,
  ) {
    this.limits = new GatewayLimits(deps);
    const gateway = this;
    const connections = {
      clients: this.clients,
      deps,
      store,
      send: (client: Client, message: unknown) => this.send(client, message),
      retire: (client: Client) => this.retire(client),
      release: (client: Client, action: "leave" | "hold") =>
        this.release(client, action),
    };
    this.subscriptions = new GatewayViews(
      { ...connections, fail: (kind, error) => this.fail(kind, error) },
      this.views,
    );
    this.traffic = new GatewayTraffic({
      ...connections,
      views: this.views,
      id,
      limits: this.limits,
      bus,
      get state() {
        return gateway.stateValue;
      },
      observe: (code, room) => this.subscriptions.observe(code, room),
    });
  }
  get state(): GatewayState {
    return this.stateValue;
  }
  get connections(): number {
    return this.clients.size;
  }
  readonly reservePartyPoll: ReservePartyPoll = () => {
    if (this.stopping) return;
    return this.slots.reservePartyPoll();
  };
  get capacity() {
    return this.slots.measure(this.connections);
  }
  /** Rate-limiter entries held right now: signalling buckets of every connection, publish buckets, flood flags. */
  get limiterEntries(): number {
    let entries = this.limits.entries;
    for (const client of this.clients.values()) entries += client.signals.size;
    return entries;
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.lifecycle.then(operation, operation);
    this.lifecycle = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  /** Only bus start/stop is global; database latency in one room cannot queue another. */
  private inRoom<T>(code: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.rooms.get(code) ?? Promise.resolve();
    const result = previous.then(async () => {
      this.activeOperations++;
      try {
        return await operation();
      } finally {
        this.activeOperations--;
        await this.serial(async () => {
          if (
            this.activeOperations === 0 &&
            this.clients.size === 0 &&
            this.stateValue !== "idle"
          )
            await this.drain();
        });
      }
    });
    const settled = result.then(
      () => {},
      () => {},
    );
    this.rooms.set(code, settled);
    void settled.then(() => {
      if (this.rooms.get(code) === settled) this.rooms.delete(code);
    });
    return result;
  }
  /**
   * `gameId` is the game the member's page plays; absent means `LEGACY_GAME_ID` (see `RoomStore.admit`). `resume`
   * is the connection id the page held before its socket dropped: while the seat is still held under it, the page
   * is welcomed back as that connection and no other member is told.
   */
  async connect(
    code: string,
    token: string,
    socket: GatewaySocket,
    gameId?: string,
    resume?: string,
    address = "unknown",
    untilClosed?: Promise<void>,
  ): Promise<string> {
    if (this.stopping) throw new RoomError(503, "Service restarting");
    const releaseCapacity = this.slots.reserveSocket(address, untilClosed);
    try {
      return await this.inRoom(code, () =>
        this.admitSocket({
          code,
          token,
          socket,
          gameId,
          resume,
          releaseCapacity,
        }),
      );
    } catch (error) {
      releaseCapacity();
      throw error;
    }
  }
  private async startBus() {
    if (this.stateValue === "failed") await this.drain();
    if (this.stateValue !== "ready") {
      this.stateValue = "starting";
      try {
        await this.bus.start(
          (message) => this.deliver(message),
          (error) => this.fail("bus", error),
        );
        this.stateValue = "ready";
      } catch (error) {
        this.stateValue = "failed";
        throw error;
      }
    }
    return this.busGeneration;
  }
  private async admitSocket(incoming: IncomingSocket) {
    const { code, token, gameId, resume } = incoming;
    const generation = await this.serial(() => this.startBus());
    const priorIncarnation = this.views.get(code)?.room.incarnation;
    const admission = await this.store.admit(
      code,
      token,
      this.id,
      gameId,
      resume,
    );
    if (generation !== this.busGeneration || this.stateValue !== "ready") {
      // A resumed seat is handed back as it was found: held, for the page's next attempt.
      if (admission.resumed) await this.store.detach(code, admission.member);
      else await this.store.leave(code, admission.member);
      throw new RoomError(503, "Room relay restarting");
    }
    this.subscriptions.checkIncarnation(code, priorIncarnation, admission);
    return this.attach(incoming, admission);
  }

  private attach(incoming: IncomingSocket, admission: Admission) {
    const { room, member } = admission;
    const client = makeClient(this.deps, this.limits, incoming, admission);
    // The socket this page resumed from, when this instance still thought it open: it is the page's past.
    const stale = this.clients.get(member.connectionId);
    if (stale) {
      stale.releaseCapacity();
      this.retire(stale);
    }
    this.clients.set(member.connectionId, client);
    this.send(client, welcome(this.deps, admission));
    this.subscriptions.followRoom(client, room);
    return member.connectionId;
  }

  /** `socket`: the one the frame arrived on, so a socket whose connection was resumed elsewhere is not heard. */
  receive(
    connectionId: string,
    raw: string,
    socket?: GatewaySocket,
  ): Promise<void> {
    return this.traffic.receive(connectionId, raw, socket);
  }

  async deliver(message: RoutedMessage): Promise<void> {
    return this.traffic.route(message, true);
  }

  /** The socket of `connectionId` is gone. Its seat is freed, or held for the page to resume (`DisconnectOptions.hold`). */
  async disconnect(
    connectionId: string,
    options: DisconnectOptions = {},
  ): Promise<void> {
    const client = this.clients.get(connectionId);
    if (!client || (options.socket && client.socket !== options.socket)) return;
    return this.release(client, options.hold ? "hold" : "leave");
  }
  /**
   * A socket whose connection a newer socket resumed, here or on another instance. The seat is the newer socket's
   * now, so nothing is written; the page dropped this socket before it opened the next, so the close reaches no one.
   */
  private retire(client: Client): void {
    // The watch and the admission that resumed it can both find the old socket; it is closed once.
    if (!client.closed) {
      client.closed = true;
      client.socket.close(4000, "Resumed on another socket");
    }
    void this.release(client, "forget");
  }
  /** Stops serving `client`, and frees its seat (`leave`), keeps it for a resume (`hold`) or leaves the room record alone (`forget`). */
  private release(
    client: Client,
    seat: "leave" | "hold" | "forget",
  ): Promise<void> {
    const connectionId = client.member.connectionId;
    return this.inRoom(client.room, async () => {
      // The same connection id may by now belong to the socket that resumed it.
      if (this.clients.get(connectionId) !== client) return;
      this.clients.delete(connectionId);
      client.releaseCapacity();
      try {
        if (seat === "leave")
          await this.store.leave(client.room, client.member);
        else if (seat === "hold")
          await this.store.detach(client.room, client.member);
      } catch (error) {
        this.deps.error(seat, error);
      }
      if (![...this.clients.values()].some((c) => c.room === client.room)) {
        this.views.get(client.room)?.stop();
        this.views.get(client.room)?.cancelExpiry?.();
        this.views.delete(client.room);
      }
    });
  }
  private send(client: Client, message: unknown): void {
    if (client.socket.bufferedAmount > 256_000) {
      client.socket.close(1013, "Slow connection — reconnect");
      void this.release(client, "hold");
      return;
    }
    try {
      client.socket.send(JSON.stringify(message));
    } catch (error) {
      this.deps.error("socket-send", error);
      void this.release(client, "hold");
    }
  }
  private fail(kind: string, error: Error): void {
    this.stateValue = "failed";
    this.busGeneration++;
    this.deps.error(kind, error);
    // The pages come straight back, to this instance or another, and resume: their seats are held, not freed.
    for (const client of this.clients.values()) {
      client.socket.close(1012, "Room relay restarting");
      void this.release(client, "hold");
    }
  }
  private async drain(): Promise<void> {
    this.stateValue = "draining";
    try {
      await this.bus.stop();
    } catch (error) {
      this.deps.error("bus-stop", error);
    }
    for (const view of this.views.values()) view.seen.clear();
    this.stateValue = "idle";
  }
  async stop(): Promise<void> {
    this.stopping = true;
    await Promise.all(this.rooms.values());
    // Cloud Run stops an instance on every deploy and scale-in. Each page reconnects to another instance within a
    // second or two and resumes its seat there, so the seats are held and the mesh never notices the restart.
    const clients = [...this.clients.values()];
    for (const client of clients)
      client.socket.close(1001, "Service restarting");
    await Promise.all(clients.map((client) => this.release(client, "hold")));
    await this.serial(async () => {
      if (this.stateValue !== "idle") await this.drain();
    });
  }
}
