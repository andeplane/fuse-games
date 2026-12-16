import type { RoomRecord } from "fuse-network-be";
import {
  ONLINE_WINDOW_MS,
  lastSeenOf,
  type Friend,
  type FriendCard,
  type FriendInvite,
  type FriendRelation,
  type FriendsView,
  type RoomPlayer,
} from "./friends-api.js";
import { MESSAGE_HISTORY_MS } from "./messages-api.js";
import { publicIdOf, type PresenceRecord } from "./presence.js";
import type { FriendEdge, InviteRecord } from "./friends.js";

/** The friendship's newest chat message as a client sees it: sender by public id, inside the history window. */
function lastMessageOf(
  edge: FriendEdge,
  uid: string,
  other: string,
  now: number,
): Pick<Friend, "lastMessage"> {
  const last = edge.lastMessage;
  if (
    !last ||
    last.at <= now - MESSAGE_HISTORY_MS ||
    (last.from !== uid && last.from !== other)
  )
    return {};
  return { lastMessage: { from: publicIdOf(last.from), at: last.at } };
}

interface Audience {
  uid: string;
  now: number;
  presences: ReadonlyMap<string, PresenceRecord>;
  cardOf: (uid: string) => FriendCard;
}
interface Roster {
  here: PresenceRecord["room"];
  liveRoom: RoomRecord | undefined;
  seated: PresenceRecord[];
}
function acceptedFriend(
  edge: FriendEdge,
  other: string,
  card: FriendCard,
  audience: Audience,
): Friend {
  const { uid, now, presences } = audience;

  const p = presences.get(other);
  return p && now - p.at < ONLINE_WINDOW_MS
    ? {
        ...card,
        online: true,
        ...(p.away ? { away: true as const } : {}),
        ...(p.status ? { status: p.status } : {}),
        ...(p.room?.proven
          ? { room: { code: p.room.code, gameId: p.room.gameId } }
          : {}),
        ...lastMessageOf(edge, uid, other, now),
      }
    : {
        ...card,
        online: false,
        ...(p ? { lastSeen: lastSeenOf(p.at) } : {}),
        ...lastMessageOf(edge, uid, other, now),
      };
}
function socialLists(
  edges: FriendEdge[],
  others: string[],
  audience: Audience,
) {
  const { uid, cardOf } = audience;

  const friends: Friend[] = [],
    incoming: FriendCard[] = [],
    outgoing: FriendCard[] = [],
    relations = new Map<string, FriendRelation>([[uid, "you"]]);
  for (const [index, edge] of edges.entries()) {
    const other = others[index]!,
      card = cardOf(other);
    if (edge.status === "accepted") {
      friends.push(acceptedFriend(edge, other, card, audience));
      relations.set(other, "friend");
    } else if (edge.requestedBy === uid) {
      outgoing.push(card);
      relations.set(other, "outgoing");
    } else {
      incoming.push(card);
      relations.set(other, "incoming");
    }
  }
  const byName = (a: FriendCard, b: FriendCard) =>
    a.name.localeCompare(b.name) || a.publicId.localeCompare(b.publicId);
  friends.sort((a, b) => Number(b.online) - Number(a.online) || byName(a, b));
  incoming.sort(byName);
  outgoing.sort(byName);
  return { friends, incoming, outgoing, relations };
}
function currentInvites(pending: InviteRecord[], cardOf: Audience["cardOf"]) {
  const invites: FriendInvite[] = [];
  for (const invite of pending) {
    invites.push({
      id: invite.id,
      from: cardOf(invite.from),
      code: invite.code,
      gameId: invite.gameId,
      at: invite.at,
    });
  }
  invites.sort((a, b) => b.at - a.at);
  return invites;
}
function seatClaims(roster: Roster, now: number) {
  const { here, liveRoom, seated } = roster;
  const seatCounts = new Map<string, number>();
  if (!here) return seatCounts;

  for (const p of seated) {
    if (
      now - p.at < ONLINE_WINDOW_MS &&
      p.room?.proven &&
      p.room.code === here.code &&
      p.room.incarnation === here.incarnation &&
      (liveRoom?.members[p.room.memberId]?.expiresAt ?? 0) > now &&
      liveRoom?.members[p.room.memberId]?.presence?.owner === p.publicId &&
      liveRoom?.members[p.room.memberId]?.presence?.session === p.room.session
    )
      seatCounts.set(
        p.room.memberId,
        (seatCounts.get(p.room.memberId) ?? 0) + 1,
      );
  }
  return seatCounts;
}
function roomRoster(
  roster: Roster,
  audience: Audience,
  relations: ReadonlyMap<string, FriendRelation>,
) {
  const { here, liveRoom, seated } = roster;
  const { now, cardOf } = audience;

  const roomPlayers: RoomPlayer[] = [];
  if (here) {
    const seenPublic = new Set<string>();
    const seatCounts = seatClaims(roster, now);
    for (const p of seated) {
      if (
        !(now - p.at < ONLINE_WINDOW_MS) ||
        !p.room?.proven ||
        seatCounts.get(p.room.memberId) !== 1 ||
        liveRoom?.members[p.room.memberId]?.presence?.owner !== p.publicId ||
        liveRoom?.members[p.room.memberId]?.presence?.session !==
          p.room.session ||
        seenPublic.has(p.publicId) ||
        p.room.code !== here.code ||
        p.room.incarnation !== here.incarnation
      )
        continue;
      seenPublic.add(p.publicId);
      roomPlayers.push({
        memberId: p.room.memberId,
        publicId: p.publicId,
        name: cardOf(p.uid).name,
        relation: relations.get(p.uid) ?? "none",
      });
    }
    roomPlayers.sort((a, b) => a.memberId.localeCompare(b.memberId));
  }
  return roomPlayers;
}
export function friendsView(
  audience: Audience,
  contacts: { edges: FriendEdge[]; others: string[]; pending: InviteRecord[] },
  roster: Roster,
): FriendsView {
  const { uid, cardOf } = audience;
  const { friends, incoming, outgoing, relations } = socialLists(
    contacts.edges,
    contacts.others,
    audience,
  );
  const invites = currentInvites(contacts.pending, cardOf);
  const roomPlayers = roomRoster(roster, audience, relations);
  return {
    me: cardOf(uid),
    friends,
    incoming,
    outgoing,
    invites,
    roomPlayers,
  };
}
