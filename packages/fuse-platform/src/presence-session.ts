import {
  RoomError,
  peerId,
  roomGameId,
  isPartyRoom,
  type RoomRecord,
} from "fuse-network-be";
import { LEGACY_GAME_ID } from "./game.js";
import { PRESENCE_REFRESH_MS, type FriendsSyncBody } from "./friends-api.js";
import { publicIdOf, type PresenceRecord } from "./presence.js";

export function presencePoll(
  uid: string,
  claim: FriendsSyncBody,
  current: PresenceRecord | undefined,
  now: number,
) {
  const passive = claim.passive === true,
    stored =
      current?.room?.proven && current.room.session ? current.room : undefined,
    due = !current || now - current.at >= PRESENCE_REFRESH_MS;
  // A passive poll (the desktop around an embedded game) makes no claim of its own: it carries the stored one
  // forward, so the two pages of one account do not overwrite each other's room every poll.
  const claimed = passive
    ? stored && {
        code: stored.code,
        memberId: stored.memberId,
        gameId: stored.gameId,
        session: stored.session!,
      }
    : claim.room
      ? {
          code: claim.room.code,
          memberId: claim.room.memberId,
          gameId: claim.room.gameId ?? LEGACY_GAME_ID,
          session: claim.room.session,
        }
      : undefined;
  if (
    !passive &&
    claim.room &&
    peerId(claim.room.token) !== claim.room.memberId
  )
    throw new RoomError(403, "Join the room first");
  return { uid, claim, current, now, stored, passive, due, claimed };
}
type Poll = ReturnType<typeof presencePoll>;
type Claim = NonNullable<Poll["claimed"]>;

/** Atomically bind an active seat. A retired session must never replace its successor. */
export function claimSeat(
  currentRoom: RoomRecord | undefined,
  claimed: Claim,
  poll: Poll,
) {
  const { uid, now } = poll;
  const seat = currentRoom?.members[claimed.memberId];
  if (
    !currentRoom ||
    currentRoom.expiresAt <= now ||
    !seat ||
    seat.expiresAt <= now ||
    roomGameId(currentRoom) !== claimed.gameId
  )
    throw new RoomError(403, "Join the room first");
  // The party owns its roster and invite. Never publish an internal game code to friends.
  if (isPartyRoom(currentRoom)) return { result: undefined };
  const owner = publicIdOf(uid),
    previous = seat.presence;
  if (
    previous?.retired.includes(claimed.session) ||
    (previous?.session === claimed.session && previous.owner !== owner)
  )
    throw new RoomError(409, "Presence session replaced; sign in again");
  if (!previous || previous.session !== claimed.session) {
    const retired = previous ? [...previous.retired, previous.session] : [];
    if (retired.length > 128)
      throw new RoomError(409, "Too many presence sessions; rejoin the room");
    seat.presence = { owner, session: claimed.session, retired };
    currentRoom.revision++;
    return { room: currentRoom, result: currentRoom };
  }
  return { result: currentRoom };
}

export function passiveRoom(
  record: RoomRecord,
  claimed: Claim,
  poll: Poll,
): PresenceRecord["room"] {
  const { uid, now, stored } = poll;
  const seat = record.members[claimed.memberId];
  if (
    !isPartyRoom(record) &&
    record.incarnation === stored!.incarnation &&
    roomGameId(record) === claimed.gameId &&
    seat &&
    seat.expiresAt > now &&
    seat.presence?.owner === publicIdOf(uid) &&
    seat.presence.session === claimed.session
  )
    return { ...claimed, incarnation: record.incarnation, proven: true };
}

function awayFromKeyboard(poll: Poll, room: PresenceRecord["room"]) {
  const { claim, passive, current, due } = poll;
  // Away: an active page that does not say is in use (every client from before the field, and it heals an "away"
  // left behind by a page that closed). A passive page keeps what is stored unless it says, and says nothing
  // that counts while the account is in a room, where the page in the room speaks for it. Coming back is recorded
  // at once; going away rides the periodic rewrite, so two pages that disagree cannot cost a write per poll.
  const reported = passive
    ? room
      ? undefined
      : claim.away
    : (claim.away ?? false);
  return reported === undefined
    ? current?.away === true
    : reported && (due || current?.away === true);
}

export function nextPresence(
  poll: Poll,
  room: PresenceRecord["room"],
): PresenceRecord {
  const { uid, now, claim, current } = poll;
  // A poll that names nothing keeps the name, head and status the player last showed up with.
  const name = claim.name ?? current?.name,
    avatarId = claim.avatarId ?? current?.avatarId,
    status = claim.status ?? current?.status;
  const away = awayFromKeyboard(poll, room);
  return {
    uid,
    publicId: publicIdOf(uid),
    at: now,
    ...(name === undefined ? {} : { name }),
    ...(avatarId === undefined ? {} : { avatarId }),
    ...(away ? { away: true as const } : {}),
    ...(status ? { status } : {}),
    ...(room ? { room } : {}),
  };
}

export function shouldWritePresence(poll: Poll, next: PresenceRecord) {
  const { due, current } = poll;
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  return (
    due ||
    !current ||
    current.name !== next.name ||
    current.searchName !== next.searchName ||
    current.avatarId !== next.avatarId ||
    current.away !== next.away ||
    current.status !== next.status ||
    !same(current.room, next.room)
  );
}

export function roomOwners(
  here: PresenceRecord["room"],
  liveRoom: RoomRecord | undefined,
  now: number,
) {
  // Resolve only current live seat owners. Room capacity bounds these lookups; stale presence rows
  // from previous sessions or room incarnations cannot consume a limited query page.
  return here && liveRoom
    ? [
        ...new Set(
          Object.values(liveRoom.members)
            .filter((member) => member.expiresAt > now && member.presence)
            .map((member) => member.presence!.owner),
        ),
      ]
    : [];
}
