import {
  checkpointEntries,
  orderedSeats,
  decodeSingleWinner as decodeDecided,
  createSeatListDecoder,
  uint32,
  type SeatRecord,
} from "fuse-netcode";
import {
  CAPACITY,
  decodeWorld,
  encodeWorld,
  type Library,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { isAvatar, playerKey, validMatchId } from "./names.js";
import type { Room, RoomStage, Settings, Entrant, Hold } from "./game.js";
import { MAX_WATCHERS, HOLD_TICKS, chartIndex } from "./game-entries.js";
import { parseRecentResults } from "./result.js";
import { decodeSession, encodeSession } from "./session.js";
import { consistentRoom } from "./game-consistency.js";

const STAGES: readonly RoomStage[] = ["lobby", "running", "over"];
const FIELDS = 15;
const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  playerKey,
  validName,
  validAvatar: isAvatar,
});

function decodePicks(
  raw: unknown,
  seats: ReadonlyMap<string, SeatRecord>,
): Record<string, number> | undefined {
  if (!Array.isArray(raw) || raw.length > CAPACITY) return;
  const picks: Record<string, number> = {};
  for (const pair of raw) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !playerKey(pair[0]) ||
      Object.hasOwn(picks, pair[0]) ||
      // Only a seated rider has a pick.
      seats.get(pair[0])?.watcher !== undefined ||
      !seats.has(pair[0]) ||
      !chartIndex(pair[1])
    )
      return;
    picks[pair[0]] = pair[1];
  }
  return picks;
}

function decodeRoster(raw: unknown): Entrant[] | undefined {
  if (!Array.isArray(raw) || raw.length > CAPACITY) return;
  const roster: Entrant[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 4) return;
    const [id, name, bot, chart] = item as unknown[];
    if (
      !playerKey(id) ||
      !validName(name) ||
      typeof bot !== "boolean" ||
      !chartIndex(chart) ||
      roster.some((entrant) => entrant.id === id)
    )
      return;
    roster.push({ id, name, slot: roster.length, bot, chart });
  }
  return roster;
}

export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.stage,
    { ...room.settings },
    orderedSeats(room.seats.values()).map((seat) => ({ ...seat })),
    { ...room.play },
    checkpointEntries(room.picks),
    room.roster.map((entrant) => [
      entrant.id,
      entrant.name,
      entrant.bot,
      entrant.chart,
    ]),
    room.decided
      ? [room.decided.clock, room.decided.winner, [...room.decided.finishers]]
      : null,
    room.world ? encodeWorld(room.world) : null,
    room.epoch,
    encodeSession(room.session),
    room.hold
      ? [room.hold.ticks, [...room.hold.ready], room.hold.screen]
      : null,
    room.matchStartTick,
    structuredClone(room.recentResults),
    [room.lobbyReady.revision, [...room.lobbyReady.ids]],
  ];
}

function decodeReadyList(
  ready: unknown[],
  seats: Room["seats"],
  screenReady: boolean,
): string[] | undefined {
  // At most one of them is no seat: the shared screen, which only a shared screen room has.
  if (
    ready.length > seats.size + 1 ||
    !ready.every(
      (member, index): member is string =>
        playerKey(member) &&
        seats.get(member)?.bot !== true &&
        (index === 0 || (ready[index - 1] as string) < member),
    ) ||
    ready.filter((member) => !seats.has(member)).length > (screenReady ? 1 : 0)
  )
    return;
  return [...ready];
}

function decodeHold(
  rawHold: unknown,
  stage: RoomStage,
  play: Settings,
  seats: Room["seats"],
): Hold | null | undefined {
  if (rawHold === null) return null;
  // Only a running song is held, by members of the room, each named once and in order.
  if (
    stage !== "running" ||
    !Array.isArray(rawHold) ||
    rawHold.length !== 3 ||
    !uint32(rawHold[0]) ||
    rawHold[0] > HOLD_TICKS ||
    !Array.isArray(rawHold[1]) ||
    typeof rawHold[2] !== "boolean" ||
    (rawHold[2] && !play.display)
  )
    return;
  const ready = decodeReadyList(rawHold[1], seats, play.display && !rawHold[2]);
  if (!ready) return;
  return { ticks: rawHold[0], ready, screen: rawHold[2] };
}

