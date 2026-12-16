import {
  applyManagementTick,
  defaultText,
  hasLogPosition,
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
  createArena,
  control,
  RULES,
  type ArenaState,
  type Impact,
  type Steering,
} from "../engine/state.js";
import { botControl } from "../engine/bots.js";
import { isAvatar } from "../engine/avatars.js";
import { step } from "../engine/step.js";
import {
  decodeArena,
  encodeArena,
  integer,
  matchId,
  validId,
  validName,
} from "../engine/codec.js";
import { view, type BallView } from "../engine/view.js";
import { isMapId, type MapId } from "../engine/maps.js";
import { parseHistoryResult } from "fuse-platform/history-api";
import type { MatchResult } from "fuse-platform";
import { activityResult, parseBallHistoryPlayer } from "./activity.js";
export interface BallHistoryReceipt {
  tick: number;
  result: MatchResult;
}

export interface Settings {
  display: boolean;
  mapId: MapId;
}
export const DEFAULT_SETTINGS: Settings = { display: false, mapId: "classic" };
export interface BallRoom extends ManagedRoom<Settings> {
  tick: number;
  matchId: string;
  stage: Stage;
  arena: ArenaState | null;
  /** Human seats present at the deciding tick, frozen across later joins/leaves. */
  finishers: string[] | null;
  history: BallHistoryReceipt[];
}
export interface RoomView extends BallView {
  stage: Stage;
  players: SeatRecord[];
  finishers: string[] | null;
  history: BallHistoryReceipt[];
}
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: 0,
  match: string,
  steer: Steering,
  radial: Steering,
  launch: boolean,
];
export type BallEntry = PlayEntry | ManagementEntry<Settings>;
export function parseSettings(raw: unknown): Settings | undefined {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).length !== 2 ||
    !("display" in raw) ||
    typeof raw.display !== "boolean" ||
    !("mapId" in raw) ||
    !isMapId(raw.mapId)
  )
    return;
  return { display: raw.display, mapId: raw.mapId };
}
const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  memberKey: validId,
  matchKey: matchId,
  capacity: 5,
};
export function isEntry(raw: unknown): raw is BallEntry {
  if (isManagementEntry(raw, payloads)) return true;
  return (
    hasLogPosition(raw) &&
    raw.length === 7 &&
    raw[2] === 0 &&
    matchId(raw[3]) &&
    [-1, 0, 1].some((value) => value === raw[4]) &&
    [-1, 0, 1].some((value) => value === raw[5]) &&
    typeof raw[6] === "boolean"
  );
}
export const seats = (room: BallRoom): SeatRecord[] =>
  [...room.seats.values()].sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
