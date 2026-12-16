import {
  applyManagementTick,
  type LifecycleHooks,
  type SeatRecord,
  type StreamEntries,
  entriesForGeneration,
} from "fuse-netcode";
import {
  INPUT_MASK,
  botInput,
  campOver,
  carryOf,
  createWorld,
  defeated,
  revive,
  seedOf,
  stageCleared,
  stepTick,
  type HeroEntry,
  type World,
} from "../engine/index.js";
import { BOT_AVATAR } from "./names.js";
import {
  PLAY,
  PICK,
  CONTINUE,
  picksApply,
  MAX_WATCHERS,
  LAST_STAGE,
  CLEAR_TICKS,
  CONTINUE_TICKS,
  parseSettings,
  heroOf,
  playerOf,
  seatAt,
  entrants,
  type Room,
  type Entry,
  type Settings,
} from "./room.js";
import { bank, finish } from "./run-history.js";

function toLobby(room: Room, matchId: string): void {
  room.matchId = matchId;
  room.stage = "lobby";
  room.round = 0;
  room.held = {};
  room.world = null;
  room.until = 0;
  room.continued = false;
  room.outcome = "";
  room.tally = [];
}

/**
 * Stage `round` of the run for `heroes`: that stage's world, seeded for the run and the stage
 * (`seedOf("matchId:round")`, which the checkpoint holds every world to), nothing held, no clock running and the
 * stage's continue unspent.
 */
function beginStage(room: Room, round: number, heroes: HeroEntry[]): void {
  room.stage = "running";
  room.round = round;
  room.held = {};
  room.until = 0;
  room.continued = false;
  room.world = createWorld({
    seed: seedOf(`${room.matchId}:${round}`),
    heroes,
    stage: round,
  });
}

/** Stage 1 for everyone seated, with nothing tallied yet, or (nobody left to play) an empty lobby again. */
function startRun(room: Room, matchId: string): void {
  const seats = entrants(room);
  if (!seats.length) return toLobby(room, matchId);
  const heroes = seats.map((seat) => ({ seat: seat.slot, kind: heroOf(seat) }));
  room.matchId = matchId;
  room.outcome = "";
  room.tally = heroes.map(({ seat, kind }) => ({
    seat,
    kind,
    damage: 0,
    knockdowns: 0,
  }));
  beginStage(room, 1, heroes);
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: BOT_AVATAR,
  start(room, matchId) {
    if (entrants(room).length) startRun(room, matchId);
  },
  // From "over" only (the netcode's rule): a won or lost run sets out again with whoever is seated now.
  rematch: startRun,
  lobby: toLobby,
};

/**
 * The heroes of the world who go on, under the policy in design.md ("Stage flow"): each one whose seat is still here
 * (`playerOf`), with the lives it has, one that went out with one, and its magic pots and health (`carryOf`). The hero
 * belongs to its slot, not to a member: a newcomer in the freed slot, or a bot added there, who plays the same hero
 * carries it on as the one who left would, while one playing another hero leaves it behind.
 */
const goingOn = (room: Room): HeroEntry[] =>
  room
    .world!.heroes.filter((hero) => playerOf(room, hero.seat, hero.kind))
    .map((hero) => ({
      seat: hero.seat,
      kind: hero.kind,
      carry: carryOf(hero),
    }));
/**
 * The stage-clear tally has shown. Past the last stage (`LAST_STAGE`) the run is won; otherwise the party makes camp
 * (`camp.ts` in the engine): the camp's world after this stage, seeded `seedOf("matchId:round:camp")`, with the heroes
 * going on (`goingOn`), nothing held and no clock, and the stage's continue put by (the next stage has a fresh one).
 * With none of them left the run is over and the room an empty lobby.
 */
function makeCamp(room: Room): void {
  if (room.round >= LAST_STAGE) return finish(room, "victory");
  const heroes = goingOn(room);
  if (!heroes.length) return toLobby(room, room.matchId);
  room.held = {};
  room.until = 0;
  room.continued = false;
  room.world = createWorld({
    seed: seedOf(`${room.matchId}:${room.round}:camp`),
    heroes,
    stage: room.round,
    camp: true,
  });
}

/**
 * Camp is over (`campOver`): the next stage begins with the heroes going on from it (`goingOn`), their tallies banked
 * in the room and a fresh continue; with none of them left the run is over and the room an empty lobby.
 */
function nextStage(room: Room): void {
  const heroes = goingOn(room);
  if (!heroes.length) return toLobby(room, room.matchId);
  beginStage(room, room.round + 1, heroes);
}

/** The seat's own entries at `tick`, from the stream generation its controls follow, in seq order. */
function ownEntries(
  seat: SeatRecord,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): Entry[] {
  const stream = streams.get(seat.id);
  const entries = entriesForGeneration(stream, seat.generation);
  return entries
    .filter((entry) => entry[1] === tick)
    .sort((a, b) => a[0] - b[0]);
}

