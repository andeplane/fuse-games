import { type SeatRecord } from "fuse-netcode";
import {
  STEPS_PER_TICK,
  campOver,
  defeated,
  seedOf,
  stageCleared,
  type World,
} from "../engine/index.js";
import {
  LAST_STAGE,
  CLEAR_TICKS,
  CONTINUE_TICKS,
  heroOf,
  seatAt,
  type Room,
} from "./room.js";

function campHolds(room: Room, world: World) {
  return (
    room.stage === "between" &&
    room.outcome === "" &&
    room.until === 0 &&
    !room.continued &&
    room.round < LAST_STAGE &&
    !campOver(world)
  );
}

function resultHolds(room: Room, world: World, cleared: boolean) {
  return (
    room.until === 0 &&
    (room.outcome === "victory"
      ? cleared && room.round === LAST_STAGE
      : room.outcome === "defeat" && !cleared && defeated(world))
  );
}

function clockRunning(room: Room, span: number) {
  return room.until > room.tick && room.until <= room.tick + span;
}

function continueHolds(room: Room, world: World) {
  if (!defeated(world)) return room.until === 0;
  return !room.continued && clockRunning(room, CONTINUE_TICKS);
}

/**
 * Where the stage flow can stand, as the fold leaves it. A run in play has no outcome and an uncleared stage (a
 * cleared one moves on at once); its clock runs exactly while every hero is out, and only with the continue unspent,
 * for no more than the countdown. Between stages the stage is cleared and the tally's clock runs, or then camp, short
 * of the last stage, is not yet over (it moves on at once) and no clock runs, the continue put by with the stage it
 * was for. Over, no clock runs: a won run cleared the last stage, a lost one has every hero out.
 */
function flowHolds(room: Room, world: World): boolean {
  const cleared = stageCleared(world);
  if (world.camp) return campHolds(room, world);
  if (room.stage === "running")
    return room.outcome === "" && !cleared && continueHolds(room, world);
  if (room.stage === "between")
    return room.outcome === "" && cleared && clockRunning(room, CLEAR_TICKS);
  return resultHolds(room, world, cleared);
}

/**
 * The run's banked tallies: a row per hero of the run in seat order. In stage 1 they are exactly the world's heroes:
 * nothing is banked while it runs, and once it has ended its own tallies are, exactly. A later stage's world has the
 * heroes still here, so the rows are at least those (a hero that left keeps its row), each the hero the world has in
 * that seat, and once the stage has ended a row holds at least that hero's tallies in it. So does camp's world, after
 * any stage: its heroes are the ones still here, and it tallies nothing.
 */
function tallyHolds(room: Room, world: World): boolean {
  const banked = room.stage !== "running",
    exact = room.round === 1 && !world.camp,
    rows = new Map(room.tally.map((row) => [row.seat, row]));
  if (exact && room.tally.length !== world.heroes.length) return false;
  return (
    room.tally.every(
      (row, index) => index === 0 || row.seat > room.tally[index - 1]!.seat,
    ) &&
    world.heroes.every((hero) => {
      const row = rows.get(hero.seat);
      if (!row || row.kind !== hero.kind) return false;
      if (!banked) return !exact || (row.damage === 0 && row.knockdowns === 0);
      return exact
        ? row.damage === hero.damage && row.knockdowns === hero.knockdowns
        : row.damage >= hero.damage && row.knockdowns >= hero.knockdowns;
    })
  );
}

function emptyLobby(room: Room) {
  return (
    room.stage === "lobby" &&
    room.round === 0 &&
    Object.keys(room.held).length === 0 &&
    room.until === 0 &&
    !room.continued &&
    room.outcome === "" &&
    room.tally.length === 0
  );
}

function validClock(room: Room, world: World) {
  return !(
    room.stage === "lobby" ||
    room.round === 0 ||
    world.step % STEPS_PER_TICK !== 0 ||
    world.step > room.tick * STEPS_PER_TICK ||
    world.seed !==
      seedOf(`${room.matchId}:${room.round}${world.camp ? ":camp" : ""}`) ||
    world.stage !== room.round ||
    world.heroes.length === 0
  );
}

function validPlayers(room: Room, world: World) {
  if (
    room.stage !== "running" &&
    !world.camp &&
    Object.keys(room.held).length > 0
  )
    return false;
  const plays = (seat: SeatRecord | undefined): seat is SeatRecord =>
    !!seat &&
    !seat.watcher &&
    world.heroes.some(
      (hero) => hero.seat === seat.slot && hero.kind === heroOf(seat),
    );
  return (
    Object.keys(room.held).every((id) => {
      const seat = room.seats.get(id);
      return plays(seat) && !seat.bot;
    }) &&
    (room.stage !== "running" ||
      world.heroes.every((hero) => plays(seatAt(room, hero.seat))))
  );
}

/**
 * What spans the fields. The lobby has no stage, no world, nothing held, no clock, no continue spent, no outcome and
 * no tallies. A run has a world: the one `beginStage` seeds for this run and stage (or `makeCamp` for its camp), of
 * that stage and with a hero at least, run whole log ticks no later than this one; every hero's seat is held for it in
 * play by a member playing that hero, and only a human playing a hero holds bits, and only in play or at camp: the
 * stage flow clears them as a stage ends, so a tally and a run that is over hold none and a pick after game over
 * leaves a checkpoint that still decodes. The flow and the tallies hold (`flowHolds`, `tallyHolds`).
 */
export function consistent(room: Room): boolean {
  const world = room.world;
  if (!world) return emptyLobby(room);
  return (
    validClock(room, world) &&
    flowHolds(room, world) &&
    tallyHolds(room, world) &&
    validPlayers(room, world)
  );
}
