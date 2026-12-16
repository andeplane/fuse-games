import type { EntryRules, LogEntry, RollbackGame, RoomClock } from "./game.js";
import { packMessage, unpackMessage } from "./packet.js";
import type { World } from "./rollback.js";
import { StreamLog, PACKET_ENTRIES, type StreamBase } from "./stream.js";
import { memberId, uint32 } from "./wire.js";
import { DEFAULT_LOG_TIMING, logTiming, type LogTiming } from "./timing.js";

export const SNAPSHOT_CHUNK_BYTES = 16_000,
  MAX_SNAPSHOT_BYTES = 3_400_000,
  MAX_SNAPSHOT_ENTRIES = 512;
export interface SnapshotChunk {
  type: "snapshot";
  tick: number;
  rules: string;
  room: number;
  chunk: number;
  total: number;
  data: string;
}
export interface SnapshotStream<Entry extends LogEntry = LogEntry> {
  id: string;
  generation: number;
  seq: number;
  /** The stream's ordinal floor at the snapshot tick (Fuse Riders: the press gesture id). */
  ordinal: number;
  entries: Entry[];
}
export interface DecodedSnapshot<Room, Entry extends LogEntry = LogEntry> {
  state: Room;
  streams: SnapshotStream<Entry>[];
}

/** Replay the bounded chunks that follow a snapshot's base tick. */
export function replaySnapshotTail<Entry extends LogEntry>(
  log: StreamLog<Entry>,
  entries: readonly Entry[],
  tick: number,
  window: { localTick: () => number; lastSeq?: number },
): boolean {
  for (let offset = 0; offset < entries.length; offset += PACKET_ENTRIES) {
    const part = entries.slice(offset, offset + PACKET_ENTRIES);
    if (
      log.receive(
        part,
        window.lastSeq ?? part.at(-1)![0],
        tick,
        window.localTick(),
        tick,
      ).status !== "accepted"
    )
      return false;
  }
  return true;
}

interface ReplayWorld<Entry extends LogEntry> {
  stream(id: string, generation: number, base: StreamBase): StreamLog<Entry>;
}
interface SnapshotReplay<Entry extends LogEntry> {
  world: ReplayWorld<Entry>;
  tick: number;
  id: string;
  generation: number;
  replayLeadTicks: number;
  clockTick: () => number;
}

function restorePeers<Entry extends LogEntry>(
  { world, tick, id, generation, replayLeadTicks }: SnapshotReplay<Entry>,
  streams: readonly SnapshotStream<Entry>[],
): boolean {
  for (const stream of streams) {
    // My own current stream is rebuilt below with its continuity; my retired generations (the previous page's entries before
    // its presence switched) install like anyone else's, and the own-stream creation then retires them in order.
    if (stream.id === id && stream.generation >= generation) continue;
    const log = world.stream(stream.id, stream.generation, {
      seq: stream.seq,
      tick,
      ordinal: stream.ordinal,
    });
    if (
      !replaySnapshotTail(log, stream.entries, tick, {
        localTick: () => tick + replayLeadTicks,
      })
    )
      return false;
  }
  return true;
}

function restoreOwn<Entry extends LogEntry>(
  { world, tick, id, generation, clockTick }: SnapshotReplay<Entry>,
  previous: StreamLog<Entry> | undefined,
) {
  // The own stream keeps its seq numbering: peers already hold everything up to lastSeq, and entries after the
  // snapshot tick are re-applied here so this replica and its peers keep folding the same log.
  const base =
    previous?.generation === generation
      ? previous.baseAt(tick)
      : { seq: 0, tick, ordinal: 0 };
  const own = world.stream(id, generation, {
    seq: base.seq,
    tick,
    ordinal: base.ordinal,
  });
  const carried =
    previous?.generation === generation
      ? previous.entriesAfter(base.seq, tick)
      : [];
  if (
    !replaySnapshotTail(own, carried, tick, {
      localTick: () => Math.max(tick, Math.floor(clockTick())),
      lastSeq: previous?.lastSeq,
    })
  ) {
    return undefined;
  }
  own.lastSeq = Math.max(own.lastSeq, previous?.lastSeq ?? 0);
  return { hasLocalTail: carried.length > 0 };
}

/** Populate only a fresh world. A refusal in either tail leaves the live replica intact. */
export function restoreStreams<Entry extends LogEntry>(
  replay: SnapshotReplay<Entry>,
  streams: readonly SnapshotStream<Entry>[],
  previous: StreamLog<Entry> | undefined,
) {
  if (!restorePeers(replay, streams)) return undefined;
  return restoreOwn(replay, previous);
}