function humanInput(room: Room, seat: SeatRecord, entries: readonly Entry[]) {
  let tapped = 0;
  let bits = room.held[seat.id] ?? 0;
  for (const entry of entries)
    if (
      entry[2] === PLAY &&
      entry[3] === room.matchId &&
      entry[4] === room.round
    ) {
      tapped |= entry[5] & INPUT_MASK;
      bits = entry[5] & INPUT_MASK;
    }
  return { bits, tapped };
}

/**
 * Every hero's controls for one tick and its steps: a seat's latest bits this stage are held for every step, and
 * every entry it logged this tick is folded into the first (`first = last | every tap`), so a tap shorter than a
 * tick still presses. A bot's bits are `botInput`'s from the world as the tick begins, following the heroes present
 * players steer: every replica folds the same, and the room keeps none of them (the world holds what a bot pressed).
 * An absent or away seat holds nothing, and so (at camp) does a hero with no seat playing it (`playerOf`); the room
 * holds bits for the heroes' present human seats only.
 */
function playTick(
  room: Room,
  world: World,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): World {
  const held: number[] = [],
    first: number[] = [],
    kept: Record<string, number> = {};
  const seats = world.heroes.map((hero) =>
    playerOf(room, hero.seat, hero.kind),
  );
  const humans = world.heroes
    .filter((_, index) => !seats[index]?.bot && seats[index]?.connected)
    .map((hero) => hero.id);
  for (const [index, hero] of world.heroes.entries()) {
    const seat = seats[index];
    if (seat?.bot) {
      held[hero.seat] = first[hero.seat] = botInput(world, hero.id, humans);
      continue;
    }
    if (!seat?.connected) {
      held[hero.seat] = first[hero.seat] = 0;
      continue;
    }
    const { bits, tapped } = humanInput(
      room,
      seat,
      ownEntries(seat, streams, tick),
    );
    if (bits) kept[seat.id] = bits;
    held[hero.seat] = bits;
    first[hero.seat] = bits | tapped;
  }
  room.held = kept;
  return stepTick(world, held, first);
}

/**
 * Whether a hero of the run voted to continue it at `tick`: a CONTINUE for this run and stage from the seat of a hero
 * in the world, played by a present human. A bot logs nothing and a watcher plays no hero, so neither has a vote.
 */
function continues(
  room: Room,
  world: World,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): boolean {
  return world.heroes.some((hero) => {
    const seat = seatAt(room, hero.seat)!;
    return (
      !seat.bot &&
      seat.connected &&
      ownEntries(seat, streams, tick).some(
        (entry) =>
          entry[2] === CONTINUE &&
          entry[3] === room.matchId &&
          entry[4] === room.round,
      )
    );
  });
}

/**
 * A log tick of a run. While the continue countdown runs, a hero's CONTINUE revives the party first (`revive`: every
 * hero drops back in with every life, the waves keep their progress) and spends the stage's continue. Then the
 * controls and the steps. Then the stage flow, in this order: a cleared stage banks its tallies and shows them
 * (`between`), even if every hero has fallen meanwhile; a countdown that has run out loses the run; and a party
 * newly all out starts the countdown, or, with the continue spent, loses the run at once.
 */
function runTick(
  room: Room,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): void {
  if (room.until > 0 && continues(room, room.world!, streams, tick)) {
    room.world = revive(room.world!);
    room.until = 0;
    room.continued = true;
  }
  const world = (room.world = playTick(room, room.world!, streams, tick));
  if (stageCleared(world)) {
    bank(room, world, tick, "clear");
    room.stage = "between";
    room.held = {};
    room.until = tick + CLEAR_TICKS;
  } else if (
    room.until > 0 ? tick >= room.until : defeated(world) && room.continued
  ) {
    bank(room, world, tick, "defeat");
    finish(room, "defeat");
  } else if (room.until === 0 && defeated(world))
    room.until = tick + CONTINUE_TICKS;
}

/**
 * A log tick of camp: the controls and the steps, with no vote to take (nothing at camp hurts a hero), then the next
 * stage once camp is over (`campOver`).
 */
function campTick(
  room: Room,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): void {
  room.world = playTick(room, room.world!, streams, tick);
  if (campOver(room.world)) nextStage(room);
}

function applyPicks(
  room: Room,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
) {
  // Each pick touches only its own seat, so the seats need no order.
  for (const seat of room.seats.values())
    if (!seat.watcher && !seat.bot && seat.connected)
      for (const entry of ownEntries(seat, streams, tick))
        if (entry[2] === PICK) seat.avatarId = entry[3];
}

/**
 * One log tick: management first; then a run's tick (`runTick`); between stages the stage-clear tally's clock, and
 * once it has run out camp's tick (`campTick`); or hero picks in the lobby and after the run.
 */
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
): never[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  if (room.stage === "running") runTick(room, streams, tick);
  else if (room.stage === "between") {
    if (room.world!.camp) campTick(room, streams, tick);
    else if (tick >= room.until) makeCamp(room);
  } else if (picksApply(room.stage)) applyPicks(room, streams, tick);
  room.tick = tick;
  return [];
}
