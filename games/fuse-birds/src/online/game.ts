import {
  ACTION,
  BOT,
  applyManagementTick,
  defaultText,
  isManagementEntry,
  uint32,
  type LifecycleHooks,
  type ManagedRoom,
  type ManagementEntry,
  type RollbackGame,
  type SeatRecord,
  type Stage,
  type StreamEntries,
  entriesForGeneration,
} from "fuse-netcode";
import {
  advance,
  createMatch,
  getView,
  hashState,
  isAction,
  RULES,
  type Action,
  type Fact,
  type Match,
} from "../engine/index.js";
import type { WorldView } from "../engine/view.js";
import { encodeMatch, decodeMatch } from "./terrain-wire.js";
import { birdsResults } from "./result.js";
import type { HistoryReceipt } from "fuse-platform/history-api";
import {
  validId,
  validName,
  readSeats,
  readDecision,
  readHistory,
  validHead,
  type RoomHead,
} from "./room-wire.js";

export interface BirdsSettings {
  display: boolean;
}
export const DEFAULT_SETTINGS: BirdsSettings = { display: false };
export interface BirdsRoom extends ManagedRoom<BirdsSettings> {
  tick: number;
  matchId: string;
  stage: Stage;
  startedAt: number;
  match: Match | null;
  /** Frozen at the deciding tick; later lobby membership cannot rewrite a receipt. */
  decided: { tick: number; finishers: string[] } | null;
  history: HistoryReceipt[];
}
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: 0,
  matchId: string,
  action: Action,
];
export type BirdsEntry = ManagementEntry<BirdsSettings> | PlayEntry;
export interface BirdsView {
  tick: number;
  stage: Stage;
  world: WorldView | null;
  seats: SeatRecord[];
  decided: BirdsRoom["decided"];
  history: readonly HistoryReceipt[];
}
export function seatName(raw: string): string | undefined {
  const value = Array.from(raw.trim()).slice(0, 24).join("");
  return validName(value) ? value : undefined;
}
export function parseSettings(raw: unknown): BirdsSettings | undefined {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).length !== 1 ||
    !("display" in raw) ||
    typeof raw.display !== "boolean"
  )
    return;
  return { display: raw.display };
}
export function isBirdsEntry(raw: unknown): raw is BirdsEntry {
  if (
    isManagementEntry<BirdsSettings>(raw, {
      name: validName,
      avatar: (x) => x === "owl",
      settings: (x) => !!parseSettings(x),
      capacity: 5,
    })
  )
    return raw[2] !== BOT && (raw[2] !== ACTION || validId(raw[4]));
  return (
    Array.isArray(raw) &&
    raw.length === 5 &&
    uint32(raw[0]) &&
    raw[0] > 0 &&
    uint32(raw[1]) &&
    raw[1] > 0 &&
    raw[2] === 0 &&
    validId(raw[3]) &&
    isAction(raw[4])
  );
}
export function orderedSeats(room: BirdsRoom): SeatRecord[] {
  return [...room.seats.values()].sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
function start(room: BirdsRoom, id: string): void {
  const players = orderedSeats(room).filter((p) => !p.watcher && p.connected);
  if (players.length < 2 || players.some((p) => p.bot)) return;
  let seed = 2166136261;
  for (const char of id)
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  room.match = createMatch(
    id,
    seed,
    players.map((p) => ({ id: p.id, name: p.name, slot: p.slot })),
    (room.match?.round ?? 0) + 1,
  );
  room.matchId = id;
  room.decided = null;
  room.startedAt = room.tick;
  room.stage = "running";
}
const lifecycle: LifecycleHooks<BirdsRoom, BirdsSettings> = {
  stage: (room) => room.stage,
  maxWatchers: 8,
  parseSettings,
  start,
  rematch: start,
  lobby(room, id) {
    room.matchId = id;
    room.match = null;
    room.decided = null;
    room.startedAt = 0;
    room.stage = "lobby";
  },
};
function activeActions(
  room: BirdsRoom,
  streams: ReadonlyMap<string, StreamEntries<BirdsEntry>>,
  tick: number,
) {
  const actions: Action[] = [];
  if (room.match && room.stage === "running") {
    const player = room.match.players[room.match.active]!,
      seat = room.seats.get(player.id),
      stream = streams.get(player.id);
    const entries = entriesForGeneration(stream, seat?.generation);
    if (seat?.connected && !seat.watcher)
      for (const entry of entries) {
        if (
          entry[1] === tick &&
          entry[2] === 0 &&
          entry[3] === room.matchId &&
          entry[4].actor === player.id &&
          actions.length < 32
        )
          actions.push(entry[4]);
      }
  }
  return actions;
}

export function foldTick(
  room: BirdsRoom,
  creator: string,
  streams: ReadonlyMap<string, StreamEntries<BirdsEntry>>,
): Fact[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creator, streams, lifecycle);
  const actions = activeActions(room, streams, tick);
  const facts = room.match ? advance(room.match, actions) : [];
  if (room.match?.phase === "over" && !room.decided) {
    room.decided = {
      tick,
      finishers: room.match.players
        .filter((player) => {
          const seat = room.seats.get(player.id);
          return seat?.connected && !seat.watcher && !seat.bot;
        })
        .map((player) => player.id)
        .sort(),
    };
    room.history.push(
      ...birdsResults({
        tick: tick * 3,
        stage: "over",
        world: getView(room.match),
        seats: [],
        decided: room.decided,
        history: [],
      }),
    );
    room.history = room.history.slice(-64);
  }
  if (room.match?.phase === "over" || room.match?.phase === "fault")
    room.stage = "over";
  room.tick = tick;
  return facts;
}
function roomFields(room: BirdsRoom): unknown[] {
  return [
    [
      room.matchId,
      room.stage,
      room.startedAt,
      room.decided && [room.decided.tick, [...room.decided.finishers]],
      structuredClone(room.history),
    ],
    orderedSeats(room).map((s) => [
      s.id,
      s.name,
      s.slot,
      s.avatarId,
      s.connected,
      !!s.watcher,
      s.generation,
      !!s.away,
    ]),
    { ...room.settings },
  ];
}
export function encodeRoom(room: BirdsRoom): unknown[] {
  return [...roomFields(room), room.match ? encodeMatch(room.match) : null];
}
function consistentRoom(
  head: RoomHead,
  match: Match | null,
  tick: number,
  seats: BirdsRoom["seats"],
) {
  if (head[1] === "lobby") return match === null && head[2] === 0;
  if (
    !match ||
    match.rules !== RULES ||
    match.id !== head[0] ||
    match.tick !== tick - head[2]
  )
    return false;
  if (
    head[1] === "running" &&
    match.players.some(
      (p) =>
        !seats.has(p.id) ||
        seats.get(p.id)!.watcher ||
        seats.get(p.id)!.slot !== p.slot,
    )
  )
    return false;
  if (
    (head[1] === "over") !==
    (match.phase === "over" || match.phase === "fault")
  )
    return false;
  return true;
}

