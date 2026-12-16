import {
  checkpointEntries,
  createHeldInputDecoder,
  createSeatListDecoder,
  hashCheckpointJson,
  uint32,
} from "fuse-netcode";
import {
  CAPACITY,
  OUTER_MS,
  validLoadout,
  decodeWorld,
  encodeWorld,
  isInput,
  parseSettings,
  seedOf,
  type Settings,
  type World,
} from "../engine/index.js";
import { isAvatar, playerKey, validMatchId, validName } from "./names.js";
import {
  LOG_TICK_MS,
  MAX_WATCHERS,
  type Room,
  type Loadout,
} from "./room-model.js";

export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.round,
    room.stage,
    { ...room.settings },
    [...room.seats.values()]
      .sort((a, b) => a.slot - b.slot || (a.id < b.id ? -1 : 1))
      .map((seat) => ({ ...seat })),
    { ...room.play },
    checkpointEntries(room.held),
    checkpointEntries(room.loadouts).map(([id, weapons]) => [id, [...weapons]]),
    room.world ? encodeWorld(room.world) : null,
    room.simulationTick,
    checkpointEntries(room.pendingPressed),
  ];
}
const decodeHeld = createHeldInputDecoder({
  capacity: CAPACITY,
  playerKey,
  isInput,
});

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  playerKey,
  validName,
  validAvatar: isAvatar,
});

function decodeLoadouts(
  rawLoadouts: unknown[],
  seats: Room["seats"],
  settings: Settings,
) {
  const loadouts: Record<string, Loadout> = {};
  for (const pair of rawLoadouts) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !playerKey(pair[0]) ||
      Object.hasOwn(loadouts, pair[0]) ||
      !seats.has(pair[0]) ||
      seats.get(pair[0])!.watcher ||
      !validLoadout(pair[1], settings)
    )
      return;
    loadouts[pair[0]] = [...pair[1]];
  }

  return loadouts;
}

type Snapshot = Pick<
  Room,
  "simulationTick" | "stage" | "seats" | "play" | "matchId"
>;

function inconsistentWorld(
  world: World,
  { stage, simulationTick, seats, matchId, play }: Snapshot,
) {
  return (
    (stage === "over") !== (world.phase === "done") ||
    world.seed !== seedOf(matchId) ||
    world.elapsedMs > simulationTick * OUTER_MS ||
    Object.entries(play).some(
      ([key, value]) =>
        Object.entries(world.settings).find(([name]) => name === key)?.[1] !==
        value,
    ) ||
    world.worms.some((worm) => {
      const seat = seats.get(worm.id);
      if (stage === "running" && (!seat || seat.watcher)) return true;
      return seat && !seat.watcher && Boolean(worm.ai) !== seat.bot;
    })
  );
}

function decodeHeader(fields: readonly unknown[], tick: number) {
  if (fields.length !== 11 || !uint32(tick)) return;
  const [
    matchId,
    round,
    stage,
    rawSettings,
    rawSeats,
    rawPlay,
    rawHeld,
    rawLoadouts,
    rawWorld,
    simulationTick,
    rawPendingPressed,
  ] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay);
  if (
    !validMatchId(matchId) ||
    (round !== 0 && round !== 1) ||
    (stage !== "lobby" && stage !== "running" && stage !== "over") ||
    !settings ||
    !play ||
    !uint32(simulationTick) ||
    simulationTick !== (tick * LOG_TICK_MS) / OUTER_MS ||
    !Array.isArray(rawLoadouts) ||
    rawLoadouts.length > CAPACITY
  )
    return;

  return {
    matchId,
    round,
    stage,
    settings,
    play,
    simulationTick,
    rawLoadouts,
    rawSeats,
    rawHeld,
    rawPendingPressed,
    rawWorld,
  } as const;
}

export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  const header = decodeHeader(fields, tick);
  if (!header) return;
  const {
    matchId,
    round,
    stage,
    settings,
    play,
    simulationTick,
    rawLoadouts,
    rawSeats,
    rawHeld,
    rawPendingPressed,
    rawWorld,
  } = header;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const held = decodeHeld(rawHeld),
    pendingPressed = decodeHeld(rawPendingPressed);
  if (!held || !pendingPressed) return;

  const loadouts = decodeLoadouts(
    rawLoadouts,
    seats,
    stage === "lobby" ? settings : play,
  );
  if (!loadouts) return;
  const world = rawWorld === null ? null : decodeWorld(rawWorld);
  if (
    world === undefined ||
    (stage === "lobby") !== (round === 0) ||
    (stage === "lobby") !== (world === null) ||
    (world &&
      inconsistentWorld(world, {
        seats,
        stage,
        simulationTick,
        play,
        matchId,
      })) ||
    [...Object.keys(held), ...Object.keys(pendingPressed)].some(
      (id) =>
        stage !== "running" ||
        !world?.worms.some((worm) => worm.id === id && worm.weaponsReady) ||
        !seats.get(id)?.connected ||
        seats.get(id)?.bot ||
        seats.get(id)?.watcher,
    )
  )
    return;
  return {
    tick,
    simulationTick,
    matchId,
    round,
    stage,
    seats,
    settings,
    play,
    held,
    pendingPressed,
    loadouts,
    winner: world?.winner ?? "",
    world,
  };
}
export function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}
