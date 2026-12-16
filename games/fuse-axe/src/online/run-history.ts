import { type World } from "../engine/index.js";
import { runResult } from "./activity.js";
import { playerOf, type Room, type Outcome } from "./room.js";

/** Adds the stage's tallies, from its world, to the run's: once, as the stage ends. */
export function bank(
  room: Room,
  world: World,
  tick: number,
  outcome: "clear" | "defeat",
): void {
  room.tally = room.tally.map((row) => {
    const hero = world.heroes.find((each) => each.seat === row.seat);
    return hero
      ? {
          ...row,
          damage: row.damage + hero.damage,
          knockdowns: row.knockdowns + hero.knockdowns,
        }
      : row;
  });
  const entrants = world.heroes.flatMap((hero) => {
    const seat = playerOf(room, hero.seat, hero.kind);
    return seat ? [{ hero, seat }] : [];
  });
  const finishers = entrants
    .filter(({ seat }) => !seat.bot && seat.connected)
    .map(({ seat }) => seat.id)
    .sort();
  if (entrants.length)
    room.history.push({
      tick,
      result: {
        matchId: room.matchId,
        round: room.round,
        length: 1,
        finishers,
        players: entrants.map(({ hero, seat }) => ({
          playerId: seat.id,
          name: seat.name,
          slot: seat.slot,
          roundsPlayed: 1,
          roundWins: 0,
          matchScoreUnits: outcome === "clear" ? 1 : 0,
          matchPlacement: 1,
          earlyExits: seat.bot || finishers.includes(seat.id) ? 0 : 1,
          damage: hero.damage,
          knockdowns: hero.knockdowns,
          outcome,
        })),
      },
    });
  room.history = room.history.slice(-45);
}
/** The run is over: nothing is held from here on, no clock runs, and the next run's heroes are picked. */
export function finish(room: Room, outcome: Outcome): void {
  room.stage = "over";
  room.outcome = outcome;
  room.until = 0;
  room.held = {};
  if (outcome === "victory" || outcome === "defeat") {
    const finishers = [...room.seats.values()]
      .filter((seat) => !seat.bot && !seat.watcher && seat.connected)
      .map((seat) => seat.id);
    const result = runResult(
      room.history,
      room.matchId,
      room.round,
      outcome,
      finishers,
    );
    if (result) room.history.push({ tick: room.tick + 1, result });
    room.history = room.history.slice(-45);
  }
}