function decodeLobbyReady(
  rawLobbyReady: unknown,
  stage: RoomStage,
  seats: Room["seats"],
  tick: number,
): Room["lobbyReady"] | undefined {
  if (
    !Array.isArray(rawLobbyReady) ||
    rawLobbyReady.length !== 2 ||
    !uint32(rawLobbyReady[0]) ||
    rawLobbyReady[0] > tick ||
    !Array.isArray(rawLobbyReady[1]) ||
    rawLobbyReady[1].length > CAPACITY ||
    (stage !== "lobby" && rawLobbyReady[1].length)
  )
    return;
  const lobbyIds: unknown[] = rawLobbyReady[1];
  if (
    !lobbyIds.every((id, index): id is string => {
      if (
        !playerKey(id) ||
        (index > 0 && (lobbyIds[index - 1] as string) >= id)
      )
        return false;
      const seat = seats.get(id);
      return Boolean(seat?.connected && !seat.bot && !seat.watcher);
    })
  )
    return;
  return { revision: rawLobbyReady[0], ids: [...lobbyIds] };
}

function decodeRound(
  id: unknown,
  matchStartTick: unknown,
  epoch: unknown,
  stage: unknown,
  tick: number,
) {
  if (
    !validMatchId(id) ||
    !uint32(matchStartTick) ||
    matchStartTick > tick ||
    !STAGES.some((known) => known === stage) ||
    !uint32(epoch) ||
    epoch > tick
  )
    return;
  return { matchId: id, matchStartTick, epoch, stage: stage as RoomStage };
}

function decodeMatch(
  library: Library,
  roster: Entrant[],
  matchStartTick: number,
  {
    rawDecided,
    rawWorld,
    rawSession,
  }: { rawDecided: unknown; rawWorld: unknown; rawSession: unknown },
) {
  const decided = decodeDecided(rawDecided, roster);
  const world = rawWorld === null ? null : decodeWorld(library, rawWorld);
  const session = decodeSession(
    rawSession,
    (song) => library.song(song) !== undefined,
  );
  if (
    decided === undefined ||
    (decided !== null && decided.clock < matchStartTick) ||
    world === undefined ||
    session === undefined
  )
    return;
  return { decided, world, session };
}

/**
 * The room a checkpoint describes, or nothing: every field is checked on its own and against the others, and the
 * room is built only once all of them hold, so a refused checkpoint leaves no half-read state behind.
 */
export function decodeRoom(
  library: Library,
  parseSettings: (value: unknown) => Settings | undefined,
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  if (fields.length !== FIELDS || !uint32(tick)) return;
  const [
    id,
    stage,
    rawSettings,
    rawSeats,
    rawPlay,
    rawPicks,
    rawRoster,
    rawDecided,
    rawWorld,
    epoch,
    rawSession,
    rawHold,
    matchStartTick,
    rawRecentResults,
    rawLobbyReady,
  ] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay),
    seats = decodeSeats(rawSeats),
    roster = decodeRoster(rawRoster);
  const recentResults = parseRecentResults(rawRecentResults, tick, library);
  const round = decodeRound(id, matchStartTick, epoch, stage, tick);
  if (!round || !settings || !play || !seats || !roster || !recentResults)
    return;
  const picks = decodePicks(rawPicks, seats);
  const match = decodeMatch(library, roster, round.matchStartTick, {
    rawDecided,
    rawWorld,
    rawSession,
  });
  if (!picks || !match) return;
  const hold = decodeHold(rawHold, round.stage, play, seats);
  const lobbyReady = decodeLobbyReady(rawLobbyReady, round.stage, seats, tick);
  if (hold === undefined || !lobbyReady) return;
  const room: Room = {
    tick,
    matchStartTick: round.matchStartTick,
    matchId: round.matchId,
    epoch: round.epoch,
    stage: round.stage,
    seats,
    settings,
    play,
    picks,
    roster,
    ...match,
    hold,
    recentResults,
    lobbyReady,
  };
  return consistentRoom(library, room) ? room : undefined;
}
