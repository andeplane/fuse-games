import { type LifecycleHooks, type SeatRecord } from "fuse-netcode";
import {
  CAPACITY,
  TEAM_MAX,
  createWorld,
  isTeamMapId,
  type Slot,
} from "../engine/index.js";
import { BOT_PREFIX } from "../basics.js";
import { AVATAR, BOT_NAMES } from "./names.js";
import {
  type Room,
  type Settings,
  parseSettings,
  MAX_WATCHERS,
  riders,
} from "./room.js";

function resetMatch(room: Room, matchId: string): void {
  room.matchId = matchId;
  room.play = { ...room.settings };
  room.stage = "lobby";
  room.held = {};
  room.roster = [];
  room.decided = null;
  room.world = null;
}
export const sideOf = (index: number): Slot => (index % 2 === 0 ? 0 : 1);

/** A bot id nobody in the room or in the last match has, so a new bot is never mistaken for a departed one. */
export function freeBotId(
  room: Room,
  pending: ReadonlySet<string> = new Set(),
): string {
  let number = 1;
  const taken = (id: string) =>
    room.seats.has(id) ||
    pending.has(id) ||
    room.roster.some((entrant) => entrant.id === id);
  while (taken(`${BOT_PREFIX}${number}`)) number++;
  return `${BOT_PREFIX}${number}`;
}
function seatBot(room: Room, slot: number): SeatRecord {
  const seat: SeatRecord = {
    id: freeBotId(room),
    name: BOT_NAMES[slot % BOT_NAMES.length]!,
    slot,
    avatarId: AVATAR,
    connected: true,
    bot: true,
  };
  room.seats.set(seat.id, seat);
  return seat;
}

/**
 * Who rides in the match about to start, in the world's order, with a bot seated wherever nobody is.
 *
 * A duel is the room's two lowest seats, whichever they are; anybody else seated watches this one. A team match
 * goes by the seats themselves: an even seat rides for the left and an odd one for the right, which is what the
 * lobby shows, and it is as big as the lobby asked for or bigger, so that everybody seated rides.
 */
function lineUp(room: Room): SeatRecord[] {
  const seated = riders(room);
  if (!isTeamMapId(room.play.mapId)) {
    // People before bots: a bot left seated by a team match never takes a person's place in a duel.
    const pair = [
      ...seated.filter((seat) => !seat.bot),
      ...seated.filter((seat) => seat.bot),
    ].slice(0, 2);
    while (pair.length < 2) {
      const free = [0, 1, 2, 3, 4, 5].find(
        (slot) => ![...room.seats.values()].some((seat) => seat.slot === slot),
      );
      if (free === undefined) return [];
      pair.push(seatBot(room, free));
    }
    return pair.sort((a, b) => a.slot - b.slot);
  }
  const highest = Math.max(-1, ...seated.map((seat) => seat.slot)),
    size = Math.min(TEAM_MAX, Math.max(room.play.size, 2, (highest >> 1) + 1));
  room.play.size = size;
  return Array.from(
    { length: 2 * size },
    (_, slot) =>
      seated.find((seat) => seat.slot === slot) ?? seatBot(room, slot),
  );
}

/** Starts a match with whoever is seated and bots in the empty places, or leaves the room in its lobby when nobody is. */
function beginMatch(room: Room): void {
  if (!riders(room).some((seat) => !seat.bot)) return;
  const line = lineUp(room);
  if (!line.length) return;
  room.stage = "running";
  room.roster = line.map((seat, index) => ({
    id: seat.id,
    name: seat.name,
    slot: sideOf(index),
    bot: seat.bot,
  }));
  room.world = createWorld(
    room.play.mapId,
    line.map((seat) => seat.id),
    room.play.seed,
  );
}

/** A seat changes sides in the lobby: to the lowest free seat of the other side, or nowhere when that side is full. */
export function changeSides(room: Room, seat: SeatRecord): void {
  const taken = new Set(riders(room).map((each) => each.slot));
  for (let slot = (seat.slot + 1) % 2; slot < CAPACITY; slot += 2)
    if (!taken.has(slot)) {
      seat.slot = slot;
      return;
    }
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: AVATAR,
  start(room, matchId) {
    resetMatch(room, matchId);
    beginMatch(room);
  },
  // A rematch with a rider gone seats a bot in their place.
  rematch(room, matchId) {
    resetMatch(room, matchId);
    beginMatch(room);
  },
  lobby(room, matchId) {
    resetMatch(room, matchId);
  },
};
