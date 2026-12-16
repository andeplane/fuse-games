import { uint32, type SeatRecord, type Stage } from "fuse-netcode";
import { encodeState, decodeState, type World } from "../engine/index.js";
import { RULES } from "../engine/types.js";
import { parseCraftDecision, isCraftBot } from "./result.js";
import {
  parseHistoryReceipts,
  parseHistoryPlayer,
} from "fuse-platform/history-api";
import {
  parseSettings,
  settingsMap,
  record,
  type NeuralSettings,
} from "./room-settings.js";
import {
  name,
  avatar,
  ROSTER_ID,
  MAX_WATCHERS,
  type NeuralRoom,
} from "./room.js";

export function roomHash(room: NeuralRoom): string {
  const encoded = JSON.stringify(
    canonical({
      tick: room.tick,
      matchId: room.matchId,
      stage: room.stage,
      settings: room.settings,
      seats: [...room.seats.values()].sort((a, b) =>
        a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      ),
      world: encodeState(room.world),
      decided: room.decided,
      history: room.history,
    }),
  );
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < encoded.length; i++)
    hash = BigInt.asUintN(
      64,
      (hash ^ BigInt(encoded.charCodeAt(i))) * 0x100000001b3n,
    );
  return hash.toString(16).padStart(16, "0");
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value))
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
type SeatFields = Record<string, unknown> &
  Pick<SeatRecord, "id" | "name" | "slot" | "connected" | "bot">;
