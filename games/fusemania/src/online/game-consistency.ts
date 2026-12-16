import {
  ranking,
  rating,
  songStats,
  type Library,
  type World,
} from "../engine/index.js";
import type { Room, Entrant, Decided } from "./game.js";
import { plain, seedOf } from "./game-entries.js";
import { currentHistoryReceipts, type FusemaniaReceipt } from "./result.js";
import type { Session } from "./session.js";

function validSessionTotals(
  library: Library,
  session: Session,
  world: World,
  roster: Entrant[],
  decided: Decided,
): boolean {
  // The song just decided is in the totals: every rider has one, no less than this song gave it.
  return !world.players.some((player, slot) => {
    const total = session.totals.find((each) => each.id === roster[slot]!.id);
    const stats = songStats(player);
    return (
      !total ||
      total.bot !== player.bot ||
      total.combo < stats.combo ||
      total.marvelous < stats.marvelous ||
      total.perfect < stats.perfect ||
      total.great < stats.great ||
      total.steps < stats.steps ||
      total.misses < stats.misses ||
      total.earlyExits <
        (player.bot || decided.finishers.includes(player.id) ? 0 : 1) ||
      total.points <
        rating(library.steps(world.song, player.chart)!, player.score)
    );
  });
}

function validSession(library: Library, room: Room, world: World): boolean {
  const { stage, play, session, decided, roster } = room;
  // A match of several songs a session is one of its session's songs, and a single song has no session.
  if (!session) return !(play.songs > 1);
  if (play.songs <= 1) return false;
  const at = stage === "running" ? session.done : session.done - 1;
  if (
    session.length !== play.songs ||
    session.songs.length !== at + 1 ||
    session.songs[at] !== play.song
  )
    return false;
  return (
    decided === null ||
    validSessionTotals(library, session, world, roster, decided)
  );
}

function rosterMatches(world: World, roster: Entrant[], charts: number) {
  return !(
    world.players.length !== roster.length ||
    world.players.some(
      (player, slot) =>
        player.id !== roster[slot]!.id ||
        player.bot !== roster[slot]!.bot ||
        player.chart !== roster[slot]!.chart,
    ) ||
    roster.some((entrant) => entrant.chart >= charts)
  );
}

function validLobby({ stage, roster, decided, session }: Room) {
  // The lobby has no match: no world, no riders and nothing decided, and a session there is between two songs.
  if (stage !== "lobby" || roster.length || decided) return false;
  if (
    session &&
    (session.done >= session.length || session.songs.length !== session.done)
  )
    return false;
  return true;
}

function validMatch(library: Library, room: Room): boolean {
  const {
    world,
    stage,
    epoch,
    matchId: id,
    play,
    decided,
    tick,
    roster,
  } = room;
  if (world === null) return validLobby(room);
  const charts = library.song(play.song)?.charts.length ?? 0;
  if (
    stage === "lobby" ||
    epoch === 0 ||
    world.song !== play.song ||
    world.mode !== play.mode ||
    world.seed !== seedOf(id) ||
    (stage === "running") === (world.phase === "over") ||
    (stage === "over") !== (decided !== null) ||
    !rosterMatches(world, roster, charts) ||
    (decided !== null &&
      (decided.clock > tick ||
        decided.winner !== roster[ranking(library, world)[0]!]!.id))
  )
    return false;
  return validSession(library, room, world);
}

function validHistory(library: Library, room: Room): boolean {
  const { stage, recentResults } = room;
  if (stage === "over") {
    const retained = recentResults.at(-1) ?? [];
    const signature = (receipt: FusemaniaReceipt) =>
      JSON.stringify(receipt, (_key, value) =>
        plain(value)
          ? Object.fromEntries(
              Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
            )
          : value,
      );
    if (
      currentHistoryReceipts(library, room).some(
        (expected) =>
          !retained.some(
            (receipt) => signature(receipt) === signature(expected),
          ),
      )
    )
      return false;
  }
  return true;
}

export function consistentRoom(library: Library, room: Room): boolean {
  return validMatch(library, room) && validHistory(library, room);
}