/** Validate replay metadata with the same stream rules used for live packets, before touching a world. */
export function restoreSnapshotStream<Entry extends LogEntry>(
  rules: import("./game.js").EntryRules<Entry>,
  stream: SnapshotStream<Entry>,
  tick: number,
  localTick: number | undefined = undefined,
  lastSeq = stream.entries.at(-1)?.[0] ?? stream.seq,
  timing: Readonly<LogTiming> = DEFAULT_LOG_TIMING,
): StreamLog<Entry> | undefined {
  const log = new StreamLog(
    rules,
    stream.generation,
    {
      seq: stream.seq,
      tick,
      ordinal: stream.ordinal,
    },
    timing,
  );
  const replayTick = localTick ?? tick + timing.replayLeadTicks;
  if (
    !replaySnapshotTail(log, stream.entries, tick, {
      localTick: () => replayTick,
    })
  )
    return undefined;
  log.lastSeq = Math.max(log.lastSeq, lastSeq);
  return log;
}

const toBase64 = (bytes: Uint8Array): string => {
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(text);
};
const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/**
 * The whole world at the sender's servable tick (complete for every member) plus every stream's entries after it, in
 * ≤16 KB chunks. The message is `[rules, room, tick, ...leading game fields, streams, hash, ...trailing game fields]`,
 * split at `checkpoint.leading` (Fuse Riders added its spectators after the hash, and the bytes stay as they were).
 */
export function encodeSnapshot<
  Room extends RoomClock,
  Entry extends LogEntry,
  View extends { tick: number },
  Event,
  Settings,
>(
  world: World<Room, Entry, View, Event, Settings>,
  room: number,
): SnapshotChunk[] {
  const game = world.game;
  const { state, tick } = world.servable();
  const encodeStream = (id: string, stream: StreamLog<Entry>) => {
    const base = stream.baseAt(tick);
    return [
      id,
      stream.generation,
      base.seq,
      base.ordinal,
      stream.entriesAfter(base.seq, tick).slice(0, MAX_SNAPSHOT_ENTRIES),
    ];
  };
  // Retired generations first, so a joiner installing in order ends with the current stream; only those with entries left to replay travel.
  const streams = [
    ...world
      .retiredStreams()
      .filter(
        ({ stream }) =>
          stream.entriesAfter(stream.baseAt(tick).seq, tick).length,
      )
      .map(({ id, stream }) => encodeStream(id, stream)),
    ...[...world.streams].map(([id, stream]) => encodeStream(id, stream)),
  ];
  const fields = game.checkpoint.encode(state),
    leading = game.checkpoint.leading;
  const bytes = packMessage([
    game.rules,
    room,
    tick,
    ...fields.slice(0, leading),
    streams,
    game.hash(state),
    ...fields.slice(leading),
  ]);
  if (bytes.byteLength > MAX_SNAPSHOT_BYTES)
    throw new Error("Snapshot too large");
  // One base64 text split by characters: chunking the bytes first would leave padding in the middle.
  const text = toBase64(bytes),
    span = Math.ceil((SNAPSHOT_CHUNK_BYTES * 4) / 3),
    total = Math.max(1, Math.ceil(text.length / span));
  return Array.from({ length: total }, (_, chunk) => ({
    type: "snapshot",
    tick,
    rules: game.rules,
    room,
    chunk,
    total,
    data: text.slice(chunk * span, (chunk + 1) * span),
  }));
}

function validChunkData(message: SnapshotChunk): boolean {
  return (
    uint32(message.chunk) &&
    uint32(message.total) &&
    message.total > 0 &&
    message.chunk < message.total &&
    typeof message.data === "string" &&
    message.data.length <= SNAPSHOT_CHUNK_BYTES * 2
  );
}

