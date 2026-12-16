import { type SeatRecord } from "fuse-netcode";
import { trackNames } from "./room.js";
import { config } from "./sim/config.js";
import type { Phase, RaceState } from "./sim/race.js";
import { decodeBattle, encodeBattle } from "./sim/battle.js";
import { type Truck } from "./sim/truck.js";
import { isOffroadPickups, type OffroadPickups } from "./offroad/pickups.js";
import { word, count, isTuple } from "./checkpoint-fields.js";
import { decodeTruck, encodeTruck } from "./truck-checkpoint.js";

const isRacePhase = (value: unknown): value is Phase =>
  value === "countdown" || value === "racing" || value === "finished";
export const encodeRace = (race: RaceState): unknown[] => [
  race.tick,
  race.phase,
  race.rngState,
  race.trackName,
  race.countdownEndTick,
  race.raceEndTick,
  race.trucks.map(encodeTruck),
  [...race.placements],
  [
    race.pickups.waitTicks,
    race.pickups.cashLevel,
    race.pickups.nitroLevel,
    race.pickups.active
      ? [race.pickups.active.kind, race.pickups.active.x, race.pickups.active.y]
      : null,
  ],
  [...race.paceOrder],
  ...(race.battle ? [encodeBattle(race.battle)] : []),
];

function decodePickups(
  raw: unknown,
  trackName: string,
): OffroadPickups | undefined {
  if (!isTuple(raw, 4)) return;
  const [waitTicks, cashLevel, nitroLevel, item] = raw;
  if (item !== null && !isTuple(item, 3)) return;
  const state = {
    waitTicks,
    cashLevel,
    nitroLevel,
    active: item === null ? null : { kind: item[0], x: item[1], y: item[2] },
  };
  return isOffroadPickups(state, trackNames().indexOf(trackName) % 8)
    ? state
    : undefined;
}

/** Both the published order and Ivan's retained tie order rank each slot exactly once. */
function decodeOrder(raw: unknown, slots: number): number[] | undefined {
  if (!isTuple(raw, slots)) return;
  const order: number[] = [];
  for (const place of raw) {
    if (!count(place, slots - 1) || order.includes(place)) return;
    order.push(place);
  }
  return order;
}

function decodeRaceHeader(raw: readonly unknown[], roomTick: number) {
  const [tick, phase, rngState, trackName, countdownEndTick, raceEndTick] = raw;
  if (
    !count(tick, roomTick * 2) ||
    !isRacePhase(phase) ||
    !word(rngState) ||
    typeof trackName !== "string" ||
    !trackNames().includes(trackName) ||
    countdownEndTick !== config.countdownTicks ||
    (phase === "countdown") !== tick < countdownEndTick ||
    typeof raceEndTick !== "number" ||
    raceEndTick !== (phase === "finished" ? tick : 0)
  )
    return;
  return {
    tick,
    phase,
    rngState,
    trackName,
    countdownEndTick,
    raceEndTick,
  };
}

function decodeTrucks(
  rawTrucks: readonly unknown[],
  grid: readonly string[],
  seats: ReadonlyMap<string, SeatRecord>,
  tick: number,
  trackName: string,
) {
  const trucks: Truck[] = [];
  for (const [slot, rawTruck] of rawTrucks.entries()) {
    const truck = decodeTruck(rawTruck, {
      slot,
      slots: grid.length,
      tick,
      trackName,
      bot: seats.get(grid[slot]!)?.bot,
    });
    if (!truck) return;
    trucks.push(truck);
  }
  return trucks;
}
function decodeStandings(
  trucks: Truck[],
  rawPlacements: unknown,
  rawPaceOrder: unknown,
  header: Pick<RaceState, "phase" | "raceEndTick">,
) {
  const { phase, raceEndTick } = header;
  const placements = decodeOrder(rawPlacements, trucks.length);
  const paceOrder = decodeOrder(rawPaceOrder, trucks.length);
  if (!placements || !paceOrder) return;
  if (!symmetricContacts(trucks)) return;
  const winner = trucks[placements[0]!]!;
  if (
    (phase === "finished") !== winner.finishedTick > 0 ||
    trucks.some((t) => t.finishedTick !== 0 && t.finishedTick !== raceEndTick)
  )
    return;
  return { placements, paceOrder };
}
export function decodeRace(
  raw: unknown,
  grid: readonly string[],
  seats: ReadonlyMap<string, SeatRecord>,
  roomTick: number,
): RaceState | undefined {
  if (
    !Array.isArray(raw) ||
    (raw.length !== 10 && raw.length !== 11) ||
    !grid.length
  )
    return;
  const header = decodeRaceHeader(raw, roomTick);
  const [, , , , , , rawTrucks, rawPlacements, rawPickups, rawPaceOrder] = raw;
  if (!header || !isTuple(rawTrucks, grid.length)) return;
  const { tick, trackName } = header;
  const pickups = decodePickups(rawPickups, trackName);
  if (!pickups) return;
  const battle =
    raw.length === 11
      ? decodeBattle(raw[10], trackName, grid.length, tick)
      : undefined;
  if (raw.length === 11 && !battle) return;
  const trucks = decodeTrucks(rawTrucks, grid, seats, tick, trackName);
  if (!trucks) return;
  const order = decodeStandings(trucks, rawPlacements, rawPaceOrder, header);
  if (!order) return;
  return {
    ...header,
    trucks,
    ...order,
    pickups,
    ...(battle ? { battle } : {}),
  };
}

/** Each pair's old contact bit must agree before either truck can exchange momentum next step. */
function symmetricContacts(trucks: readonly Truck[]): boolean {
  for (const a of trucks)
    for (const b of trucks.slice(a.slot + 1))
      if (((a.contactMask >>> b.slot) & 1) !== ((b.contactMask >>> a.slot) & 1))
        return false;
  return true;
}
