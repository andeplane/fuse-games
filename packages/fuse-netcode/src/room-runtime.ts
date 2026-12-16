import { StatusNotices } from "./status-notices.js";
import { TickClock } from "./clock.js";
import { logTiming, type LogTiming } from "./timing.js";
import {
  World,
  type Frame,
  type WindowTime,
  type WorldEvent,
  type WorldReceive,
} from "./rollback.js";
import { StreamLog } from "./stream.js";
import {
  decodePacket,
  encodeNack,
  encodePacketTrimmed,
  roomHash,
  wrapDelta,
  wrapMs,
  type Nack,
  type Packet,
} from "./packet.js";
import {
  SnapshotAssembler,
  decodeSnapshot,
  encodeSnapshot,
  restoreStreams,
  type DecodedSnapshot,
  type SnapshotStream,
} from "./snapshot.js";
import {
  ACTION,
  BOT,
  JOIN,
  LEAVE,
  PRESENCE,
  ROOM_ACTIONS,
  SETTINGS,
  SPECTATOR,
  actingCreator,
  roomManager,
  successionOrder,
  type ManagementEntry,
  type RoomAction,
} from "./management.js";
import type {
  LogEntry,
  RollbackGame,
  RoomClock,
  RuntimeText,
  Seat,
} from "./game.js";
import { uuid } from "./uuid.js";
import { Membership, rulesAge, type Member } from "./membership.js";
import { WorldSync } from "./world-sync.js";
import { InputRecorder } from "./input-recorder.js";
import {
  CREATOR_SILENCE_MS,
  DISCONNECT_MS,
  RoomManager,
} from "./room-manager.js";
import type { RoomTransport, TransportEvents } from "fuse-network-fe";

/** The room commands every game has; a game adds its own input commands in a subclass. */
export type RoomCommand<Settings = unknown, Avatar extends string = string> =
  | { type: "join"; name: string; avatarId?: Avatar; slot?: number }
  /** Take a place in the watching list instead of a seat: no inputs, no slot, no score. */
  | { type: "spectate"; name: string }
  | { type: "action"; action: RoomAction }
  | { type: "settings"; settings: Settings }
  | { type: "bot"; action: "add" | "remove"; id?: string; slot?: number }
  /** Remove a human player or a watcher: the manager's escape hatch for an absent friend, between rounds like AI removal. */
  | { type: "kick"; id: string };
export type { RoomTransport, TransportEvents };
export interface RuntimeDependencies {
  now(): number;
  hidden(): boolean;
  token(): string;
  generation(): number;
  schedule(callback: () => void, intervalMs: number): () => void;
  onVisibilityChange(callback: () => void): () => void;
}
export interface Callbacks<
  View extends { tick: number } = { tick: number },
  Event = unknown,
  Settings = unknown,
> {
  state(frame: Frame<View>, settings: Settings): void;
  event(event: Event, matchId: string, round: number, tick: number): void;
  status(text: string): void;
  ready(id: string, host: boolean): void;
  /** The manager removed this device from the room. The seat is already gone from the fold; the screen says why. */
  kicked?(): void;
  ended?(): void;
}
/** What `frameTiming()` hands the screen: frames and times, not a finished picture. */
export interface FrameTiming<View extends { tick: number } = { tick: number }> {
  /** Changes only when rollback or snapshot recovery replaces displayed history. */
  revision?: number;
  /** The tick before `newer`, when there is one to interpolate from. */
  older?: Frame<View>;
  newer: Frame<View>;
  /** The fractional tick to show, between the two frames. */
  tick: number;
  /** How far the clock is past `tick`, 0 to 1: how far a game may lead its local player with the controls it holds. */
  lead: number;
}
/** What the runtime can report about its own health: per link, per stream and for the fold as a whole. */
export interface RuntimeMetrics {
  tick: number;
  clockTick: number;
  rollbacks: number;
  rollbackTicks: number;
  /** Simulation steps the current world has run (`World.steps`): catch-up, rollback re-runs and fast log ticks included. */
  steps: number;
  /** No rollback re-run is owed (`World.settled`). */
  settled: boolean;
  rtt: Record<string, number>;
  heard: Record<string, number>;
  clock: ReturnType<TickClock["diagnostics"]>;
  sentBytes: number;
  snapshotRequest: boolean;
  mismatches: number;
  /** Authority hashes this replica could compare with its own state, whatever the outcome. */
  hashChecks: number;
  /** Members refused for announcing different rules: nothing they send is folded in. */
  refused: string[];
  stall: { tick: number; waitingFor?: string };
  streams: Record<
    string,
    {
      generation: number;
      contiguous: number;
      lastSeq: number;
      through: number;
      complete: number;
      gap: boolean;
      base: number;
      rejected: number;
    }
  >;
}
export interface RuntimeOptions {
  /** Receives consumer failures; defaults to console.error. Must not throw. */
  callbackError?: (kind: keyof Callbacks, error: unknown) => void;
  transport?: (events: TransportEvents) => RoomTransport;
  displayOnly?: boolean;
  humanName?: string;
  humanAvatar?: string;
  /** Automatically start solo play (default true). False keeps the lobby open for preparation such as choosing a loadout. */
  autoStartSolo?: boolean;
  /** Fixed human roster on this browser, without a transport. The remaining solo seats are AI. */
  localPlayers?: readonly string[];
  dependencies?: RuntimeDependencies;
}
const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole,
  );

export const LAG_INDICATOR_MS = 250,
  SNAPSHOT_RETRY_MS = 2000,
  SNAPSHOT_FAILURES = 3,
  JOIN_RETRY_MS = 1000;
/** Above a full snapshot's base64 text: 4/3 of `MAX_SNAPSHOT_BYTES`, about 4.5 MB. */
export const SNAPSHOT_BUFFER_LIMIT = 4_800_000,
  STALLED_GAP_MS = 1500,
  /** How long a member whose packets all fall outside this replica's window still counts as heard, and is resynced for: several snapshot attempts. */
  WINDOW_GRACE_MS = 10_000,
  SNAPSHOT_SERVE_MS = 500;
export const AWAY_REPEAT_MS = 5000,
  /** How often a page back in the foreground logs its own return in a room with nobody present to log it. */
  RETURN_REPEAT_MS = 1000,
  /** How long a resync that brought no newer world keeps this replica catching up instead of fetching again. */
  CATCH_UP_HOLD_MS = 10_000;
export const HASH_INTERVAL = 20,
  HASH_LAG = 40,
  /** Simulation steps per 10 ms loop interval, catch-up and rollback re-runs together (`World.refill`). */
  CATCHUP_STEPS = 8,
  /** Milliseconds a loop interval's window may keep starting steps: a slow device paints between passes (`World.refill`). */
  CATCHUP_MS = 6,
  /** The loop's interval in milliseconds (`RuntimeDependencies.schedule`). */
  LOOP_MS = 10,
  /**
   * Most loop intervals one pass's window may cover. A page that paints slowly (a software rasteriser) runs the loop
   * far less often than every `LOOP_MS`; its window grows with the gap since the last pass, up to this many intervals'
   * worth, so the world still keeps up with the clock instead of falling ever further behind it.
   */
  CATCHUP_PASSES = 10,
  /** Estimated steps of backlog past which a member fetches a snapshot instead of catching up (`RoomRuntime.behind`). */
  BEHIND_STEPS = 400,
  NACK_INTERVAL_MS = 100,
  FRESH_WORLD_WAIT_MS = 3000;
/** A page's generation: 100 ms units since 2020-09-13, so two loads of the same page never share one (the previous whole-second value collided on quick reloads); wraps in 2034. */
export const pageGeneration = (nowMs = Date.now()): number =>
  Math.floor((nowMs - 1_600_000_000_000) / 100) >>> 0;
/** The browser's own clock, timers and page state: what a runtime uses unless it is given others. */
export const browserDependencies: RuntimeDependencies = {
  now: () => performance.now(),
  hidden: () => document.hidden,
  token: uuid,
  generation: () => pageGeneration(),
  schedule: (callback, ms) => {
    const timer = setInterval(callback, ms);
    return () => clearInterval(timer);
  },
  onVisibilityChange: (callback) => {
    document.addEventListener("visibilitychange", callback);
    return () => document.removeEventListener("visibilitychange", callback);
  },
};

interface TickPass {
  tick: number;
  now: number;
}
interface PendingJoin {
  name: string;
  slot?: number;
  avatarId?: string;
  /** Whether this asks for the watching list rather than a seat. */
  spectator: boolean;
  /** Whether this asks to move the name of a seat this member already holds, which is what it then waits on. */
  rename: boolean;
  sentAt: number;
}
interface RoomMessageFields {
  type?: unknown;
  generation?: unknown;
  full?: unknown;
  rules?: unknown;
  name?: unknown;
  avatarId?: unknown;
  error?: unknown;
  world?: unknown;
  role?: unknown;
  slot?: unknown;
  hidden?: unknown;
}

/**
 * One runtime for solo and online play: every member simulates the shared log locally, sends one packet per tick to
 * every other member, and rolls back when a late entry changes history. The creator additionally logs the room's
 * management entries; any member can serve the world to a joiner.
 */
export class RoomRuntime<
  Room extends RoomClock,
  Entry extends LogEntry,
  View extends { tick: number },
  Event,
  Settings,
