import { createHash } from "node:crypto";
import type { PlayerResult } from "./game.js";
import type { MatchRecord, MatchResult } from "./result.js";
import type { FeedEntry, HistoryEntry } from "./history.js";
import { publicIdOf } from "./friends.js";

export interface FeedCursor {
  at: number;
  id?: string;
}
export interface FeedRow {
  cursor: FeedCursor;
  match?: MatchRecord;
}

/** A bounded, URL-safe cursor. A numeric cursor remains accepted for already-open clients. */
export function parseFeedCursor(value: string): FeedCursor | undefined {
  if (/^\d+$/.test(value)) {
    const at = Number(value);
    return Number.isSafeInteger(at) ? { at } : undefined;
  }
  const parts = /^c([A-Za-z0-9_-]{1,13000})$/.exec(value);
  if (!parts) return;
  try {
    const bytes = Buffer.from(parts[1]!, "base64url");
    if (bytes.toString("base64url") !== parts[1]) return;
    const pair: unknown = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(pair) || pair.length !== 2) return;
    const [at, id]: unknown[] = pair;
    if (
      typeof at !== "number" ||
      !Number.isFinite(at) ||
      at < 0 ||
      typeof id !== "string" ||
      !id ||
      id.includes("/") ||
      Buffer.byteLength(id) > 1500
    )
      return;
    return { at, id };
  } catch {
    return;
  }
}
export function formatFeedCursor(cursor: FeedCursor): string {
  return cursor.id === undefined
    ? String(cursor.at)
    : `c${Buffer.from(JSON.stringify([cursor.at, cursor.id])).toString("base64url")}`;
}

/** Every seat an account owns, as the public id other players may address. */
const publicSeats = (record: MatchRecord): Record<string, string> =>
  Object.fromEntries(
    Object.entries(record.uidByPlayer).map(([seat, owner]) => [
      seat,
      publicIdOf(owner),
    ]),
  );

/** Replace live seat identifiers throughout a match response, including game-specific nested stats. */
function publicMatch<P extends PlayerResult>(record: MatchRecord<P>) {
  const ids = new Map(
    record.result.players.map(({ playerId }) => [
      playerId,
      /^[a-f0-9]{24}$/.test(playerId)
        ? createHash("sha256")
            .update(`match-seat:${record.id}:${playerId}`)
            .digest("hex")
            .slice(0, 24)
        : playerId,
    ]),
  );
  const remap = (value: unknown): unknown => {
    if (typeof value === "string") return ids.get(value) ?? value;
    if (Array.isArray(value)) return value.map(remap);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          ids.get(key) ?? key,
          remap(item),
        ]),
      );
    return value;
  };
  return {
    id: (seat: string) => ids.get(seat) ?? seat,
    avatars: remap(record.avatars) as Record<string, string>,
    accounts: remap(publicSeats(record)) as Record<string, string>,
    result: remap(record.result) as MatchResult<P>,
  };
}

export function feedEntry<P extends PlayerResult>(
  record: MatchRecord | undefined,
  uid: string | undefined,
): FeedEntry<P> | undefined {
  // A record the storage layer ordered by `feedAt` still has to earn its place here.
  if (
    !record ||
    record.feedAt === undefined ||
    record.result.round !== undefined ||
    new Set(record.attesters).size < 2
  )
    return;
  const you =
    uid === undefined
      ? undefined
      : Object.entries(record.uidByPlayer).find(
          ([, account]) => account === uid,
        )?.[0];
  const safe = publicMatch(record);
  return {
    id: record.id,
    // When the game ended, not when it became public: `feedAt` orders the feed, `endedAt` dates the row.
    endedAt: record.endedAt ?? record.createdAt,
    ...(you ? { you: safe.id(you) } : {}),
    avatars: safe.avatars,
    accounts: safe.accounts,
    result: safe.result as MatchResult<P>,
  };
}

export function historyEntry<P extends PlayerResult>(
  record: MatchRecord,
  uid: string,
): HistoryEntry<P> {
  const you = Object.entries(record.uidByPlayer).find(
    ([, account]) => account === uid,
  )?.[0];
  const safe = publicMatch(record);
  return {
    ...(you && record.ratings?.[you] ? { rating: record.ratings[you] } : {}),
    id: record.id,
    endedAt: record.endedAt ?? record.createdAt,
    roomCode: record.roomCode,
    ...(you ? { you: safe.id(you) } : {}),
    attestations: record.attesters.length,
    avatars: safe.avatars,
    accounts: safe.accounts,
    result: safe.result as MatchResult<P>,
  };
}
