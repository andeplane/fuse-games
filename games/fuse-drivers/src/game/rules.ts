import {
  applyManagementTick,
  type LifecycleHooks,
  type ManagementOrigin,
} from "fuse-netcode";
import { MAX_WATCHERS } from "./basics.js";
import { BASE_STATS } from "./sim/config.js";
import { createRace } from "./sim/race.js";
import { OFFROAD_COURSE_NAMES } from "./offroad/course.js";
import {
  campaignVariant,
  createOffroadDriver,
  firstCampaignRace,
  nextCampaignRace,
} from "./offroad/campaign.js";
import {
  trackFor,
  players,
  seriesComplete,
  parseSettings,
  type FuseDriversRoom,
  type FuseDriversEvent,
  type FuseDriversSettings,
} from "./room.js";
import { shop, syncLobbyGarage } from "./garage.js";
import type { Streams } from "./room-input.js";
import { advanceRace } from "./race-tick.js";

/** Seeds a race from the match id, so every peer lines up the same grid on the same map. */
function startRace(
  room: FuseDriversRoom,
  matchId: string,
  continuing: boolean,
): void {
  room.matchId = matchId;
  room.seriesRace = continuing ? room.seriesRace + 1 : 1;
  if (!continuing) room.seriesLength = room.settings.races;
  const grid = players(room);
  const previousOrder =
    continuing && room.race
      ? room.race.placements
          .map((slot) => room.grid[slot])
          .filter((id) => grid.some((seat) => seat.id === id))
      : [];
  const ranked = [
    ...previousOrder,
    ...grid.map((seat) => seat.id).filter((id) => !previousOrder.includes(id)),
  ];
  const gridOrder = continuing
    ? grid.map((seat) => ranked.indexOf(seat.id))
    : undefined;
  room.campaignIndex = continuing
    ? nextCampaignRace(room.campaignIndex)
    : firstCampaignRace(OFFROAD_COURSE_NAMES.indexOf(room.settings.track));
  room.garage = Object.fromEntries(
    grid.map((seat) => [
      seat.id,
      room.garage[seat.id] ?? createOffroadDriver(),
    ]),
  );
  room.grid = grid.map((seat) => seat.id);
  room.controls = {};
  room.finishSeats = [];
  room.finishTick = 0;
  let seed = 0x811c9dc5;
  for (let i = 0; i < matchId.length; i++)
    seed = Math.imul(seed ^ matchId.charCodeAt(i), 0x01000193) >>> 0;
  room.race = createRace(
    trackFor(OFFROAD_COURSE_NAMES[campaignVariant(room.campaignIndex)]!),
    seed,
    grid.map(() => BASE_STATS),
    grid.map((seat) => seat.bot),
    room.campaignIndex,
    grid.map((seat) => (seat.bot ? undefined : room.garage[seat.id])),
    gridOrder,
    continuing
      ? room.race?.battle
        ? "battle"
        : "classic"
      : room.settings.mode,
  );
}

export const lifecycle: LifecycleHooks<FuseDriversRoom, FuseDriversSettings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: "robot",
  start(room, matchId) {
    room.round = 1;
    startRace(room, matchId, false);
    room.stage = "running";
  },
  rematch(room, matchId) {
    if (seriesComplete(room)) return;
    // Fuse keeps the room's racers together for the next heat. The DOS continue
    // countdown could retire a human here; credits in this room fund shop purchases.
    room.round = 1;
    startRace(room, matchId, true);
    room.stage = "running";
  },
  lobby(room, matchId) {
    room.matchId = matchId;
    room.round = 1;
    room.stage = "lobby";
    room.campaignIndex = -1;
    room.seriesRace = 0;
    room.seriesLength = 0;
    room.garage = {};
    delete room.race;
    room.grid = [];
    room.controls = {};
    room.finishSeats = [];
    room.finishTick = 0;
  },
};

/**
 * One log tick: management first, then each seat's control changes, then the race steps.
 *
 * The 20 Hz log runs seven simulation steps per six ticks. The renderer uses the same schedule.
 */
export function foldTick(
  room: FuseDriversRoom,
  creatorId: string,
  streams: Streams,
): FuseDriversEvent[] {
  const tick = room.tick + 1;
  admit(room, creatorId, streams, tick);
  const race = room.race;
  // The mode is a series rule: only a lobby can change it, including in a tick
  // that contains both the selection and START.
  if (race) {
    const mode = race.battle ? "battle" : "classic";
    if (room.settings.mode !== mode) room.settings = { ...room.settings, mode };
  }
  if (room.stage === "lobby") syncLobbyGarage(room);
  if (room.stage === "lobby" || room.stage === "over")
    shop(room, streams, tick);
  const events: FuseDriversEvent[] = [];
  if (race && room.stage === "running")
    advanceRace(room, race, streams, tick, events);

  room.tick = tick;
  return events;
}

function admit(
  room: FuseDriversRoom,
  creatorId: string,
  streams: Streams,
  tick: number,
) {
  const generations = new Map(
    [...room.seats.values()].map((seat) => [seat.id, seat.generation]),
  );
  const hooks = {
    ...lifecycle,
    start(r: FuseDriversRoom, id: string, origin?: ManagementOrigin) {
      syncLobbyGarage(r);
      shop(r, streams, tick, origin);
      lifecycle.start(r, id);
    },
    rematch(r: FuseDriversRoom, id: string, origin?: ManagementOrigin) {
      // The host's own earlier buys precede NEXT. Other active drivers have
      // until this closing tick; all still have to quote the closing finish.
      shop(r, streams, tick, origin);
      lifecycle.rematch(r, id);
    },
  };
  applyManagementTick(room, tick, creatorId, streams, hooks);

  // Held input belongs to the page generation that logged it. Admission of a new
  // page must release the previous page even when no disconnect was received.
  for (const id of Object.keys(room.controls)) {
    const seat = room.seats.get(id);
    if (!seat || seat.watcher || generations.get(id) !== seat.generation)
      room.controls[id] = 0;
  }
}

export * from "./room.js";

export * from "./entries.js";
