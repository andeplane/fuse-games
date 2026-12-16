import { createHash } from "node:crypto";
import { RoomError, validCode, validToken } from "fuse-network-be";
import type { Platform } from "./game.js";
import type { Account } from "./settlement.js";
import {
  PUBLIC_ID_LENGTH,
  cleanStatus,
  validPublicId,
  type FriendsSyncBody,
} from "./friends-api.js";
import { validUid } from "./identity.js";
import { plain } from "./result.js";

/** The account's public id: what other players see and address, never the uid itself. */
export const publicIdOf = (uid: string): string =>
  createHash("sha256")
    .update(`public:${uid}`)
    .digest("hex")
    .slice(0, PUBLIC_ID_LENGTH);

/** The public name used by friend cards and the search index. */
export function friendDisplayName(
  fallback: string,
  account?: Account,
  presence?: PresenceRecord,
): string {
  return account?.username ?? presence?.name ?? account?.name ?? fallback;
}

export interface PresenceRecord {
  uid: string;
  publicId: string;
  /** When the account last synced. */
  at: number;
  name?: string;
  /** Normalized public display name for bounded prefix discovery. */
  searchName?: string;
  avatarId?: string;
  /** Present only while the account says it is away. */
  away?: true;
  /** The status line, already tidied by `cleanStatus`; absent when there is none. */
  status?: string;
  /** The room the account is in, bound to the room's incarnation: a reissued code is another room. */
  room?: {
    code: string;
    memberId: string;
    gameId: string;
    incarnation: string;
    /** Claim was authenticated with the seat token. */
    proven?: true;
    session?: string;
  };
}
const optionalText = (value: unknown) =>
  value === undefined || typeof value === "string";
function validStoredRoom(room: unknown): room is Record<string, unknown> {
  return (
    plain(room) &&
    typeof room.code === "string" &&
    typeof room.memberId === "string" &&
    typeof room.gameId === "string" &&
    typeof room.incarnation === "string"
  );
}
function storedRoom(
  room: Record<string, unknown>,
): NonNullable<PresenceRecord["room"]> {
  return {
    code: room.code as string,
    memberId: room.memberId as string,
    gameId: room.gameId as string,
    incarnation: room.incarnation as string,
    ...(room.proven === true ? { proven: true as const } : {}),
    ...(typeof room.session === "string" && /^[a-f0-9]{32}$/.test(room.session)
      ? { session: room.session }
      : {}),
  };
}
function validStoredFields(value: Record<string, unknown>) {
  return (
    optionalText(value.name) &&
    optionalText(value.searchName) &&
    optionalText(value.avatarId) &&
    (value.away === undefined || typeof value.away === "boolean") &&
    optionalText(value.status)
  );
}

/**
 * A presence document as an adapter reads it back. Records written before `away` and `status` existed have neither
 * and read as "not away, no status"; a document of another shape is refused rather than guessed at.
 */
export function storedPresence(value: unknown): PresenceRecord | undefined {
  if (!plain(value)) return;
  const room = value.room;
  if (
    !validUid(value.uid) ||
    !validPublicId(value.publicId) ||
    !Number.isSafeInteger(value.at) ||
    !validStoredFields(value) ||
    (room !== undefined && !validStoredRoom(room))
  )
    throw new Error("Stored presence is incompatible");
  return {
    uid: value.uid,
    publicId: value.publicId,
    at: value.at as number,
    ...(value.name === undefined ? {} : { name: value.name as string }),
    ...(value.searchName === undefined
      ? {}
      : { searchName: value.searchName as string }),
    ...(value.avatarId === undefined
      ? {}
      : { avatarId: value.avatarId as string }),
    ...(value.away === true ? { away: true as const } : {}),
    ...(value.status ? { status: value.status as string } : {}),
    ...(room === undefined
      ? {}
      : {
          room: storedRoom(room),
        }),
  };
}

function validPollMode(body: Record<string, unknown>) {
  return !(
    (body.passive !== undefined && typeof body.passive !== "boolean") ||
    (body.away !== undefined && typeof body.away !== "boolean") ||
    // A passive page is by definition not the one in the room, so it has no claim to make.
    (body.passive === true && body.room !== undefined)
  );
}
function checkRoomClaim(room: unknown, platform: Platform) {
  if (room !== undefined) {
    if (
      !plain(room) ||
      !Object.keys(room).every((key) =>
        ["code", "memberId", "gameId", "token", "session"].includes(key),
      ) ||
      typeof room.code !== "string" ||
      !validCode(room.code) ||
      typeof room.memberId !== "string" ||
      !/^[a-f0-9]{24}$/.test(room.memberId) ||
      typeof room.token !== "string" ||
      !validToken(room.token) ||
      typeof room.session !== "string" ||
      !/^[a-f0-9]{32}$/.test(room.session) ||
      (room.gameId !== undefined &&
        (typeof room.gameId !== "string" ||
          !platform.gameIds.includes(room.gameId)))
    )
      throw new RoomError(400, "Invalid presence");
  }
}

/** The body as sent, checked field by field; `status` comes back tidied. Nothing is stored before this passes. */
export function parseSync(body: unknown, platform: Platform): FriendsSyncBody {
  if (
    !plain(body) ||
    !Object.keys(body).every((key) =>
      ["name", "avatarId", "room", "passive", "away", "status"].includes(key),
    ) ||
    (body.name !== undefined && !platform.account.validName(body.name)) ||
    (body.avatarId !== undefined &&
      !platform.account.validAvatar(body.avatarId)) ||
    !validPollMode(body)
  )
    throw new RoomError(400, "Invalid presence");
  let status: string | undefined;
  if (body.status !== undefined) {
    status = cleanStatus(body.status);
    if (status === undefined) throw new RoomError(400, "Invalid presence");
  }
  checkRoomClaim(body.room, platform);
  return {
    ...(body as FriendsSyncBody),
    ...(status === undefined ? {} : { status }),
  };
}