> {
  readonly transport?: RoomTransport;
  protected readonly deps: RuntimeDependencies;
  protected readonly status: StatusNotices;
  protected readonly clock: TickClock;
  private readonly members: Membership;
  /** The room's management duties: seating, presence, succession and kicks. */
  private readonly management: RoomManager<Room, Entry, View, Event, Settings>;
  protected readonly generation: number;
  /** Where this replica stands with the shared world: the lifecycle state, the snapshot fetch and the divergence count. */
  readonly sync: WorldSync<Room, Entry, View, Event, Settings>;
  protected readonly text: RuntimeText;
  protected id = "";
  private hostId = "";
  private room = 0;
  private welcomeAt = -Infinity;
  /** What this device writes into the shared log, and when the next packet is owed. */
  protected readonly recorder: InputRecorder<Entry>;
  /** The frame last handed to `state`: a rollback's re-run replaces the frames with new ones at the same tick. */
  private lastFrame: Frame<View> | undefined;
  private pendingJoin?: PendingJoin;
  private full = true;
  protected hiddenState = false;
  /**
   * The tick of this member's own `PRESENCE false` while its page is hidden, until it logs its return: the hidden-member
   * policy (ADR-047 §12). Kept here rather than read from the world, which does not advance while the page is hidden.
   */
  private awayTick?: number;
  /** When this member last logged its own away entry, and when it last logged its own return (both are repeated, §12). */
  private awayAt = -Infinity;
  private returnAt = -Infinity;
  private cancelTick?: () => void;
  private cancelVisibility?: () => void;
  private readonly timing: Readonly<LogTiming>;
  readonly localPlayerIds: readonly string[];
  constructor(
    readonly game: RollbackGame<Room, Entry, View, Event, Settings>,
    readonly code: string,
    private readonly settings: Settings,
    private readonly callbacks: Callbacks<View, Event, Settings>,
    private readonly options: RuntimeOptions = {},
  ) {
    this.timing = logTiming(game.tickMs);
    this.localPlayerIds = this.localRoster(options);
    this.text = game.text;
    this.deps = options.dependencies ?? browserDependencies;
    this.members = new Membership(() => this.deps.now());
    this.sync = new WorldSync(game.id);
    this.recorder = new InputRecorder(
      () => this.own(),
      () => this.clock.tick(),
      () => this.world?.tick ?? 0,
    );
    this.generation = this.deps.generation();
    this.management = this.createRoomManager();
    this.status = new StatusNotices(
      () => this.deps.now(),
      (text) => this.deliver("status", () => callbacks.status(text)),
    );
    this.clock = new TickClock(() => this.deps.now(), this.timing.tickMs);
    if (options.transport)
      this.transport = options.transport(this.transportEvents());
  }
  private localRoster(options: RuntimeOptions) {
    const { game } = this;
    if (
      options.localPlayers &&
      (options.transport ||
        options.localPlayers.length < 1 ||
        options.localPlayers.length > game.seating.capacity ||
        options.localPlayers.some((name) => !game.seating.seatName(name)))
    )
      throw new Error(
        "Local players require 1 to capacity valid names and no transport",
      );
    return Object.freeze(
      options.localPlayers?.map((_, index) =>
        index === 0 ? "solo" : `local-${index + 1}`,
      ) ?? [],
    );
  }
  private createRoomManager() {
    const runtime = this;
    return new RoomManager<Room, Entry, View, Event, Settings>({
      game: this.game,
      members: this.members,
      recorder: this.recorder,
      text: this.text,
      get id() {
        return runtime.id;
      },
      get hostId() {
        return runtime.hostId;
      },
      get creator() {
        return runtime.creator;
      },
      generation: this.generation,
      get hidden() {
        return runtime.hiddenState;
      },
      get full() {
        return runtime.full;
      },
      get lastLoopAt() {
        return runtime.lastLoopAt;
      },
      get world() {
        return runtime.sync.world;
      },
      own: () => this.own(),
      now: () => this.deps.now(),
      notice: (text) => this.status.notice(text),
      send: (id, message) => this.transport?.send(id, message) ?? false,
    });
  }
  private revoke(): void {
    this.halt();
    this.status.terminal(this.text.hostReplaced);
  }
  private transportEvents(): TransportEvents {
    return {
      welcome: (id, hostId) => this.welcome({ id, hostId }),
      peer: (id, online) => this.peer(id, online),
      link: (id, open) => this.link(id, open),
      message: (id, data) => this.message(id, data),
      fast: (id, bytes) => this.fast(id, bytes),
      status: (text) => this.status.recurring(text),
      revoked: () => this.revoke(),
      ended: () => {
        this.halt();
        this.deliver("ended", () => this.callbacks.ended?.());
      },
      terminated: (text) => {
        this.halt();
        this.status.terminal(text);
      },
    };
  }
  /** The world this replica folds the log into, once it has one: `WorldSync` owns when that is and how it changes. */
  protected get world(): World<Room, Entry, View, Event, Settings> | undefined {
    return this.sync.world;
  }
  get solo(): boolean {
    return !this.transport;
  }
  get creator(): boolean {
    return this.id !== "" && this.id === this.hostId;
  }
  /**
   * Whether the page that opened the room is here: this one, or a member the room service still lists. A stand-in host
   * needs it to change its own side, since it cannot write its own pair (`switchWriter`), so the screen asks too.
   */
  get hostPresent(): boolean {
    return this.creator || this.members.has(this.hostId);
  }
  /** Whether this replica's management entries apply right now: the creator, or the delegate while the creator is logged absent. */
  private get manager(): boolean {
    return this.management.manager;
  }
  /** Whether this device runs the room for the players: the crown, not the log duties. */
  get managing(): boolean {
    return this.management.managing;
  }
  /** Check for a rolled-back start without rebuilding the seat list every frame. */
  get partyStage() {
    const room = this.world?.state;
    return room ? this.game.stage(room) : "waiting";
  }
  /** Read the applied seats, never pending joins, before an embedded room can start. */
  partyStatus(displayPeerId?: string) {
    const room = this.world?.state;
    const display = displayPeerId && this.members.get(displayPeerId);
    return {
      self: this.id,
      tick: this.tick,
      stage: this.partyStage,
      seats: this.partySeats(room),
      displayReady: this.displayReady(displayPeerId, display),
    };
  }
  private partySeats(room: Room | undefined) {
    return room
      ? [...this.game.members(room)].map(
          ({ id, slot, connected, bot, watcher }) => ({
            id,
            slot,
            connected,
            bot,
            watcher,
          }),
        )
      : [];
  }
  private displayReady(
    displayPeerId: string | undefined,
    display: Member | "" | undefined,
  ): boolean {
    return (
      !displayPeerId ||
      displayPeerId === this.id ||
      !!(
        display &&
        display.helloed &&
        !display.refused &&
        !display.hidden &&
        display.clockTick !== undefined &&
        this.deps.now() - display.lastPacketAt < 2000 &&
        this.transport?.linked(displayPeerId)
      )
    );
  }
  /** Where a joiner sends its join: the creator, or whoever manages while the creator is absent. */
  private managerId(): string {
    return this.management.managerId();
  }
  get tick(): number {
    return this.world?.tick ?? 0;
  }
  start(): void {
    if (this.cancelTick) return;
    if (this.transport) this.transport.connect();
    else this.startSolo();
    this.hiddenState = this.deps.hidden();
    if (this.hiddenState && this.solo) this.clock.pause();
    this.cancelVisibility = this.deps.onVisibilityChange(() =>
      this.visibilityChanged(),
    );
    this.cancelTick = this.deps.schedule(() => this.tickLoop(), LOOP_MS);
  }
  private startSolo(): void {
    this.id = this.hostId = "solo";
    this.room = roomHash("solo");
    const seating = this.game.seating;
    this.createWorld(seating.soloSettings(this.settings));
    this.deliver("ready", () => this.callbacks.ready("solo", true));
    this.status.recurring(this.text.solo);
    this.seatLocalPlayers();
    if (this.options.autoStartSolo !== false)
      this.command({ type: "action", action: "start" });
    this.world!.refill(Infinity);
    this.world!.advance(this.recorder.tick); // The first frame already seats everyone; the clock catches up within a tick.
    this.publish();
  }
  private seatLocalPlayers(): void {
    const seating = this.game.seating;
    const name =
      seating.seatName(
        this.options.localPlayers?.[0] ?? this.options.humanName ?? "",
      ) ?? seating.solo.name;
    this.management.join("solo", name, this.options.humanAvatar);
    if (this.options.localPlayers)
      this.joinLocalPlayers(this.options.localPlayers);
    const extraPlayers = Math.max(0, this.localPlayerIds.length - 1);
    for (
      let index = 0;
      index < Math.max(0, seating.solo.bots - extraPlayers);
      index++
    )
      this.command({ type: "bot", action: "add" });
  }
  private joinLocalPlayers(names: readonly string[]): void {
    const { seating } = this.game;
    // Each local human is an ordinary seat with its own input stream, sharing this browser's clock.
    for (let index = 1; index < this.localPlayerIds.length; index++) {
      const id = this.localPlayerIds[index]!;
      this.world!.stream(id, this.generation);
      this.append(
        JOIN,
        id,
        seating.seatName(names[index]!)!,
        index,
        seating.defaultAvatar,
        this.generation,
      );
    }
  }
  stop(): void {
    this.halt();
    this.transport?.close(true);
  }
  private halt(): void {
    this.cancelTick?.();
    this.cancelVisibility?.();
    this.cancelTick = this.cancelVisibility = undefined;
  }

  // ---- transport events -------------------------------------------------------------------------------------------
  private welcome({ id, hostId }: { id: string; hostId: string }): void {
    this.id = id;
    this.hostId = hostId;
    this.room = roomHash(`${this.code}:${hostId}`);
    this.welcomeAt = this.deps.now();
    this.sync.clearNoWorld();
    if (!this.world)
      this.status.recurring(
        id === hostId ? this.text.preparing : this.text.waitingForGame,
      );
    this.deliver("ready", () => this.callbacks.ready(id, id === hostId));
  }
  private peer(id: string, online: boolean): void {
    if (online) {
      this.members.connect(id);
      return;
    }
    this.members.forget(id);
    this.sync.forgetNoWorld(id);
    if (this.sync.request?.to === id) this.sync.abandonRequest();
    const state = this.world?.state,
      player = state && this.game.seat(state, id);
    // A hidden page's world is frozen: what it would log is judged from stale seats, so it leaves that to the others.
    // Nor does a manager whose own seat is still away log departures: the entry would be discarded by every reducer
    // while the stall rule read it, so the room would stop waiting for a member nobody disconnected.
    if (
      !this.manager ||
      !player ||
      this.hiddenState ||
      this.game.seat(state!, this.id)?.away === true
    )
      return;
    this.logDeparture(id, player, state!);
  }
  private logDeparture(id: string, player: Seat, state: Room): void {
    // A reload reaches here too: the service retires the old socket before it admits the new page. In the lobby that
    // frees the seat, and the page confirms its name on the join card. Mid-match it is absence, not departure: `LEAVE`
    // frees a seat at once in `roundOver` and `matchOver`, so a reload that landed just after the round ended lost the
    // seat inside that round. Absent members are pruned when the next round starts, which leaves the page the whole
    // pause to come back, and they are logged present again once heard (`creatorDuties`). A watcher holds no seat, so
    // the lobby frees its place outright and a live match keeps it listed but absent, as for a player.
    if (this.game.stage(state) === "lobby")
      if (player.watcher) this.append(SPECTATOR, "leave", id);
      else this.append(LEAVE, id);
    else if (player.connected || player.away)
      this.append(PRESENCE, id, false, player.generation ?? 0);
  }
  /** A link opening is only a hint: the transport admits sends once its own probes confirm the path, so the tick loop retries. */
  private link(id: string, open: boolean): void {
    const member = this.members.get(id);
    if (!member) return;
    member.helloed = false;
    if (open) this.greet(id, member);
  }
  private greet(id: string, member: Member): void {
    if (member.helloed || !this.transport!.linked(id)) return;
    member.helloed = this.transport!.send(id, {
      type: "hello",
      generation: this.generation,
      full: this.full,
      rules: this.game.rules,
      world: this.world !== undefined,
      hidden: this.hiddenState,
    });
    if (!member.helloed) return;
    if (this.needsWorld() && !this.sync.requesting) this.requestSnapshot(id);
    // The creator too: a member already in the room sends a side switch to its page rather than to the manager.
    if (this.pendingJoin && (id === this.managerId() || id === this.hostId))
      this.sendJoin();
  }
  private message(id: string, raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const data = raw as RoomMessageFields;
    const member = this.members.get(id);
    if (!member) return;
    // A mismatched peer can rejoin the protocol only by sending a matching hello.
    if (member.refused && data.type !== "hello") {
      if (data.type === "join") this.replyToMismatchedJoin(id, member);
      return;
    }
    this.dispatchRoomMessage(id, member, data);
  }
  private dispatchRoomMessage(
    id: string,
    member: Member,
    data: RoomMessageFields,
  ): void {
    switch (data.type) {
      case "hello":
        return this.receiveHello(id, member, data);
      case "join":
        return this.receiveJoin(id, data);
      case "snapshotRequest":
        return this.serveSnapshot(id, member);
      case "noWorld":
        return this.receiveNoWorld(id);
      case "snapshot":
        return this.acceptSnapshotChunk(id, data);
      case "kicked":
        return this.receiveKick(id);
      case "error":
        return this.receiveJoinError(id, data.error);
      default:
        return;
    }
  }
  private receiveNoWorld(id: string): void {
    this.sync.noteNoWorld(id, this.deps.now());
    if (this.sync.request?.to === id) this.sync.abandonRequest();
  }
  // Only from whoever manages the room, and only about this device: a peer cannot talk anyone else out of its seat.
  private receiveKick(id: string): void {
    if (id !== this.hostId && id !== this.managerId()) return;
    this.pendingJoin = undefined;
    this.status.notice(this.text.kicked);
    this.deliver("kicked", () => this.callbacks.kicked?.());
  }
  private replyToMismatchedJoin(id: string, member: Member): void {
    const age = rulesAge(this.game.rules, member.rules),
      mismatch = this.text.mismatch;
    this.transport!.send(id, {
      type: "error",
      error:
        age === "older"
          ? mismatch.replyToStale
          : age === "newer"
            ? mismatch.replyToNewer
            : mismatch.replyToUnknown,
    });
  }
  private receiveJoinError(id: string, error: unknown): void {
    if (typeof error === "string") this.status.notice(error.slice(0, 120));
    // An arrival keeps asking: a seat or a place on the list frees and it is in. A side switch is a deliberate tap
    // by a member that already has a place, so a refusal ends it — left queued, the retry pinned the refusal in the
    // status line for a whole round and then moved the member at a pause nobody asked for.
    if (
      this.pendingJoin &&
      (id === this.hostId || id === this.managerId()) &&
      (this.management.switchingSides(
        this.pendingJoin.spectator,
        this.pendingJoin.slot,
      ) ||
        this.pendingJoin.rename)
    )
      this.pendingJoin = undefined;
  }
  private receiveHello(
    id: string,
    member: Member,
    data: RoomMessageFields,
  ): void {
    if (data.rules !== this.game.rules) {
      member.refused = true;
      member.rules = typeof data.rules === "string" ? data.rules : undefined;
      if (this.sync.request?.to === id) this.sync.abandonRequest();
      this.status.notice(this.mismatchStatus());
      return;
    }
    member.refused = false;
    this.updateHello(id, member, data);
  }
  private updateHello(
    id: string,
    member: Member,
    data: RoomMessageFields,
  ): void {
    member.rules = undefined;
    if (
      typeof data.generation === "number" &&
      Number.isSafeInteger(data.generation) &&
      data.generation >= 0
    )
      this.bump(id, member, data.generation);
    member.full = data.full === true;
    const wasUnavailable = member.hidden || this.saidNoWorld(id);
    member.hidden = data.hidden === true;
    // A peer announcing a world is worth asking again, whatever it answered before.
    if (data.world === true) {
      this.sync.forgetNoWorld(id);
      // An unavailable source returning is worth another fetch. Repeated hellos from a holder already serving
      // lagging snapshots must not interrupt the bounded local catch-up those snapshots granted.
      if (!member.hidden && wasUnavailable) this.sync.releaseCatchUp();
    }
  }
  private mayAdmitPeer(): boolean {
    return (
      this.manager &&
      !this.hiddenState &&
      // A manager whose own seat is away seats nobody: the `JOIN` would be discarded and the joiner left waiting.
      (this.world === undefined ||
        this.game.seat(this.world.state, this.id)?.away !== true)
    );
  }
  private receiveJoin(id: string, data: RoomMessageFields): void {
    if (this.mayAdmitPeer() && typeof data.name === "string") {
      const error =
        data.role === "spectator"
          ? this.management.spectate(id, data.name)
          : this.management.join(
              id,
              data.name,
              this.game.seating.isAvatar(data.avatarId)
                ? data.avatarId
                : undefined,
              data.slot,
            );
      if (error) this.transport!.send(id, { type: "error", error });
    }
  }
  private serveSnapshot(id: string, member: Member): void {
    // One snapshot per peer per half second: a requester retries on its own timer, so a storm of requests cannot make this replica encode and queue megabytes.
    const now = this.deps.now();
    if (now - member.snapshotServedAt < SNAPSHOT_SERVE_MS) return;
    member.snapshotServedAt = now;
    // A hidden page's world is frozen where it hid: it is no source (and its reliable sends lapse soon after, §12).
    if (this.world && !this.hiddenState) {
      for (const chunk of encodeSnapshot(this.world, this.room))
        if (!this.transport!.send(id, chunk, SNAPSHOT_BUFFER_LIMIT)) break;
    } else this.transport!.send(id, { type: "noWorld" });
  }
  private fast(id: string, bytes: Uint8Array): void {
    const decoded = decodePacket(this.game, bytes),
      member = this.members.get(id);
    if (!decoded || !member || member.refused) return;
    const now = this.deps.now();
    if ("nack" in decoded) {
      this.receiveNack(id, member, decoded.nack, now);
      return;
    }
    this.receivePacket(id, member, decoded.packet, now);
  }

  private receivePacket(
    id: string,
    member: Member,
    packet: Packet<Entry>,
    now: number,
  ): void {
    if (packet.room !== this.room || packet.from !== id) return;
    if (packet.generation < member.generation) return;
    if (!this.world && !this.validBootstrap(packet)) {
      member.rejected++;
      return;
    }
    const result = this.foldEntries(id, packet);
    if (result?.status === "invalid") {
      this.rejectPacket(member, result, now);
      return;
    }
    this.recordPacket(id, member, packet, now);
    if (this.world && result) this.foldPacket(id, member, packet, now, result);
  }
  private foldEntries(id: string, packet: Packet<Entry>) {
    return this.world?.receive(
      id,
      packet.entries,
      packet.lastSeq,
      packet.through,
      Math.floor(this.clock.tick()),
      packet.generation,
    );
  }
  private rejectPacket(
    member: Member,
    result: WorldReceive<Entry, Event>,
    now: number,
  ): void {
    member.rejected++;
    // Out-of-window traffic may be honest: keep its bounded recovery grace, but never adopt its
    // generation, clock, RTT or echo timestamps. A protocol violation is not a sign of life.
    if (result.refusal === "window") {
      if (member.windowSince === -Infinity) member.windowSince = now;
      if (now - member.windowSince <= WINDOW_GRACE_MS)
        member.lastPacketAt = now;
    }
  }
  private recordPacket(
    id: string,
    member: Member,
    packet: Packet<Entry>,
    now: number,
  ): void {
    // Commit peer metadata only after the stream has accepted this packet. In particular, a refused
    // replacement generation must not retire the healthy stream or poison the authority clock.
    this.bump(id, member, packet.generation);
    member.lastPacketAt = now;
    member.lastSentAt = packet.sentAt;
    member.lastSentReceivedAt = now;
    member.clockTick =
      packet.clockTick + (member.rttMs ?? 0) / 2 / this.timing.tickMs;
    this.receiveEcho(id, member, packet, now);
  }
  private foldPacket(
    id: string,
    member: Member,
    packet: Packet<Entry>,
    now: number,
    result: WorldReceive<Entry, Event>,
  ): void {
    member.windowSince = -Infinity;
    if (result.status === "unrepairable") {
      this.requestSnapshot();
      return;
    }
    this.deliverEvents(result.events);
    this.requestMissing(id, member, this.world!.streams.get(id), now);
    if (packet.hash && id === this.authority())
      this.compareHash(packet.hash[0], packet.hash[1], now);
    if (result.rollbackTicks > 0) this.publish();
  }
  private requestMissing(
    id: string,
    member: Member,
    stream: StreamLog<Entry> | undefined,
    now: number,
    transport?: RoomTransport,
  ): void {
    if (
      stream?.gap &&
      now - member.nackAt >= NACK_INTERVAL_MS &&
      (!transport || transport.linked(id))
    )
      this.sendNack(id, member, {
        firstMissingSeq: stream.firstMissing()!,
        now,
      });
  }
  private receiveNack(
    id: string,
    member: Member,
    nack: Nack,
    now: number,
  ): void {
    if (nack.room !== this.room || nack.from !== id || !this.world) return;
    const entries = this.own().repairEntries(nack.firstMissingSeq);
    // Keep the requested entry if the repair tail needs to be trimmed to fit.
    if (entries.length)
      this.sendPacket(
        id,
        member,
        entries,
        { now, tick: Math.floor(this.clock.tick()) },
        "oldest",
      );
  }
  private validBootstrap(packet: Packet<Entry>): boolean {
    // Bootstrap has no retained prefix yet. Validate the bounded slice it carries before trusting
    // its generation or time; missing earlier history will arrive in the requested snapshot.
    const first = Math.min(
      packet.lastSeq + 1,
      ...packet.entries.map((entry) => entry[0]),
    );
    const bootstrap = new StreamLog(
      this.game,
      packet.generation,
      {
        seq: first - 1,
        tick: 0,
      },
      this.timing,
    );
    return (
      bootstrap.receive(
        packet.entries,
        packet.lastSeq,
        packet.through,
        Math.floor(packet.clockTick),
        0,
      ).status !== "invalid"
    );
  }
  private receiveEcho(
    id: string,
    member: Member,
    packet: Packet<Entry>,
    now: number,
  ): void {
    if (packet.echoSentAt === 0) return;
    const rtt = wrapDelta(wrapMs(now), packet.echoSentAt) - packet.echoHeld;
    if (!(rtt >= 0 && rtt < 10_000)) return;
    member.rttMs = rtt;
    if (id === this.authority()) this.clock.sample(packet.clockTick, rtt);
  }
  private sendNack(
    id: string,
    member: Member,
    { firstMissingSeq, now }: { firstMissingSeq: number; now: number },
  ): void {
    member.nackAt = now;
    this.transport!.sendFast(
      id,
      encodeNack({
        room: this.room,
        from: this.id,
        firstMissingSeq,
      }),
    );
  }
  private deliverEvents(events: readonly WorldEvent<Event>[]): void {
    for (const event of events)
      this.deliver("event", () =>
        this.callbacks.event(
          event.event,
          event.matchId,
          event.round,
          event.tick,
        ),
      );
  }
  private bump(id: string, member: Member, generation: number): void {
    const changed = generation > member.generation;
    if (generation > member.generation) member.generation = generation;
    const created = this.ensureStream(id, member);
    // Packet validation may already have adopted the stream. The creator still has to move the
    // seat's fold to that generation, including when the fast packet overtook its reliable hello.
    if (changed && !created && this.world && this.creator && !this.hiddenState)
      this.management.ensurePresence(id, member);
  }
  /** Every known member with a generation has a stream in the world, whichever of hello, packet or snapshot came first. */
  private ensureStream(id: string, member: Member): boolean {
    if (!this.world || member.generation === 0) return false;
    const existing = this.world.streams.get(id);
    if (existing && existing.generation === member.generation) return false;
    this.world.stream(id, member.generation, {
      seq: 0,
      tick: Math.max(0, this.world.tick - this.timing.rollbackTicks),
    });
    if (this.creator && !this.hiddenState)
      this.management.ensurePresence(id, member);
    return true;
  }

  // ---- world lifecycle --------------------------------------------------------------------------------------------
  private needsWorld(): boolean {
    return !this.world && this.id !== "";
  }
  private createWorld(settings: Settings): void {
    const world = new World(
      this.game,
      this.game.createRoom(this.deps.token(), settings),
      this.hostId,
      this.id,
    );
    this.sync.open(world);
    world.refill(CATCHUP_STEPS, this.windowTime);
    world.stream(this.id, this.generation);
    // Nobody is seated in a fresh world, and a seat needs a link (`join` travels over it): the anchor is set for one
    // invariant — "since the first world" — not because anything here could be misjudged.
    this.members.judgingSince = this.deps.now();
    this.clock.start(0);
    this.recorder.restart();
    this.resetControls();
    this.status.recurring(this.solo ? this.text.solo : this.text.connected);
    // Peers that asked while there was nothing to serve re-hear a hello that now announces a world.
    this.members.regreetAll();
    if (this.pendingJoin) this.sendJoin();
  }
  /**
   * One line for every refused member together, whatever order they arrived in: any of them ahead of this build makes
   * this page the stale one, and reloading it is the thing to do; otherwise an older one is named; otherwise the rules
   * do not compare. `waiting`: this page has no world and nobody compatible to get one from, so the older members are the room.
   */
  private mismatchStatus(waiting = false): string {
    const ages = this.members.refusedAges(this.game.rules);
    const mismatch = this.text.mismatch;
    return ages.has("newer")
      ? mismatch.stale
      : ages.has("older")
        ? waiting
          ? mismatch.staleRoom
          : mismatch.staleRider
        : mismatch.unknown;
  }
  private saidNoWorld(id: string): boolean {
    return this.sync.saidNoWorld(id, this.deps.now(), SNAPSHOT_RETRY_MS);
  }
  /** A fetch that has gone unanswered for the retry interval: the tick loop asks the next holder. */
  private staleRequest(now: number): boolean {
    const request = this.sync.request;
    return request !== undefined && now - request.at > SNAPSHOT_RETRY_MS;
  }
  /** A member whose page is hidden, by its hello or by its away seat in this replica's world: its world is frozen. */
  private hiddenMember(id: string): boolean {
    if (this.members.get(id)?.hidden) return true;
    return (
      this.world !== undefined &&
      this.game.seat(this.world.state, id)?.away === true
    );
  }
  /** Members a snapshot may come from: compatible, linked and not hidden. */
  private sources(): string[] {
    return this.members
      .compatible()
      .filter((id) => this.transport!.linked(id) && !this.hiddenMember(id))
      .sort();
  }
  /**
   * Fetch the world from a peer: the first one after a welcome, or a resync when this replica's own fold cannot be
   * repaired. Public because it is a real operation a screen may offer and a test may force, and because `WorldSync`
   * reports what it did (`sync.state`, `sync.request`) rather than leaving it to be inferred.
   */
  requestSnapshot(preferred?: string): void {
    if (!this.transport) return;
    const to = this.snapshotSource(preferred);
    if (to === undefined) return;
    this.sync.requestFrom(
      to,
      this.deps.now(),
      new SnapshotAssembler(this.game, this.room),
    );
    this.transport.send(to, { type: "snapshotRequest" });
  }
  private snapshotSource(preferred?: string): string | undefined {
    const all = this.sources(),
      holders = all.filter((id) => !this.saidNoWorld(id));
    const linked = holders.length ? holders : all;
    if (!linked.length) return;
    const authority = this.authority();
    const previous = this.sync.request?.to,
      next = linked[(linked.indexOf(previous ?? "") + 1) % linked.length]!;
    // The authority first, then round the others in order on each retry: preferring the authority on every retry
    // alternated between it and the member after it, so a third holder was never asked while those two could not answer
    // (a hidden page, whose reliable sends lapse, among them).
    return preferred && linked.includes(preferred)
      ? preferred
      : authority !== this.id &&
          linked.includes(authority) &&
          previous === undefined
        ? authority
        : next;
  }
  private snapshotRevision = 0;
  private acceptSnapshotChunk(id: string, raw: unknown): void {
    const request = this.sync.request;
    if (!request || request.to !== id) return;
    const complete = request.assembler.accept(raw);
    if (!complete) return;
    const decoded = decodeSnapshot(this.game, complete.bytes, this.room);
    // A snapshot that fails validation is retried on the timer, rotating peers; asking again at once would storm a peer that keeps serving the same bad state.
    const tick = decoded ? this.installSnapshot(decoded) : undefined;
    if (tick === undefined) {
      this.sync.restartAssembly(
        this.deps.now(),
        new SnapshotAssembler(this.game, this.room),
      );
      return;
    }
    this.startClockFromSnapshot({ tick, requestedAt: request.at });
    this.sync.clearNoWorld();
    this.status.recurring(this.text.connected);
    if (this.pendingJoin) this.sendJoin();
    this.publish();
  }
  private installSnapshot(
    decoded: DecodedSnapshot<Room, Entry>,
  ): number | undefined {
    const tick = decoded.state.tick,
      existing = this.sync.world,
      previous = existing?.streams.get(this.id);
    // Build the complete candidate, including replay tails and own continuity, before replacing healthy state.
    const world = new World(this.game, decoded.state, this.hostId, this.id);
    world.refill(CATCHUP_STEPS, this.windowTime);
    const replay = this.replayStreams(world, tick, decoded.streams, previous);
    if (!replay) return undefined;
    this.resumeWorld(world, existing, decoded.state, tick);
    this.sync.installed(world);
    this.snapshotRevision++;
    this.restoreMembership(decoded.streams);
    this.recorder.resumeAfter(tick);
    if (!replay.hasLocalTail) this.resetControls();
    this.lastFrame = undefined;
    return tick;
  }
  private replayStreams(
    world: World<Room, Entry, View, Event, Settings>,
    tick: number,
    streams: readonly SnapshotStream<Entry>[],
    previous: StreamLog<Entry> | undefined,
  ) {
    return restoreStreams(
      {
        world,
        tick,
        id: this.id,
        generation: this.generation,
        replayLeadTicks: this.timing.replayLeadTicks,
        clockTick: () => this.clock.tick(),
      },
      streams,
      previous,
    );
  }
  private resumeWorld(
    world: World<Room, Entry, View, Event, Settings>,
    existing: World<Room, Entry, View, Event, Settings> | undefined,
    state: Room,
    tick: number,
  ): void {
    // A peer may be only marginally ahead while the room is behind the clock. Preserve bounded local catch-up.
    const stillBehind =
      (Math.floor(this.clock.tick()) - tick) * this.game.steps(state) >
      BEHIND_STEPS;
    if (existing !== undefined && (tick <= existing.tick || stillBehind))
      this.sync.holdCatchUp(this.deps.now() + CATCH_UP_HOLD_MS);
    else this.sync.releaseCatchUp();
    if (existing) {
      world.rollbacks = existing.rollbacks;
      world.rollbackTicks = existing.rollbackTicks;
      world.revision = existing.revision;
      world.steps = existing.steps;
    } else this.members.judgingSince = this.deps.now();
  }
  private restoreMembership(streams: readonly SnapshotStream<Entry>[]): void {
    for (const stream of streams) {
      const member = this.members.get(stream.id);
      if (member && member.generation < stream.generation)
        member.generation = stream.generation;
    }
    for (const [id, member] of this.members) this.ensureStream(id, member);
  }
  private startClockFromSnapshot({
    tick,
    requestedAt,
  }: {
    tick: number;
    requestedAt: number;
  }): void {
    // A clock with no samples yet (the returning creator, whose clock nobody else corrects) joins the room's running
    // clock: the freshest peer clock reading, projected to now, else the snapshot tick plus half the request round trip.
    if (!this.clock.started) {
      const now = this.deps.now(),
        readings = this.projectPeerClocks(now);
      this.clock.start(
        readings.length
          ? Math.max(...readings)
          : tick + (now - requestedAt) / 2 / this.timing.tickMs,
      );
    }
  }
  private projectPeerClocks(now: number) {
    return [...this.members.values()]
      .filter(
        (member) =>
          member.clockTick !== undefined && now - member.lastPacketAt < 2000,
      )
      .map(
        (member) =>
          member.clockTick! + (now - member.lastPacketAt) / this.timing.tickMs,
      );
  }
  /** What the authority's hash for `tick` said about this replica's own fold, and the status and resync that follow. */
  private compareHash(tick: number, hash: string, now: number): void {
    const verdict = this.sync.compareHash(tick, hash, now);
    if (verdict === "unknown" || verdict === "match") return;
    if (verdict === "diverged") {
      this.status.notice(this.text.outOfSync);
      return;
    }
    this.status.transient(this.text.resyncing);
    this.requestSnapshot();
  }

  /** A free seat, freeing a disconnected member's seat between rounds first (`RoomManager.claimSlot`). */
  protected claimSlot(): number {
    return this.management.claimSlot();
  }

  // ---- own entries --------------------------------------------------------------------------------------------------
  protected own(): StreamLog<Entry> {
    return this.world!.streams.get(this.id)!;
  }
  protected append(...body: unknown[]): number {
    return this.recorder.append(body);
  }
  /** Local-only input stream, using the same next-tick ordering as the owner. Never a network authority bypass. */
  protected appendLocal(id: string, ...body: unknown[]): boolean {
    if (this.transport || !this.world || !this.localPlayerIds.includes(id))
      return false;
    this.world.streams.get(id)!.append(this.recorder.next(), body);
    this.recorder.lastPacketTick = -1;
    return true;
  }
  /** A game's held controls go neutral: a fresh world, a resync that carried no own entries. */
  protected resetControls(): void {}
  /** The page was hidden while this device holds a seat: a game logs whatever releases its held controls. */
  protected releaseControls(): void {}
  /** This device's seat is logged absent: a game forgets the controls it held. */
  protected absentControls(): void {}
  /** This device's seat, if it holds one: a watcher's place in the list is not a seat. */
  protected player(): Seat | undefined {
    const seat = this.world && this.game.seat(this.world.state, this.id);
    return seat?.watcher ? undefined : seat;
  }
  private requestSeat(
    command: Extract<RoomCommand<Settings>, { type: "join" | "spectate" }>,
  ): boolean {
    if (this.options.displayOnly) return false;
    const joining = command.type === "join";
    const slot = joining ? command.slot : undefined;
    // The first slot request may already be logged by the manager. Keep it stable until admission or refusal.
    if (slot !== undefined && this.pendingJoin && !this.pendingJoin.spectator)
      return this.pendingJoin.slot === slot;
    if (!this.canRequestSeat(joining, slot)) return false;
    this.pendingJoin = this.seatRequest(command, slot);
    if (this.creator || this.solo) return this.sendJoin();
    this.sendJoin();
    return true;
  }
  private canRequestSeat(joining: boolean, slot: number | undefined): boolean {
    // A member the room already lists, asking for the other side, is switching rather than arriving. Whether it may
    // is answered here as well as at the writer, because the one refusal no writer can deliver is the one about
    // having nobody to write it: that request would be addressed to this device itself and answered by nobody.
    // Everything else is re-checked where the entries are written, against the fold they are written on.
    if (this.management.switchingSides(!joining, slot)) {
      const refusal = this.management.switchable(
        this.id,
        joining ? this.text.takeSeatInRound : this.text.watchInRound,
      );
      if (refusal) {
        this.status.notice(refusal);
        return false;
      }
    }
    return true;
  }
  private seatRequest(
    command: Extract<RoomCommand<Settings>, { type: "join" | "spectate" }>,
    slot: number | undefined,
  ): PendingJoin {
    const joining = command.type === "join";
    // A rename moves something the seat already has, so the "am I seated on the right side?" test that admits an
    // arrival cannot see whether it landed: a request the manager never heard would never be retried and the name
    // would quietly snap back. A rename waits on the name itself instead. Only a request that really does move the
    // name may wait on it — a game that leaves `seating.renameable` out never renames anyone, and a name the
    // normaliser rejects is never logged, so either would wait for something that is not coming.
    const seated = this.world && this.game.seat(this.world.state, this.id);
    const wanted = this.game.seating.seatName(command.name);
    const join: PendingJoin = {
      name: command.name,
      slot,
      avatarId: joining ? command.avatarId : undefined,
      spectator: !joining,
      rename: this.isRename(joining, seated, wanted),
      sentAt: -Infinity,
    };
    // A rename is not a move: the seat its form still carries from the click that first seated it is not asked for.
    if (join.rename) join.slot = undefined;
    return join;
  }
  private isRename(
    joining: boolean,
    seated: Seat | undefined,
    wanted: string | undefined,
  ) {
    return (
      joining &&
      seated !== undefined &&
      seated.watcher !== true &&
      this.game.seating.renameable !== undefined &&
      !!wanted &&
      wanted !== seated.name
    );
  }
  command(command: RoomCommand<Settings>): boolean {
    if (!command || typeof command !== "object") return false;
    if (command.type === "join" || command.type === "spectate")
      return this.requestSeat(command);
    if (!this.world) {
      this.status.notice(this.text.loading);
      return false;
    }
    // A hidden page's world is frozen where it hid: nothing it would log from it is sound (§12).
    if (this.hiddenState && this.transport) return false;
    // Whoever runs the room right now: the creator, or the delegate holding it while the creator is away.
    if (!this.managing) {
      this.status.notice(this.text.hostOnly);
      return false;
    }
    return this.executeManagement(this.world.state, command);
  }
  private executeManagement(
    room: Room,
    command: RoomCommand<Settings>,
  ): boolean {
    switch (command.type) {
      case "settings":
        return this.applySettings(command.settings);
      case "action":
        return this.applyRoomAction(room, command);
      case "bot":
        return this.applyBotCommand(room, command);
      case "kick":
        return this.management.kick(command.id);
      default:
        return false;
    }
  }
  private applySettings(raw: Settings): boolean {
    const seating = this.game.seating;
    const settings = seating.parseSettings(raw);
    if (settings === undefined) {
      this.status.notice(this.text.invalidSettings);
      return false;
    }
    this.append(
      SETTINGS,
      this.solo ? seating.soloSettings(settings) : settings,
    );
    return true;
  }
  private applyRoomAction(
    room: Room,
    command: Extract<RoomCommand<Settings>, { type: "action" }>,
  ): boolean {
    const refusal = this.actionRefusal(room, command);
    if (refusal !== undefined) {
      this.status.notice(refusal);
      return false;
    }
    if (!ROOM_ACTIONS.includes(command.action)) return false;
    this.append(ACTION, command.action, this.deps.token());
    return true;
  }
  private actionRefusal(
    room: Room,
    command: Extract<RoomCommand<Settings>, { type: "action" }>,
  ): string | undefined {
    const stage = this.game.stage(room);
    const required = this.game.seating.minPlayers ?? 2;
    const insufficient =
      [...this.game.members(room)].filter(
        (player) => player.connected && !player.watcher,
      ).length +
        this.management.pending().seats <
      required;
    if (command.action === "start" && (stage !== "lobby" || insufficient))
      return stage !== "lobby" ? this.text.matchRunning : this.text.needTwo;
    if (command.action === "rematch" && (stage !== "over" || insufficient))
      return this.text.rematchLater;
    return undefined;
  }
  private applyBotCommand(
    room: Room,
    command: Extract<RoomCommand<Settings>, { type: "bot" }>,
  ): boolean {
    if (command.action === "add") return this.addBot(room, command.slot);
    if (
      typeof command.id !== "string" ||
      !this.game.seat(room, command.id)?.bot
    ) {
      this.status.notice(this.text.botNotFound);
      return false;
    }
    if (this.game.stage(room) === "running") {
      this.status.notice(this.text.botBetweenRounds);
      return false;
    }
    this.append(BOT, "remove", command.id);
    return true;
  }
  private addBot(room: Room, requestedSlot: number | undefined): boolean {
    const { seating } = this.game;
    const slot = this.management.claimSlot(requestedSlot);
    if (slot < 0) {
      this.status.notice(this.text.fullWithBots);
      return false;
    }
    const id = seating.botId(room, this.management.pending().ids);
    this.append(BOT, "add", id, seating.botName(slot), slot);
    return true;
  }
  private writeJoin(join: PendingJoin): boolean {
    if (!this.world) return true;
    const error = join.spectator
      ? this.management.spectate(this.id, join.name)
      : this.management.join(this.id, join.name, join.avatarId, join.slot);
    if (error) {
      this.status.notice(error);
      this.pendingJoin = undefined;
      return false;
    }
    return true;
  }
  private sendJoin(): boolean {
    const join = this.pendingJoin;
    if (!join) return false;
    join.sentAt = this.deps.now();
    if (this.creator || this.solo) return this.writeJoin(join);
    // A member already in the room asking for the other side goes to whoever may write its pair, which is not always
    // whoever a joiner would ask (`switchWriter`). An arrival keeps asking the manager, whose id is "" until the room
    // says otherwise — the send fails and the join timer tries again, as it always has.
    const switching = this.management.switchingSides(join.spectator, join.slot);
    const to = switching ? this.management.switchWriter() : this.managerId();
    if (switching && to === this.id) {
      // Nobody left who could write it. Say so rather than posting the request into our own inbox forever.
      this.status.notice(this.text.switchAsStandIn);
      this.pendingJoin = undefined;
      return false;
    }
    // This device manages the room and is asking about itself — a rename, or a reconnection it can log on its own
    // stream. Writing it here rather than addressing a request to our own inbox, where nobody would answer it. A side
    // switch never reaches this: it is refused above, because the entry pair needs a writer that is not the subject.
    if (to === this.id) return this.writeJoin(join);
    return this.sendRemoteJoin(to, join);
  }
  private sendRemoteJoin(to: string, join: PendingJoin): boolean {
    // A manager refused for its rules would only answer with an error this replica drops: the status says what to do.
    if (this.members.get(to)?.refused) return false;
    return this.transport!.send(to, {
      type: "join",
      name: join.name,
      avatarId: join.avatarId,
      ...(join.slot !== undefined ? { slot: join.slot } : {}),
      ...(join.spectator ? { role: "spectator" } : {}),
    });
  }

  // ---- cadence ----------------------------------------------------------------------------------------------------
  private authority(): string {
    // A hidden page's packets come once a second at best: it is no clock or hash authority, creator or not (§12).
    const host = this.members.get(this.hostId);
    if (this.creator || (host !== undefined && !host.hidden))
      return this.hostId;
    const now = this.deps.now();
    return [
      this.id,
      ...[...this.members]
        .filter(
          ([, member]) =>
            now - member.lastPacketAt <= CREATOR_SILENCE_MS && !member.hidden,
        )
        .map(([id]) => id),
    ].sort()[0]!;
  }
  private visibilityChanged(): void {
    const hidden = this.deps.hidden();
    if (hidden === this.hiddenState) return;
    this.hiddenState = hidden;
    if (hidden) return this.hideWorld();
    if (this.solo) {
      this.clock.resume();
      return;
    }
    this.stepBack();
    if (this.world && this.behind(Math.floor(this.clock.tick())))
      this.requestSnapshot();
  }
  private hideWorld(): void {
    if (this.world && this.player()) this.releaseControls();
    if (this.transport) this.stepAway();
    // Solo freezes the clock, so the released controls are folded in now rather than when the tab returns.
    if (this.solo && this.world) {
      // Solo has no peers to roll back for and is at most a tick behind: this fold is not paced.
      this.world.refill(Infinity);
      this.world.advance(this.recorder.tick);
      this.clock.pause();
      this.publish();
    }
  }
  /**
   * The hidden-member policy (ADR-047 §12, `docs/design/hidden-tab-policy.md`). A member that is present in the room logs
   * its own `PRESENCE false` as its page hides: every replica then keeps its seat and its place in the game, folds neutral
   * controls for it, stops waiting on its stream and stops judging its silence, so a page whose timers the browser
   * throttles to once a second, once a minute or not at all neither flaps nor stalls anyone. The entry leaves now, in a
   * packet of its own, while the page still runs; the hello that follows tells the others not to ask this page for the
   * world it has stopped advancing.
   */
  private stepAway(): void {
    // A seat or a place in the watching list is enough, present or not: a member the manager logged absent a moment
    // earlier still steps away, or its throttled packets would flap the seat back and forth.
    const own = this.world && this.game.seat(this.world.state, this.id);
    if (own && !own.away && this.awayTick === undefined) {
      this.awayTick = this.awayEntry();
      this.sendPackets(this.deps.now());
    }
    this.announceVisibility();
  }
  /**
   * Back: the hello says this page is visible and serves its world again, and the manager logs the return from the
   * packets it hears (`creatorDuties`). The member does not log its own return here: that entry is on a stream nobody
   * waits for, so a lost one would leave this replica the only one that thinks it is back — a divergence the hash would
   * then chase. It logs its own only when the room has nobody present to do it (`ownReturn`).
   */
  private stepBack(): void {
    this.awayTick = undefined;
    this.announceVisibility();
  }
  /** This member's own away entry, sent at once: repeated while hidden, because a manager may have logged it absent first. */
  private awayEntry(): number {
    this.awayAt = this.deps.now();
    const tick = this.append(PRESENCE, this.id, false, this.generation);
    this.sendPackets(this.awayAt);
    return tick;
  }
  /**
   * The one case the manager cannot cover: this page is back, its seat is still away and the room has nobody present to
   * log it in — every other member is away or has none. Its own entry cannot diverge from a present replica, because
   * there is none: the others fold it when they come back.
   */
  private ownReturn(now: number): void {
    const state = this.world!.state;
    if (
      [...this.game.members(state)].some(
        (seat) => seat.connected && !seat.bot && seat.id !== this.id,
      )
    )
      return;
    this.returnAt = now;
    this.append(PRESENCE, this.id, true, this.generation);
    this.sendPackets(now);
  }
  private announceVisibility(): void {
    for (const [id, member] of this.members) {
      member.helloed = false;
      this.greet(id, member);
    }
  }
  /** See `WorldSync.behind`: whether catching up to log tick `to` would cost more than `BEHIND_STEPS` steps. */
  private behind(to: number): boolean {
    const world = this.world!;
    return this.sync.behind(to, this.game.steps(world.state), BEHIND_STEPS);
  }
  private readonly windowTime: WindowTime = {
    now: () => this.deps.now(),
    ms: CATCHUP_MS,
  };
  private lastLoopAt = -Infinity;
  /** When the previous loop pass ended, for how late the next one is (`tickLoop`). */
  private passEnded = -Infinity;
  /**
   * One loop pass, then a fresh step budget for the next 10 ms: rollbacks in packet handlers until then draw on it too.
   * `dependencies.schedule` drives this every 10 ms in a page; a deterministic test drives it directly. A pass that
   * comes late (two or more whole intervals), because the page spent the gap since the last one painting, runs in a
   * window as large as the intervals that passed (at most `CATCHUP_PASSES`): a window sized for 10 ms would let the world fall further behind
   * the clock on every such pass, so this device's own entries, stamped for the clock's tick, would apply ever later.
   * The gap runs from the end of the last pass, so a pass's own steps never make the next window larger.
   */
  tickLoop(): void {
    const gap = this.deps.now() - this.passEnded;
    const late = Number.isFinite(gap)
      ? Math.min(CATCHUP_PASSES, Math.floor(gap / LOOP_MS))
      : 1;
    if (late > 1)
      this.world?.refill(CATCHUP_STEPS * late, {
        ...this.windowTime,
        ms: CATCHUP_MS * late,
      });
    // A pass that throws after advancing must still open the next window, or the world would never step again.
    try {
      this.tickPass();
    } finally {
      this.world?.refill(CATCHUP_STEPS, this.windowTime);
      this.passEnded = this.deps.now();
    }
  }
  private hasWorldCandidate(candidates: readonly string[]): boolean {
    return candidates.some(
      (id) => this.transport!.linked(id) && !this.saidNoWorld(id),
    );
  }
  private recoverWorld(now: number): void {
    // Creator included: a room whose members all connected together has no world anywhere until every linked peer has said so.
    const candidates = this.members.compatible();
    if (!this.sync.requesting && this.hasWorldCandidate(candidates))
      this.requestSnapshot();
    if (this.creator && this.transport && !this.sync.requesting)
      this.openOrAwaitWorld(candidates, this.transport, now);
    if (this.staleRequest(now)) this.retrySnapshot();
    else if (
      !this.sync.requesting &&
      !this.creator &&
      now - this.welcomeAt > SNAPSHOT_RETRY_MS
    ) {
      this.waitForHost(candidates);
    }
    this.retryJoin(now);
  }
  private waitForHost(candidates: readonly string[]): void {
    // Nobody compatible can serve the game and a linked member was refused for its rules: that is why this page
    // waits, and it stays on screen (the notice at the hello is gone after a few seconds).
    const refused = [...this.members].some(
      ([id, member]) => member.refused && this.transport!.linked(id),
    );
    this.status.recurring(
      refused && !this.hasWorldCandidate(candidates)
        ? this.mismatchStatus(true)
        : fill(this.text.waitingForHost, {
            peer: this.transport!.explain(this.hostId),
          }),
    );
  }
  private openOrAwaitWorld(
    candidates: string[],
    transport: RoomTransport,
    now: number,
  ): void {
    // A fresh world is opened only when nobody can have one: the room is empty, or every linked member answered
    // that it holds none. A returning creator with peers waits for their snapshot however long the links take;
    // opening a lobby on a timer would let the authority serve that lobby over the match its peers are playing.
    // Members refused for their rules count as nobody: whatever world they hold is not this game's.
    const linked = candidates.filter((id) => transport.linked(id));
    const nobodyHasIt =
      linked.length > 0 && linked.every((id) => this.saidNoWorld(id));
    if (candidates.length === 0 || nobodyHasIt) {
      this.createWorld(this.settings);
      this.publish();
    } else if (now - this.welcomeAt > FRESH_WORLD_WAIT_MS)
      this.showRecovery(candidates, linked, transport);
  }
  private showRecovery(
    candidates: string[],
    linked: string[],
    transport: RoomTransport,
  ) {
    this.status.recurring(
      fill(this.text.recovering, {
        who: linked.length
          ? this.text.recoverFromOne
          : this.text.recoverFromAll,
        peer: transport.explain(candidates.sort()[0]!),
      }),
    );
  }
  private tickPass(): void {
    const now = this.deps.now();
    this.status.refresh();
    if (this.transport && this.id === "") return;
    this.greetLinkedPeers(now);
    if (this.needsWorld()) {
      this.recoverWorld(now);
      return;
    }
    const world = this.world!;
    const tick = Math.floor(this.clock.tick());
    if (this.staleRequest(now)) this.retrySnapshot();
    this.advanceLocalStreams(world, tick);
    const pass = { tick, now };
    this.advanceWorld(world, pass);
    this.settleAdmission(world);
    if (this.transport) this.serviceLinks(world, pass, this.transport);
    this.publish();
  }
  private advanceLocalStreams(
    world: World<Room, Entry, View, Event, Settings>,
    tick: number,
  ): void {
    this.own().through = Math.max(this.own().through, tick);
    for (const id of this.localPlayerIds) {
      const stream = world.streams.get(id)!;
      stream.through = Math.max(stream.through, tick);
    }
  }
  private greetLinkedPeers(now: number): void {
    for (const [id, member] of this.members) {
      // Once per connection: a link that flaps cannot keep restarting the wait for a member that never sends.
      if (member.linkedAt === -Infinity && this.transport!.linked(id))
        member.linkedAt = now;
      this.greet(id, member);
    }
  }
  private advanceWorld(
    world: World<Room, Entry, View, Event, Settings>,
    { tick, now }: TickPass,
  ): void {
    if (this.hiddenState) {
      // A hidden world completes rollback history it already reached without advancing.
      if (!world.settled) this.deliverEvents(world.advance(world.tick).events);
      return;
    }
    if (!(tick > world.tick || !world.settled)) return;
    if (this.shouldFetchBacklog(world, { tick, now })) {
      if (!this.sync.requesting) this.requestSnapshot();
      return;
    }
    // The budget window (CATCHUP_STEPS, refilled after each pass) paces how far it gets.
    const result = world.advance(tick);
    this.deliverEvents(result.events);
    this.showProgress(result.waitingFor, now);
  }
  private showProgress(waitingFor: string | undefined, now: number) {
    if (waitingFor !== undefined) {
      this.status.recurring(fill(this.text.waitingFor, { name: waitingFor }));
    } else if (!this.sync.diverged)
      this.status.recurring(this.solo ? this.text.solo : this.lagging(now));
  }
  private shouldFetchBacklog(
    world: World<Room, Entry, View, Event, Settings>,
    { tick, now }: TickPass,
  ): boolean {
    // Only ticks the stall rule lets us reach count as a backlog: a world waiting on a member is not behind, and a
    // long stall must end by catching up, never by fetching a snapshot from a peer that waited just as long.
    const reachable = Math.min(tick, world.stallBound().tick),
      behind = this.behind(reachable);
    // A temporary stream stall limits what can be reached, not the actual backlog. Keep the local catch-up grace
    // while the log clock is still far ahead so repaired packets resume stepping rather than another fetch.
    if (!this.behind(tick)) this.sync.releaseCatchUp();
    // Fetched only from someone who can have a newer world: with every source hidden or without one, or after a
    // resync that brought nothing newer, the backlog is caught up here at the step budget.
    return (
      !!this.transport &&
      behind &&
      this.sync.mayFetchBacklog(now) &&
      this.sources().some((id) => !this.saidNoWorld(id))
    );
  }
  private retryJoin(now: number): void {
    if (this.pendingJoin && now - this.pendingJoin.sentAt > JOIN_RETRY_MS)
      this.sendJoin();
  }
  private settleAdmission(
    world: World<Room, Entry, View, Event, Settings>,
  ): void {
    // Admission is a log outcome in solo rooms too. A completed local move must release
    // the pending request before the next seat choice; only network requests need retries.
    if (this.pendingJoin) {
      const own = this.game.seat(world.state, this.id),
        admitted =
          own?.connected === true &&
          (own.watcher === true) === this.pendingJoin.spectator &&
          (this.pendingJoin.spectator ||
            this.pendingJoin.slot === undefined ||
            own.slot === this.pendingJoin.slot ||
            this.game.stage(world.state) !== "lobby") &&
          (!this.pendingJoin.rename ||
            own.name === this.game.seating.seatName(this.pendingJoin.name));
      if (admitted) this.pendingJoin = undefined;
    }
  }
  private serviceLinks(
    world: World<Room, Entry, View, Event, Settings>,
    { tick, now }: TickPass,
    transport: RoomTransport,
  ): void {
    this.repeatPresence(world, now);
    // A hidden page's world is frozen where it hid: it judges nobody and logs nothing for the room (§12).
    if (this.manager && !this.hiddenState) this.management.creatorDuties(now);
    if (!this.creator && !this.hiddenState)
      this.management.actingCreatorDuties(now);
    this.management.settleKick();
    this.lastLoopAt = now;
    const player = this.player();
    if (player && !player.connected) this.absentControls();
    this.retryJoin(now);
    this.updateScreenMode(world.state, player);
    if (this.recorder.owes(tick)) this.sendPackets(now);
    this.repairStreams(world, now, transport);
  }
  private updateScreenMode(room: Room, player: Seat | undefined): void {
    const full =
      this.options.displayOnly === true ||
      !this.game.seating.sharedScreen(this.game.settings(room)) ||
      !player;
    if (full !== this.full) {
      this.full = full;
      for (const [id, member] of this.members) {
        member.helloed = false;
        this.greet(id, member);
      }
    }
  }
  private repeatPresence(
    world: World<Room, Entry, View, Event, Settings>,
    now: number,
  ): void {
    const own = this.game.seat(world.state, this.id);
    if (
      this.hiddenState &&
      this.awayTick !== undefined &&
      now - this.awayAt >= AWAY_REPEAT_MS
    )
      this.awayTick = this.awayEntry();
    else if (
      !this.hiddenState &&
      this.awayTick === undefined &&
      own?.away === true &&
      world.settled &&
      now - this.returnAt >= RETURN_REPEAT_MS
    )
      this.ownReturn(now);
  }
  private repairStreams(
    world: World<Room, Entry, View, Event, Settings>,
    now: number,
    transport: RoomTransport,
  ): void {
    for (const [id, member] of this.members) {
      const stream = world.streams.get(id);
      if (!stream || (!stream.gap && !stream.ahead)) {
        member.gapSince = -Infinity;
        continue;
      }
      if (this.needsStreamSnapshot(member, stream, now)) continue;
      this.requestMissing(id, member, stream, now, transport);
    }
  }

  private needsStreamSnapshot(
    member: Member,
    stream: StreamLog<Entry>,
    now: number,
  ): boolean {
    // A stream whose owner is out of reach (`ahead`) has no gap to nack, but needs the same snapshot: it takes the
    // same throttled path. Once the member no longer counts as heard the asking backs off, but never stops: a
    // replica whose links could not carry a request inside the grace would otherwise be wedged for good.
    const pace =
      !stream.gap && now - member.windowSince > WINDOW_GRACE_MS
        ? WINDOW_GRACE_MS
        : STALLED_GAP_MS;
    if (member.gapSince === -Infinity) member.gapSince = now;
    // Nack repairs a gap within a round trip. One that outlives the owner's retained window (an entry logged
    // before that peer's links could carry packets) can only be closed by a snapshot from a peer that has it.
    else if (now - member.gapSince > pace && !this.sync.requesting) {
      this.requestSnapshot();
      // Only a request that went out uses up the wait: with no link fit to carry one, the next tick tries again.
      if (this.sync.requesting) member.gapSince = now;
      return true;
    }
    return false;
  }
  private lagging(now: number): string {
    const room = this.world!.state;
    for (const [id, member] of this.members) {
      const player = this.game.seat(room, id);
      // A watcher steers nothing, so nobody waits on it and it is not named as lagging.
      if (
        player?.connected &&
        !player.watcher &&
        now - member.lastPacketAt > LAG_INDICATOR_MS &&
        member.lastPacketAt !== -Infinity
      )
        return fill(this.text.lagging, { name: player.name });
    }
    return this.waitingForDisplay(room, now)
      ? this.text.waitingForDisplay
      : this.text.connected;
  }
  private waitingForDisplay(room: Room, now: number): boolean {
    return (
      this.game.seating.sharedScreen(
        this.game.matchSettings
          ? this.game.matchSettings(room)
          : this.game.settings(room),
      ) &&
      !this.full &&
      ![...this.members.values()].some(
        (member) => member.full && now - member.lastPacketAt <= DISCONNECT_MS,
      )
    );
  }
  private retrySnapshot(): void {
    const request = this.sync.request!;
    request.failures++;
    if (request.failures >= SNAPSHOT_FAILURES)
      this.status.notice(this.text.couldNotLoad);
    this.requestSnapshot();
  }
  protected sendPackets(now: number): void {
    if (!this.transport || !this.world) return;
    const tick = Math.floor(this.clock.tick());
    this.recorder.sent(tick);
    const entries = this.own().packetEntries();
    // Nothing is sent to a member refused for its rules: a build without the refusal would take this replica's clock
    // and entries for its own room's, so it must see silence and carry on by its own succession instead.
    for (const [id, member] of this.members)
      if (!member.refused) this.sendPacket(id, member, entries, { now, tick });
  }
  private sendPacket(
    id: string,
    member: Member,
    entries: Packet<Entry>["entries"],
    { now, tick }: TickPass,
    keep: "newest" | "oldest" = "newest",
  ): void {
    const packet = this.makePacket(member, entries, { now, tick });
    try {
      this.transport!.sendFast(id, encodePacketTrimmed(packet, keep));
    } catch {
      /* Even a single entry over the cap is a bug in the entry validator, never a crash. */
    }
  }
  private makePacket(
    member: Member,
    entries: Packet<Entry>["entries"],
    { now, tick }: TickPass,
  ): Packet {
    const hash = this.packetHash(tick);
    return {
      room: this.room,
      from: this.id,
      generation: this.generation,
      through: Math.max(this.own().through, tick),
      lastSeq: this.own().lastSeq,
      entries,
      sentAt: wrapMs(now),
      ...this.echoFor(member, now),
      clockTick: Math.max(0, this.clock.tick()),
      hash,
    };
  }
  private packetHash(tick: number): Packet["hash"] {
    const hash =
      tick % this.timing.hashInterval === 0 &&
      tick - this.timing.hashLag <= this.world!.completeTick()
        ? this.world!.hashAt(tick - this.timing.hashLag)
        : undefined;
    return hash === undefined ? null : [tick - this.timing.hashLag, hash];
  }
  private echoFor(member: Member, now: number) {
    return {
      echoSentAt: member.lastSentAt,
      echoHeld: member.lastSentAt
        ? Math.max(0, Math.round(now - member.lastSentReceivedAt)) >>> 0
        : 0,
    };
  }
  /** Consumer failures never abort simulation, peer delivery or the rest of an event batch. */
  private deliver(kind: keyof Callbacks, callback: () => void): boolean {
    try {
      callback();
      return true;
    } catch (error) {
      if (this.options.callbackError) {
        try {
          this.options.callbackError(kind, error);
        } catch (reporterError) {
          console.error(
            `${this.game.id}: ${kind} callback and error reporter failed`,
            error,
            reporterError,
          );
        }
      } else console.error(`${this.game.id}: ${kind} callback failed`, error);
      return false;
    }
  }
  private publish(): void {
    const frame = this.world?.view()[0];
    if (!frame || frame === this.lastFrame) return;
    if (
      this.deliver("state", () =>
        this.callbacks.state(frame, this.game.settings(this.world!.state)),
      )
    )
      this.lastFrame = frame;
  }
  /**
   * What to draw now, for a game's presentation to place in time: the two newest simulated ticks, the fractional tick
   * to show (one log tick behind the clock) and how far the clock is past it, which a game may use to lead its local
   * player. The runtime says when; it does not interpolate or predict.
   *
   * The clock counts log ticks and the frames' `tick` is the game's clock, which a log tick can advance by several
   * steps. The fraction of the way from the older frame's log tick to the newer one's is the
   * same fraction of the way between their game ticks, so a game running several steps per log tick is drawn that
   * many times faster while the clock keeps its one rate.
   */
  frameTiming(): FrameTiming<View> | undefined {
    const frames = this.world?.view();
    const newer = frames?.[0];
    if (!newer) return undefined;
    const older = frames[1],
      clock = this.clock.tick();
    const { at, presentation } = this.presentationTime(newer, older, clock);
    return {
      revision: this.snapshotRevision + this.world!.revision,
      ...(older ? { older } : {}),
      newer,
      tick: presentation,
      lead: Math.max(0, Math.min(1, clock - at)),
    };
  }
  private presentationTime(
    newer: Frame<View>,
    older: Frame<View> | undefined,
    clock: number,
  ) {
    const at = Math.max(
        older?.logTick ?? newer.logTick,
        Math.min(newer.logTick, clock - 1),
      ),
      span = older ? newer.logTick - older.logTick : 0,
      presentation =
        older && span > 0
          ? older.tick +
            ((at - older.logTick) / span) * (newer.tick - older.tick)
          : newer.tick;
    return { at, presentation };
  }
  /**
   * The game's clock (what the frames carry) at the newest log tick every connected member's input is confirmed
   * through, so no rollback can change state up to it.
   */
  confirmedTick(): number {
    return this.world ? this.world.confirmedGameTick() : -1;
  }
  /** Detached, cached view of final retained history; unavailable while no snapshot is confirmed. */
  confirmedFrame(): Frame<View> | undefined {
    return this.world?.confirmedFrame();
  }
  private streamMetrics(): RuntimeMetrics["streams"] {
    return Object.fromEntries(
      [...(this.world?.streams ?? [])].map(([id, stream]) => [
        id,
        {
          generation: stream.generation,
          contiguous: stream.contiguous,
          lastSeq: stream.lastSeq,
          through: stream.through,
          complete: stream.completeThrough(),
          gap: stream.gap,
          base: stream.baseTick,
          rejected: this.members.get(id)?.rejected ?? 0,
        },
      ]),
    );
  }
  private peerMetrics(now: number) {
    return {
      rtt: Object.fromEntries(
        [...this.members]
          .filter(([, member]) => member.rttMs !== undefined)
          .map(([id, member]) => [id, member.rttMs!]),
      ),
      heard: Object.fromEntries(
        [...this.members]
          .filter(([, member]) => member.lastPacketAt !== -Infinity)
          .map(([id, member]) => [id, Math.round(now - member.lastPacketAt)]),
      ),
    };
  }
  metrics(): RuntimeMetrics {
    const streams = this.streamMetrics();
    const now = this.deps.now();
    return {
      tick: this.tick,
      clockTick: this.clock.tick(),
      ...this.worldMetrics(),
      ...this.peerMetrics(now),
      clock: this.clock.diagnostics(),
      sentBytes: this.transport?.sentBytes ?? 0,
      snapshotRequest: this.sync.requesting,
      mismatches: this.sync.mismatchCount,
      hashChecks: this.sync.hashChecks,
      refused: this.refusedPeers(),
      stall: this.world?.stallBound() ?? { tick: Infinity },
      streams,
    };
  }
  private worldMetrics() {
    return {
      rollbacks: this.world?.rollbacks ?? 0,
      rollbackTicks: this.world?.rollbackTicks ?? 0,
      steps: this.world?.steps ?? 0,
      settled: this.world?.settled ?? true,
    };
  }
  private refusedPeers() {
    return [...this.members]
      .filter(([, member]) => member.refused)
      .map(([id]) => id)
      .sort();
  }
}