/** Reassembles one snapshot at a time; any inconsistency drops the partial transfer. */
export class SnapshotAssembler {
  private parts: string[] = [];
  private tick = -1;
  private total = 0;
  constructor(
    private readonly game: { readonly rules: string },
    private readonly room: number,
  ) {}
  reset(): void {
    this.parts = [];
    this.tick = -1;
    this.total = 0;
  }
  private malformed(message: SnapshotChunk): boolean {
    return (
      !message ||
      typeof message !== "object" ||
      message.type !== "snapshot" ||
      message.rules !== this.game.rules ||
      message.room !== this.room ||
      !uint32(message.tick) ||
      !validChunkData(message)
    );
  }
  accept(raw: unknown): { tick: number; bytes: Uint8Array } | undefined {
    const message = raw as SnapshotChunk;
    if (this.malformed(message)) {
      this.reset();
      return;
    }
    if (message.chunk === 0) {
      this.reset();
      this.tick = message.tick;
      this.total = message.total;
    } else if (
      message.tick !== this.tick ||
      message.total !== this.total ||
      message.chunk !== this.parts.length
    ) {
      this.reset();
      return;
    }
    if (this.total * SNAPSHOT_CHUNK_BYTES > MAX_SNAPSHOT_BYTES * 1.4) {
      this.reset();
      return;
    }
    this.parts.push(message.data);
    if (this.parts.length < this.total) return;
    const text = this.parts.join(""),
      tick = this.tick;
    this.reset();
    try {
      const bytes = fromBase64(text);
      return bytes.byteLength <= MAX_SNAPSHOT_BYTES
        ? { tick, bytes }
        : undefined;
    } catch {
      return;
    }
  }
}

/** Every field is checked against the game it describes before anything is installed. */
export function decodeSnapshot<
  Room extends RoomClock,
  Entry extends LogEntry,
  View extends { tick: number },
  Event,
  Settings,
>(
  game: RollbackGame<Room, Entry, View, Event, Settings>,
  bytes: Uint8Array,
  room: number,
): DecodedSnapshot<Room, Entry> | undefined {
  let value: unknown;
  try {
    value = unpackMessage(bytes);
  } catch {
    return;
  }
  const leading = game.checkpoint.leading;
  if (
    !Array.isArray(value) ||
    value.length < 5 + leading ||
    value[0] !== game.rules ||
    value[1] !== room ||
    !uint32(value[2])
  )
    return;
  const tick = value[2],
    rawStreams: unknown = value[3 + leading],
    hash: unknown = value[4 + leading];
  if (!Array.isArray(rawStreams) || typeof hash !== "string") return;
  const state = game.checkpoint.decode(
    [...value.slice(3, 3 + leading), ...value.slice(5 + leading)],
    tick,
  );
  if (!state || state.tick !== tick || game.hash(state) !== hash) return;
  const streams = decodeStreams(game, rawStreams, tick);
  if (!streams) return;
  return { state, streams };
}

function decodeStreams<Entry extends LogEntry>(
  game: EntryRules<Entry> & { readonly tickMs?: number },
  rawStreams: readonly unknown[],
  tick: number,
) {
  const streams: SnapshotStream<Entry>[] = [];
  const generations = new Map<string, number>();
  const seen = new Set<string>();
  for (const raw of rawStreams) {
    const stream = decodeStream(game, raw, seen);
    if (!stream) return;
    const { id, generation } = stream;
    const previousGeneration = generations.get(id);
    if (previousGeneration !== undefined && previousGeneration >= generation)
      return;
    generations.set(id, generation);
    seen.add(`${id}:${generation}`);
    if (
      !restoreSnapshotStream(
        game,
        stream,
        tick,
        undefined,
        undefined,
        logTiming(game.tickMs),
      )
    )
      return;
    streams.push(stream);
  }
  return streams;
}

function decodeStream<Entry extends LogEntry>(
  game: EntryRules<Entry>,
  raw: unknown,
  seen: ReadonlySet<string>,
): SnapshotStream<Entry> | undefined {
  if (!Array.isArray(raw) || raw.length !== 5) return;
  const [id, generation, seq, ordinal, entries] = raw;
  // One stream per member and generation; a member's retired generations precede its current one.
  if (
    !memberId(id) ||
    !uint32(generation) ||
    seen.has(`${id}:${generation}`) ||
    !uint32(seq) ||
    !uint32(ordinal) ||
    !Array.isArray(entries) ||
    entries.length > MAX_SNAPSHOT_ENTRIES
  )
    return;
  if (!orderedEntries(game, entries, seq)) return;
  return { id, generation, seq, ordinal, entries };
}

function orderedEntries<Entry extends LogEntry>(
  game: EntryRules<Entry>,
  entries: unknown[],
  previous: number,
): entries is Entry[] {
  for (const entry of entries) {
    if (!game.isEntry(entry) || entry[0] <= previous) return false;
    previous = entry[0];
  }
  return true;
}