function validSeat(s: unknown): s is SeatFields {
  return (
    record(s) &&
    typeof s.id === "string" &&
    s.id.length > 0 &&
    s.id.length <= 128 &&
    typeof s.name === "string" &&
    !!name(s.name) &&
    Number.isInteger(s.slot) &&
    typeof s.connected === "boolean" &&
    typeof s.bot === "boolean"
  );
}
function validStatus(s: SeatFields) {
  if (s.watcher !== undefined && typeof s.watcher !== "boolean") return false;
  if (s.away !== undefined && typeof s.away !== "boolean") return false;
  if (s.away && s.connected) return false;
  return s.bot
    ? !s.watcher && s.generation === undefined
    : uint32(s.generation);
}
function takeSlot(s: SeatFields, slots: Set<number>) {
  if (s.watcher) return s.avatarId === "" && s.slot === -1;
  if (
    !avatar(s.avatarId) ||
    s.slot < 0 ||
    s.slot >= RULES.maxPlayers ||
    slots.has(s.slot)
  )
    return false;
  slots.add(s.slot);
  return true;
}
function decodeSeats(values: unknown[]) {
  const seats = new Map<string, SeatRecord>();
  const slots = new Set<number>();
  for (const s of values) {
    if (
      !validSeat(s) ||
      seats.has(s.id) ||
      !validStatus(s) ||
      !takeSlot(s, slots)
    )
      return;
    seats.set(s.id, {
      id: s.id,
      name: s.name,
      slot: s.slot,
      connected: s.connected,
      bot: s.bot,
      avatarId: s.watcher === true ? "" : "brain",
      ...(s.watcher === true ? { watcher: true } : {}),
      ...(s.away === true ? { away: true } : {}),
      ...(typeof s.generation === "number" ? { generation: s.generation } : {}),
    });
  }
  if (seats.size - slots.size > MAX_WATCHERS) return;
  return seats;
}
type Frame = {
  settings: NeuralSettings;
  world: World;
  seats: Map<string, SeatRecord>;
  stage: Stage;
};
function validVersus({ world, seats, stage }: Frame) {
  return !(
    // Every network belongs to a seat of the room (a human or a bot).
    world.players.length < 2 ||
    world.players.some((p) => p.id === "ai-opponent") ||
    world.players.some((p) => p.id === "lab-opponent") ||
    (stage === "running" &&
      world.players.some((p) => {
        const seat = seats.get(p.id);
        return !seat || seat.watcher;
      }))
  );
}
function validOpponents(
  { settings, seats, world }: Frame,
  participants: World["players"],
) {
  const has = (id: string) => world.players.some((p) => p.id === id);
  if (settings.mode === "sandbox") return !has("lab-opponent");
  if (participants.length !== 1 || world.players.length !== 2) return false;
  if (settings.mode === "combat-lab") return has("lab-opponent");
  return !seats.has("ai-opponent") && has("ai-opponent");
}
function validRoster(frame: Frame) {
  const { stage, world, seats, settings } = frame;
  if (stage === "lobby") return true;
  if (settings.mode === "versus") return validVersus(frame);
  const participants = world.players.filter(
    (p) =>
      !(settings.mode === "combat-lab" && p.id === "lab-opponent") &&
      !(
        (settings.mode === "skirmish" || settings.mode === "watch") &&
        p.id === "ai-opponent"
      ),
  );
  if (
    participants.length === 0 ||
    participants.some((p) => {
      const seat = seats.get(p.id);
      return (
        (participants.length === 1 && p.slot !== settings.slot) ||
        (stage === "running" &&
          (!seat ||
            seat.watcher ||
            (participants.length > 1 && seat.slot !== p.slot)))
      );
    })
  )
    return false;
  return validOpponents(frame, participants);
}
function validWorld(
  { world, settings, stage }: Frame,
  matchId: string,
  tick: number,
) {
  if (world.matchId !== matchId || world.tick > tick) return false;
  if (stage === "lobby" && (world.tick !== 0 || world.finished)) return false;
  if (stage === "running" && world.finished) return false;
  if (stage === "over" && !world.finished) return false;
  return sameSettings(world, settings, matchId);
}
function sameSettings(world: World, settings: NeuralSettings, matchId: string) {
  return !(
    JSON.stringify(canonical(world.map)) !==
      JSON.stringify(canonical(settingsMap(settings))) ||
    JSON.stringify(canonical(world.settings)) !==
      JSON.stringify(canonical({ ...settings.engine, matchId }))
  );
}
function checkpointPayload(fields: readonly unknown[]): unknown {
  if (
    fields.length !== 1 ||
    typeof fields[0] !== "string" ||
    fields[0].length > 4_000_000
  )
    return;
  return JSON.parse(fields[0]);
}
function readHeader(fields: readonly unknown[], tick: number) {
  const raw = checkpointPayload(fields);
  if (
    !record(raw) ||
    !uint32(raw.tick) ||
    raw.tick !== tick ||
    typeof raw.matchId !== "string" ||
    raw.matchId.length > 128 ||
    !["lobby", "running", "over"].includes(String(raw.stage)) ||
    !Array.isArray(raw.seats) ||
    raw.seats.length > RULES.maxPlayers + MAX_WATCHERS ||
    typeof raw.world !== "string"
  )
    return;
  return {
    matchId: raw.matchId,
    stage: raw.stage as Stage,
    seats: raw.seats,
    world: raw.world,
    settings: raw.settings,
    decided: raw.decided,
    history: raw.history,
  };
}
export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): NeuralRoom | undefined {
  try {
    const raw = readHeader(fields, tick);
    if (!raw) return;
    const settings = parseSettings(raw.settings);
    if (!settings) return;
    const seats = decodeSeats(raw.seats);
    if (!seats) return;
    const world = decodeState(raw.world);
    const frame = { stage: raw.stage, seats, settings, world };
    if (!validWorld(frame, raw.matchId, tick) || !validRoster(frame)) return;
    const decided = parseCraftDecision(raw.decided, world, tick);
    if (decided === undefined) return;
    const history = parseHistoryReceipts(
      raw.history,
      tick,
      parseHistoryPlayer,
      (id): id is string => typeof id === "string" && ROSTER_ID.test(id),
      isCraftBot,
    );
    if (!history) return;
    return { tick, matchId: raw.matchId, ...frame, decided, history };
  } catch {
    return;
  }
}
