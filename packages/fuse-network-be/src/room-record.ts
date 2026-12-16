import {
  LEGACY_GAME_ID,
  validGameId,
  validRoomCode,
  isAuthorityGrant,
  type AuthorityGrant,
} from "fuse-network-protocol";
import type { Member, RoomRecord } from "./room-store.js";

/** A room seats its creator plus this many other members unless the store is told otherwise. */
export const DEFAULT_MAX_GUESTS = 5;
/** Validate configuration once, keeping admission and stored metadata bounded by the same limit. */
export function roomGuestLimit(maxGuests: number = DEFAULT_MAX_GUESTS): number {
  if (
    !Number.isSafeInteger(maxGuests) ||
    maxGuests < 0 ||
    maxGuests >= Number.MAX_SAFE_INTEGER
  )
    throw new RangeError(
      "maxGuests must be a non-negative safe integer below Number.MAX_SAFE_INTEGER",
    );
  return maxGuests;
}
/** How many members besides the creator a room of `gameId` seats. */
export type GuestLimits = (gameId: string) => number;
/**
 * One limit per game over a default, validated once. A game sizes its room for its own seats, watching list and
 * shared screen; a game with no entry of its own gets `maxGuests`.
 */
export function roomGuestLimits(
  maxGuests?: number,
  gameMaxGuests: Readonly<Record<string, number>> = {},
): GuestLimits {
  const fallback = roomGuestLimit(maxGuests),
    games = new Map<string, number>();
  for (const [gameId, limit] of Object.entries(gameMaxGuests)) {
    if (!validGameId(gameId))
      throw new RangeError("gameMaxGuests must be keyed by valid game ids");
    games.set(gameId, roomGuestLimit(limit));
  }
  return (gameId) => games.get(gameId) ?? fallback;
}

export const validCode = validRoomCode;
/** Two to five players and at most one display. Only the assigned child identities belong here. */
export function validPartyRoster(
  ids: unknown,
  hostId: string,
  guests: number,
): ids is string[] {
  if (
    !Array.isArray(ids) ||
    ids.length < 2 ||
    ids.length > Math.min(6, guests + 1)
  )
    return false;
  for (const id of ids)
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) return false;
  return ids.includes(hostId) && new Set(ids).size === ids.length;
}
/** The game a stored room serves; a room from before rooms carried a game is a `LEGACY_GAME_ID` room. */
export const roomGameId = (room: Pick<RoomRecord, "gameId">): string =>
  room.gameId ?? LEGACY_GAME_ID;

type Fields = Record<string, unknown>;
type RoomHeader = Fields &
  Pick<RoomRecord, "incarnation" | "hostHash" | "hostId">;

function validHost(r: Fields): boolean {
  return (
    typeof r.hostHash === "string" &&
    /^[a-f0-9]{64}$/.test(r.hostHash) &&
    typeof r.hostId === "string" &&
    /^[a-f0-9]{24}$/.test(r.hostId)
  );
}
function validHeader(r: Fields): r is RoomHeader {
  return !(
    (r.version !== 2 && r.version !== 3) ||
    typeof r.code !== "string" ||
    !validCode(r.code) ||
    (r.gameId !== undefined && !validGameId(r.gameId)) ||
    typeof r.incarnation !== "string" ||
    r.incarnation.length > 128 ||
    !validHost(r)
  );
}

function validExpiry(r: Fields): boolean {
  return (
    typeof r.expiresAt === "number" &&
    Number.isFinite(r.expiresAt) &&
    !(r.expiresAt < 0)
  );
}
function validMetadata(r: Fields): boolean {
  return !(
    !validExpiry(r) ||
    !Number.isSafeInteger(r.revision) ||
    Number(r.revision) < 1
  );
}

function validRoster(
  r: RoomHeader,
  members: object,
  limits: GuestLimits,
): boolean {
  if (r.version === 3) {
    if (
      !validGameId(r.gameId) ||
      !/^[a-f0-9]{32}$/.test(r.incarnation) ||
      r.hostId !== r.hostHash.slice(0, 24) ||
      !validPartyRoster(r.partyPeerIds, r.hostId, limits(r.gameId))
    )
      return false;
    for (const id of Object.keys(members))
      if (!r.partyPeerIds.includes(id)) return false;
  } else if (r.partyPeerIds !== undefined) return false;
  return true;
}

type Presence = NonNullable<Member["presence"]>;
function validRetiredSessions(m: Fields): boolean {
  return (
    Array.isArray((m.presence as Presence).retired) &&
    !((m.presence as Presence).retired.length > 128) &&
    (m.presence as Presence).retired.every(
      (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id),
    )
  );
}

function validPresence(m: Fields): boolean {
  return !(
    m.presence !== undefined &&
    (!m.presence ||
      typeof m.presence !== "object" ||
      Array.isArray(m.presence) ||
      typeof (m.presence as Member["presence"])?.owner !== "string" ||
      !/^[a-f0-9]{20}$/.test((m.presence as Presence).owner) ||
      typeof (m.presence as Presence).session !== "string" ||
      !/^[a-f0-9]{32}$/.test((m.presence as Presence).session) ||
      !validRetiredSessions(m))
  );
}

function validAttachment(m: Fields): boolean {
  return ["connectionId", "gatewayId"].every(
    (key) =>
      typeof m[key] === "string" && m[key].length > 0 && m[key].length <= 128,
  );
}

function validStoredMember(id: string, value: unknown, r: RoomHeader): boolean {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return !(
    id !== m.id ||
    !/^[a-f0-9]{24}$/.test(id) ||
    !validAttachment(m) ||
    typeof m.host !== "boolean" ||
    m.host !== (id === r.hostId) ||
    !validExpiry(m) ||
    !validPresence(m) ||
    (m.resumes !== undefined &&
      !(Number.isSafeInteger(m.resumes) && Number(m.resumes) >= 0))
  );
}

function validMemberTable(
  r: RoomHeader,
  members: unknown,
  limits: GuestLimits,
): members is object {
  return (
    !!members &&
    typeof members === "object" &&
    !Array.isArray(members) &&
    !(
      Object.keys(members).length >
      limits(roomGameId({ gameId: r.gameId as string | undefined })) + 1
    )
  );
}

/**
 * Runtime boundary: reject incompatible/corrupt stored metadata before authority decisions. `maxGuests` bounds the
 * members: one number for every room, or the limit of the room's own game (`roomGuestLimits`).
 */
export function parseRoomRecord(
  raw: unknown,
  maxGuests: number | GuestLimits = DEFAULT_MAX_GUESTS,
): RoomRecord | undefined {
  const limits =
    typeof maxGuests === "function" ? maxGuests : roomGuestLimits(maxGuests);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const r = raw as Record<string, unknown>,
    members = r.members;
  if (
    !validHeader(r) ||
    !validMetadata(r) ||
    !validMemberTable(r, members, limits) ||
    (r.grant !== undefined && !isAuthorityGrant(r.grant))
  )
    return;
  if (!validRoster(r, members, limits)) return;
  for (const [id, value] of Object.entries(members))
    if (!validStoredMember(id, value, r)) return;
  if (
    r.grant !== undefined &&
    (r.grant as AuthorityGrant).incarnation !== r.incarnation
  )
    return;
  return r as unknown as RoomRecord;
}
