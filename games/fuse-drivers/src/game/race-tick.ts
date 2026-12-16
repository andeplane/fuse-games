import { freezeFinishedRace, RETAINED_FINISHES } from "./result.js";
import { step, type RaceState } from "./sim/race.js";
import { payOffroadDriver } from "./offroad/campaign.js";
import {
  trackFor,
  stepsForTick,
  type FuseDriversRoom,
  type FuseDriversEvent,
} from "./room.js";
import { readControls, type Streams } from "./room-input.js";

function finishRace(room: FuseDriversRoom, next: RaceState, tick: number) {
  const garage = { ...room.garage };
  for (const [place, slot] of next.placements.entries()) {
    const id = room.grid[slot]!,
      truck = next.trucks[slot]!;
    if (room.seats.get(id)?.bot === false)
      garage[id] = payOffroadDriver(
        garage[id]!,
        place + 1,
        truck.cash,
        truck.motion.nitros,
      );
  }
  room.garage = garage;
  room.finishTick = tick;
  room.finishSeats = room.grid.flatMap((id) => {
    const seat = room.seats.get(id);
    return seat
      ? [
          {
            id,
            name: seat.name,
            slot: seat.slot,
            connected: seat.connected,
          },
        ]
      : [];
  });
  room.stage = "over";
  const finish = freezeFinishedRace(room);
  if (finish)
    room.recentFinishes = [
      ...room.recentFinishes.slice(1 - RETAINED_FINISHES),
      finish,
    ];
}
function relay(
  room: FuseDriversRoom,
  events: FuseDriversEvent[],
  result: ReturnType<typeof step>,
) {
  for (const event of result.events) {
    const id = "slot" in event ? (room.grid[event.slot] ?? "") : "";
    if (event.type === "lap") events.push({ type: "lap", id, lap: event.lap });
    else if (event.type === "finish")
      events.push({ type: "finish", id, place: event.place });
    else if (event.type === "pickup") events.push({ type: "pickup", id });
  }
}
export function advanceRace(
  room: FuseDriversRoom,
  race: RaceState,
  streams: Streams,
  tick: number,
  events: FuseDriversEvent[],
) {
  const { inputs, botSlots, itemPresses } = readControls(room, streams, tick);
  const track = trackFor(race.trackName);
  let next = race;
  for (let s = 0; s < stepsForTick(tick); s++) {
    const result = step(
      next,
      inputs,
      track,
      botSlots,
      s === 0 ? itemPresses : undefined,
    );
    next = result.state;
    relay(room, events, result);
  }
  room.race = next;
  if (next.phase === "finished") finishRace(room, next, tick);
}