export function createRoom(id: string, settings: Settings): BallRoom {
  return {
    tick: 0,
    matchId: id,
    stage: "lobby",
    settings: { ...settings },
    seats: new Map(),
    arena: null,
    finishers: null,
    history: [],
  };
}
function start(room: BallRoom, id: string): void {
  const players = seats(room).filter(
    (s) => !s.watcher && (s.connected || s.bot),
  );
  if (players.length < 2) return;
  room.matchId = id;
  room.stage = "running";
  room.finishers = null;
  room.arena = createArena(players, room.settings.mapId);
}
const lifecycle: LifecycleHooks<BallRoom, Settings> = {
  stage: (r) => r.stage,
  maxWatchers: 0,
  parseSettings,
  botAvatar: "robot",
  start,
  rematch: start,
  lobby(r, id) {
    r.matchId = id;
    r.stage = "lobby";
    r.arena = null;
    r.finishers = null;
  },
};
function applyInputs(
  room: BallRoom,
  arena: ArenaState,
  {
    streams,
    generations,
    tick,
  }: {
    streams: ReadonlyMap<string, StreamEntries<BallEntry>>;
    generations: ReadonlyMap<string, number | undefined>;
    tick: number;
  },
) {
  for (const base of arena.bases) {
    const seat = room.seats.get(base.id);
    // A refresh may replace a member before any disconnected tick. Never inherit
    // held controls from that member's previous page into its new generation.
    if (generations.get(base.id) !== seat?.generation) {
      base.steer = 0;
      base.radial = 0;
      base.launch = false;
    }
    if (base.bot) {
      control(arena, base.id, botControl(arena, base));
      continue;
    }
    if (!seat?.connected) {
      control(arena, base.id, { steer: 0, radial: 0, launch: false });
      continue;
    }
    const stream = streams.get(base.id);
    const entries = entriesForGeneration(stream, seat.generation);
    for (const entry of entries) {
      if (entry[1] === tick && entry[2] === 0 && entry[3] === room.matchId)
        control(arena, base.id, {
          steer: entry[4],
          radial: entry[5],
          launch: entry[6],
        });
    }
  }
}
function finish(room: BallRoom, arena: ArenaState, tick: number) {
  room.stage = "over";
  room.finishers = arena.bases
    .filter((base) => !base.bot && room.seats.get(base.id)?.connected)
    .map((base) => base.id)
    .sort();
  const result = activityResult(ballGame.view(room));
  if (result)
    room.history = [
      ...room.history,
      { tick, result: { ...result, round: 1 } },
      { tick, result },
    ].slice(-18);
}
export function foldTick(
  room: BallRoom,
  creator: string,
  streams: ReadonlyMap<string, StreamEntries<BallEntry>>,
): Impact[] {
  const tick = room.tick + 1;
  const generations = new Map(
    [...room.seats].map(([id, seat]) => [id, seat.generation]),
  );
  applyManagementTick(room, tick, creator, streams, lifecycle);
  const arena = room.arena;
  let events: Impact[] = [];
  if (room.stage === "running" && arena) {
    applyInputs(room, arena, { streams, generations, tick });
    events = step(arena);
    if (arena.phase === "over") finish(room, arena, tick);
  }
  room.tick = tick;
  return events;
}
export function encodeRoom(room: BallRoom): unknown[] {
  return [
    room.matchId,
    room.stage,
    room.settings,
    seats(room).map((s) => [
      s.id,
      s.name,
      s.slot,
      s.bot,
      s.connected,
      s.generation ?? null,
      s.away ?? false,
      s.avatarId,
    ]),
    room.arena ? encodeArena(room.arena) : null,
    room.finishers,
    structuredClone(room.history),
  ];
}
function restoreHistory(room: BallRoom, rawHistory: unknown) {
  const tick = room.tick;
  if (!Array.isArray(rawHistory) || rawHistory.length > 18) return;
  for (const raw of rawHistory) {
    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      Object.keys(raw).length !== 2 ||
      !("tick" in raw) ||
      !uint32(raw.tick) ||
      raw.tick > tick ||
      !("result" in raw)
    )
      return;
    const at = raw.tick;
    const result = parseHistoryResult(
      raw.result,
      parseBallHistoryPlayer,
      validId,
      (id) => /^bot-[1-9][0-9]*$/.test(id),
    );
    if (
      !result ||
      room.history.some(
        (receipt) =>
          receipt.tick > at ||
          (receipt.result.matchId === result.matchId &&
            receipt.result.round === result.round),
      )
    )
      return;
    room.history.push({ tick: at, result });
  }
  return true;
}
function validPresence([, , , bot, connected, generation, away]: unknown[]) {
  return (
    typeof bot === "boolean" &&
    typeof connected === "boolean" &&
    (bot ? generation === null : uint32(generation)) &&
    typeof away === "boolean" &&
    (!away || (!bot && !connected))
  );
}
function decodeSeat(s: unknown): SeatRecord | undefined {
  if (
    !Array.isArray(s) ||
    s.length !== 8 ||
    !isAvatar(s[7]) ||
    !validId(s[0]) ||
    !validName(s[1]) ||
    !integer(s[2], 4) ||
    !validPresence(s)
  )
    return;
  return {
    id: s[0],
    name: s[1],
    slot: s[2],
    bot: s[3],
    connected: s[4],
    avatarId: s[7],
    ...(s[5] === null ? {} : { generation: s[5] }),
    ...(s[6] ? { away: true } : {}),
  };
}
function restoreSeats(room: BallRoom, rawSeats: unknown[]) {
  const slots = new Set<number>();
  for (const raw of rawSeats) {
    const seat = decodeSeat(raw);
    if (!seat || room.seats.has(seat.id) || slots.has(seat.slot)) return;
    slots.add(seat.slot);
    room.seats.set(seat.id, seat);
  }
  return true;
}
function restoreArena(room: BallRoom, rawArena: unknown) {
  const { stage, tick } = room;
  if (stage === "lobby") {
    if (rawArena !== null) return;
  } else {
    const arena = decodeArena(rawArena);
    if (
      !arena ||
      arena.tick > tick ||
      (stage === "over") !== (arena.phase === "over")
    )
      return;
    if (
      stage === "running" &&
      arena.bases.some((b) => {
        const s = room.seats.get(b.id);
        return !s || s.slot !== b.slot || s.bot !== b.bot;
      })
    )
      return;
    room.arena = arena;
  }
  return true;
}
function restoreFinishers(room: BallRoom, rawFinishers: unknown) {
  const { stage } = room;
  if (stage === "over") {
    if (
      !Array.isArray(rawFinishers) ||
      rawFinishers.length > 5 ||
      !rawFinishers.every(
        (id, i) =>
          typeof id === "string" &&
          room.arena!.bases.some((base) => base.id === id && !base.bot) &&
          (!i || rawFinishers[i - 1] < id),
      )
    )
      return;
    room.finishers = [...rawFinishers];
  } else if (rawFinishers !== null) return;
  return true;
}
export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): BallRoom | undefined {
  if (fields.length !== 7 || !uint32(tick)) return;
  const [id, stage, rawSettings, rawSeats, rawArena, rawFinishers, rawHistory] =
    fields;
  const settings = parseSettings(rawSettings);
  if (
    !matchId(id) ||
    !settings ||
    (stage !== "lobby" && stage !== "running" && stage !== "over") ||
    !Array.isArray(rawSeats) ||
    rawSeats.length > 5
  )
    return;
  const room = createRoom(id, settings);
  room.tick = tick;
  room.stage = stage;
  if (
    !restoreHistory(room, rawHistory) ||
    !restoreSeats(room, rawSeats) ||
    !restoreArena(room, rawArena) ||
    !restoreFinishers(room, rawFinishers)
  )
    return;
  return room;
}
export function hashRoom(room: BallRoom): string {
  const text = JSON.stringify([room.tick, ...encodeRoom(room)]);
  let a = 0x811c9dc5,
    b = 0x12345678;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619) >>> 0;
    b = Math.imul(b ^ text.charCodeAt(i), 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
export const ballGame: RollbackGame<
  BallRoom,
  BallEntry,
  RoomView,
  Impact,
  Settings
> = {
  id: "ball-bros",
  rules: `${RULES}-history-1`,
  isEntry,
  createRoom,
  createTicker: () => foldTick,
  scope: (r) => ({ matchId: r.matchId, round: 1 }),
  clock: (r) => r.tick,
  steps: () => 1,
  maxSteps: 1,
  view: (r) => ({
    ...view(r.tick, r.matchId, r.arena),
    stage: r.stage,
    players: seats(r).map((s) => ({ ...s })),
    finishers: r.finishers ? [...r.finishers] : null,
    history: structuredClone(r.history),
  }),
  hash: hashRoom,
  checkpoint: { leading: 7, encode: encodeRoom, decode: decodeRoom },
  members: seats,
  seat: (r, id) => r.seats.get(id),
  stage: (r) => r.stage,
  settings: (r) => r.settings,
  seating: {
    capacity: 5,
    maxWatchers: 0,
    seatName: (raw) => {
      const name = Array.from(raw.trim()).slice(0, 24).join("");
      return validName(name) ? name : undefined;
    },
    isAvatar,
    defaultAvatar: "fox",
    parseSettings,
    soloSettings: (settings) => ({ ...settings, display: false }),
    sharedScreen: (s) => s.display,
    botId(r, pending) {
      let n = 1;
      while (r.seats.has(`bot-${n}`) || pending.has(`bot-${n}`)) n++;
      return `bot-${n}`;
    },
    botName: (slot) => ["Orbit", "Sparks", "Ricochet", "Comet", "Pixel"][slot]!,
    solo: { name: "You", bots: 4 },
  },
  text: defaultText,
};
