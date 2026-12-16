import { memberId, uint32, type SeatRecord, type Stage } from "fuse-netcode";
import {
  parseHistoryReceipts,
  parseHistoryPlayer,
} from "fuse-platform/history-api";
import type { Match } from "../engine/index.js";
import type { BirdsRoom } from "./game.js";

export const validId = (x: unknown): x is string =>
  typeof x === "string" && /^[\w:-]{1,64}$/.test(x);
export const validName = (x: unknown): x is string =>
  typeof x === "string" &&
  x.length > 0 &&
  x.length <= 48 &&
  x.trim() === x &&
  !/[\u0000-\u001f\u007f]/.test(x);

function readSeat(raw: unknown, seats: ReadonlyMap<string, SeatRecord>) {
  if (!Array.isArray(raw) || raw.length !== 8) return;
  const [id, name, slot, avatarId, connected, watcher, generation, away] = raw;
  if (
    !memberId(id) ||
    !validName(name) ||
    typeof connected !== "boolean" ||
    typeof watcher !== "boolean" ||
    typeof away !== "boolean" ||
    !uint32(generation) ||
    seats.has(id) ||
    (away && connected)
  )
    return;
  return { id, name, slot, avatarId, connected, watcher, generation, away };
}

export function readSeats(rawSeats: unknown[]) {
  const seats = new Map<string, SeatRecord>(),
    slots = new Set<number>();
  let watchers = 0;
  for (const raw of rawSeats) {
    const seat = readSeat(raw, seats);
    if (!seat) return;
    const { id, name, slot, avatarId, connected, watcher, generation, away } =
      seat;
    if (
      watcher
        ? slot !== -1 || avatarId !== "" || ++watchers > 8
        : !uint32(slot) || slot >= 5 || slots.has(slot) || avatarId !== "owl"
    )
      return;
    if (!watcher) slots.add(slot);
    seats.set(id, {
      id,
      name,
      slot,
      avatarId,
      connected,
      bot: false,
      ...(watcher ? { watcher: true } : {}),
      generation,
      ...(away ? { away: true } : {}),
    });
  }
  return seats;
}

export function readDecision(
  rawDecided: unknown,
  match: Match | null,
  tick: number,
): BirdsRoom["decided"] | undefined {
  if (rawDecided === null) return null;
  if (
    !Array.isArray(rawDecided) ||
    rawDecided.length !== 2 ||
    !uint32(rawDecided[0]) ||
    rawDecided[0] < 1 ||
    rawDecided[0] > tick ||
    !Array.isArray(rawDecided[1]) ||
    rawDecided[1].length > 5 ||
    !rawDecided[1].every(
      (id: unknown) =>
        typeof id === "string" &&
        match?.players.some((player) => player.id === id),
    ) ||
    rawDecided[1].some(
      (id: string, index: number) =>
        index > 0 && id <= rawDecided[1][index - 1],
    )
  )
    return;
  return { tick: rawDecided[0], finishers: [...rawDecided[1]] };
}

export function readHistory(rawHistory: unknown, tick: number) {
  return parseHistoryReceipts(
    rawHistory,
    tick,
    (raw, rounds) => {
      const player = parseHistoryPlayer(raw, rounds);
      return player &&
        rounds === 1 &&
        player.roundsPlayed === 1 &&
        player.slot < 5 &&
        player.matchScoreUnits <= 100
        ? player
        : undefined;
    },
    validId,
    () => false,
  );
}

export type RoomHead = [string, Stage, number, unknown, unknown];

export function validHead(head: unknown, tick: number): head is RoomHead {
  return (
    Array.isArray(head) &&
    head.length === 5 &&
    validId(head[0]) &&
    ["lobby", "running", "over"].includes(head[1]) &&
    uint32(head[2]) &&
    head[2] <= tick
  );
}
