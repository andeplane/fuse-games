import { uint32, type SeatRecord } from "fuse-netcode";
import { DURATION, isInput } from "../engine/world.js";
import { isAvatar, playerKey, validName } from "./names.js";
import { decodeWorld } from "../engine/codec.js";
import { parseShiftCompletion } from "./result.js";
import type { Room } from "./game.js";

const plain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

function seatFields(raw: unknown, r: Room) {
  if (
    !plain(raw) ||
    Object.keys(raw).some(
      (k) =>
        ![
          "id",
          "name",
          "slot",
          "avatarId",
          "connected",
          "bot",
          "watcher",
          "generation",
          "away",
        ].includes(k),
    )
  )
    return;
  const {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot,
    watcher,
    generation,
    away,
  } = raw;
  if (
    !playerKey(id) ||
    !validName(name) ||
    typeof connected !== "boolean" ||
    typeof bot !== "boolean" ||
    (watcher !== undefined && watcher !== true) ||
    (away !== undefined && away !== true) ||
    (away === true && connected) ||
    r.seats.has(id)
  )
    return;
  return {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot,
    watcher,
    generation,
    away,
  } as const;
}

function readSeat(
  raw: unknown,
  r: Room,
  slots: Set<number>,
): SeatRecord | undefined {
  const seat = seatFields(raw, r);
  if (!seat) return;
  const {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot,
    watcher,
    generation,
    away,
  } = seat;
  if (
    (watcher ? slot !== -1 : !uint32(slot) || slot >= 5 || slots.has(slot)) ||
    (watcher ? avatarId !== "" : !isAvatar(avatarId)) ||
    (bot ? generation !== undefined || watcher === true : !uint32(generation))
  )
    return;
  if (!watcher) slots.add(slot as number);
  return {
    id,
    name,
    slot: slot as number,
    avatarId: avatarId as string,
    connected,
    bot,
    ...(watcher ? { watcher: true } : {}),
    ...(away ? { away: true } : {}),
    ...(generation !== undefined ? { generation: generation as number } : {}),
  };
}

function restoreSeats(r: Room, roster: unknown[]) {
  const slots = new Set<number>();
  for (const raw of roster) {
    const seat = readSeat(raw, r, slots);
    if (!seat) return;
    r.seats.set(seat.id, seat);
  }
  if ([...r.seats.values()].filter((s) => s.watcher).length > 5) return;
  return true;
}

function restoreInputs(r: Room, a: readonly unknown[]) {
  for (const [id, b] of Object.entries(a[5] as Record<string, unknown>)) {
    if (!r.seats.has(id) || !isInput(b)) return;
    r.held[id] = b;
  }
  for (const [id, b] of Object.entries(a[6] as Record<string, unknown>)) {
    if (!r.seats.has(id) || typeof b !== "boolean") return;
    r.ready[id] = b;
  }
  return true;
}

function restoreWorld(r: Room, a: readonly unknown[], tick: number) {
  if (a[7] !== null) {
    const w = decodeWorld(a[7]);
    if (
      !w ||
      w.tick > tick ||
      (r.stage === "running" &&
        w.hunters.some((h) => r.seats.get(h.id)?.slot !== h.slot)) ||
      r.stage === "lobby" ||
      (r.stage === "over") !== (w.tick === DURATION)
    )
      return;
    r.world = w;
  } else if (r.stage !== "lobby") return;
  return true;
}

function restoreCompletion(r: Room, a: readonly unknown[], tick: number) {
  if (r.stage === "over") {
    const completion = parseShiftCompletion(a[8]);
    if (
      !completion ||
      completion.clock > tick ||
      completion.result.matchId !== r.matchId ||
      completion.result.players.length !== r.world!.hunters.length ||
      completion.result.players.some((player) => {
        const hunter = r.world!.hunters.find(
          (hunter) => hunter.id === player.playerId,
        );
        return (
          !hunter ||
          hunter.slot !== player.slot ||
          hunter.score !== player.matchScoreUnits
        );
      })
    )
      return;
    r.completion = completion;
  } else if (a[8] !== null) return;
  return true;
}

function restoreHistory(r: Room, a: readonly unknown[], tick: number) {
  if (!Array.isArray(a[9]) || a[9].length > 8) return;
  for (const raw of a[9]) {
    const completion = parseShiftCompletion(raw);
    if (
      !completion ||
      completion.clock > tick ||
      (r.completions.at(-1)?.clock ?? 0) >= completion.clock
    )
      return;
    r.completions.push(completion);
  }
  if (
    r.completion &&
    JSON.stringify(r.completion) !== JSON.stringify(r.completions.at(-1))
  )
    return;
  return true;
}

/** Populate only a newly allocated room. A rejected checkpoint never reaches the caller. */
export function restoreRound(r: Room, a: readonly unknown[], tick: number) {
  return (
    restoreSeats(r, a[4] as unknown[]) &&
    restoreInputs(r, a) &&
    restoreWorld(r, a, tick) &&
    restoreCompletion(r, a, tick) &&
    restoreHistory(r, a, tick)
  );
}