export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): BirdsRoom | undefined {
  if (!uint32(tick) || fields.length !== 4) return;
  const [head, rawSeats, rawSettings, rawMatch] = fields;
  if (!validHead(head, tick)) return;
  const settings = parseSettings(rawSettings);
  if (!settings || !Array.isArray(rawSeats) || rawSeats.length > 13) return;
  const seats = readSeats(rawSeats);
  if (!seats) return;
  const match = rawMatch === null ? null : decodeMatch(rawMatch);
  if (match === undefined) return;
  const decided = readDecision(head[3], match, tick);
  if (decided === undefined) return;
  if ((match?.phase === "over") !== (decided !== null)) return;
  const history = readHistory(head[4], tick);
  if (!history) return;
  if (!consistentRoom(head, match, tick, seats)) return;
  return {
    tick,
    matchId: head[0],
    stage: head[1],
    startedAt: head[2],
    settings,
    seats,
    match,
    decided,
    history,
  };
}
export function hashRoom(room: BirdsRoom): string {
  const encoded = [
    ...roomFields(room),
    room.match ? hashState(room.match) : null,
  ];
  const value = JSON.stringify(
    [room.tick, ...encoded],
    (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          )
        : value,
  );
  let a = 2166136261,
    b = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b ^ value.charCodeAt(i), 0x85ebca6b);
  }
  return (
    (a >>> 0).toString(16).padStart(8, "0") +
    (b >>> 0).toString(16).padStart(8, "0")
  );
}
export const birdsGame: RollbackGame<
  BirdsRoom,
  BirdsEntry,
  BirdsView,
  Fact,
  BirdsSettings
> = {
  id: "fuse-birds",
  rules: `${RULES}-snapshot3`,
  isEntry: isBirdsEntry,
  createRoom: (matchId, settings) => ({
    tick: 0,
    matchId,
    settings: { ...settings },
    seats: new Map(),
    startedAt: 0,
    stage: "lobby",
    match: null,
    decided: null,
    history: [],
  }),
  createTicker: () => foldTick,
  scope: (room) => ({ matchId: room.matchId, round: room.match?.round ?? 1 }),
  clock: (room) => room.tick * 3,
  steps: () => 3,
  maxSteps: 3,
  view: (room) => ({
    tick: room.tick * 3,
    stage: room.stage,
    world: room.match ? getView(room.match) : null,
    seats: orderedSeats(room).map((s) => ({ ...s })),
    decided: room.decided && structuredClone(room.decided),
    history: structuredClone(room.history),
  }),
  hash: hashRoom,
  checkpoint: { leading: 3, encode: encodeRoom, decode: decodeRoom },
  members: orderedSeats,
  seat: (room, id) => room.seats.get(id),
  stage: (room) => room.stage,
  settings: (room) => room.settings,
  seating: {
    capacity: 5,
    maxWatchers: 8,
    seatName,
    isAvatar: (value): value is string => value === "owl",
    defaultAvatar: "owl",
    parseSettings,
    soloSettings: (settings) => ({ ...settings, display: false }),
    sharedScreen: (settings) => settings.display,
    botId: () => "unsupported-bot",
    botName: () => "Bot",
    solo: { name: "You", bots: 1 },
  },
  text: defaultText,
};
