/**
 * The world as checkpoint fields: nested integer tuples in a fixed order, so `JSON.stringify(encodeWorld(world))` is
 * canonical and `hashWorld` folds it with FNV-1a. A step's presentation `events` are left out. `decodeWorld` checks every field's type and range against the map
 * and the rules, then the invariants that span records, and returns a whole new world or nothing: a bad checkpoint is
 * refused without touching anything.
 */
import { sectorAt, type GameMap } from "./map.js";
import { div } from "./math.js";
import { MINES_PER_HERO, MINE_FUSE, kitHas, longest } from "./spells.js";
import { ORDER_KINDS, type Order } from "./orders.js";
import { fnv1a } from "./rng.js";
import {
  MAX_SEATS,
  HERO_KINDS,
  TILE,
  CAMP_RESPAWN,
  UNIT_KINDS,
  teamOf,
} from "./tuning.js";
import {
  NEUTRAL,
  type Hero,
  type Mine,
  type Player,
  type Unit,
  type World,
  winnerOf,
} from "./world.js";
import { MAX_ID, isInt } from "./input-values.js";
import { tuple, list, ascending, positionInMap } from "./checkpoint-fields.js";
import { readHeroes } from "./checkpoint-heroes.js";
import { readBuildings, readUnits } from "./checkpoint-army.js";

export { MAX_ID, isInt } from "./input-values.js";
const UINT32 = 0xffff_ffff;
const COUNT = MAX_ID;
/** An order as `[kind, ...args]` (`ORDER_KINDS`): a move's or attack-move's `x, y`, an attack's `of, id`, a cast's
 * `slot, x, y, of, id`. */
const encodeOrder = (order: Order): number[] => {
  const kind = ORDER_KINDS.indexOf(order.type);
  return order.type === "attack"
    ? [kind, order.of, order.id]
    : order.type === "cast"
      ? [kind, order.slot, order.x, order.y, order.of, order.id]
      : [kind, order.x, order.y];
};

export function encodeWorld(world: World): unknown {
  return [
    world.step,
    world.rng,
    world.nextId,
    world.players.map((p) => [p.seat, p.team]),
    [...world.sectors],
    world.buildings.map((b) => [
      b.id,
      b.hp,
      b.order === null ? -1 : UNIT_KINDS.indexOf(b.order),
      b.progress,
      b.cooldown,
      b.aimOf,
      b.aim,
      b.ramp,
    ]),
    world.units.map((u) => [
      u.id,
      UNIT_KINDS.indexOf(u.kind),
      u.owner,
      u.x,
      u.y,
      u.hp,
      u.cooldown,
      u.goal,
      u.stun,
      u.rally,
      u.lane,
      u.wave,
    ]),
    world.heroes.map((h) => [
      h.seat,
      h.x,
      h.y,
      h.hp,
      h.energy,
      h.xp,
      h.cooldown,
      h.respawn,
      h.facing,
      h.goal,
      h.steerX,
      h.steerY,
      [...h.spells],
      h.quiet,
      HERO_KINDS.indexOf(h.kind),
      h.cloak,
      h.blitz,
      h.flare,
      h.flareLeft,
      h.focusOf,
      h.focus,
      h.lost,
      h.sweep,
      h.queue.map(encodeOrder),
      h.wait,
      h.gold,
      h.streak,
      [...h.hurt],
      [...h.items],
      [...h.itemCooldowns],
      h.shield,
    ]),
    world.winner,
    world.mines.map((m) => [m.owner, m.x, m.y, m.life, m.stuck]),
    [...world.fortified],
    [...world.overclock],
    [...world.camps],
  ];
}

/** FNV-1a over the canonical encoding, as 8 hex digits. */
export const hashWorld = (world: World): string =>
  fnv1a(JSON.stringify(encodeWorld(world)))
    .toString(16)
    .padStart(8, "0");

function player(raw: unknown): Player | undefined {
  const t = tuple(raw, 2);
  if (!t) return;
  const [seat, team] = t;
  if (!isInt(seat, 0, MAX_SEATS - 1) || team !== teamOf(seat)) return;
  return { seat, team };
}

/** A mine of one of `layers`' seats, on walkable ground, with life left: up to a fuse once stuck to a unit id. */
function mine(
  raw: unknown,
  map: GameMap,
  layers: ReadonlySet<number>,
  nextId: number,
): Mine | undefined {
  const t = tuple(raw, 5);
  if (!t) return;
  const [owner, rawX, rawY, life, stuck] = t;
  if (!isInt(owner, 0, MAX_SEATS - 1) || !layers.has(owner)) return;
  const position = positionInMap(map, rawX, rawY);
  if (!position) return;
  const { x, y } = position;
  if (sectorAt(map, div(x, TILE), div(y, TILE)) < 0) return;
  if (!isInt(stuck, -1, nextId - 1) || stuck === 0) return;
  if (!isInt(life, 1, stuck < 0 ? longest("stickyMine") : MINE_FUSE)) return;
  return { owner, x, y, life, stuck };
}

function participants(rawPlayers: unknown, rawSectors: unknown, map: GameMap) {
  const players = list(rawPlayers, MAX_SEATS, player);
  if (!players || players.length < 2 || !ascending(players, (p) => p.seat))
    return;
  const seats = new Set(players.map((p) => p.seat));
  // Every seat in play has a fort on this map, as `createWorld` requires.
  for (const seat of seats)
    if (!map.sites.some((site) => site.kind === "fort" && site.seat === seat))
      return;
  const sectors = list(rawSectors, map.flags.length, (each) =>
    each === NEUTRAL || (isInt(each, 0, MAX_SEATS - 1) && seats.has(each))
      ? (each as number)
      : undefined,
  );
  if (!sectors || sectors.length !== map.flags.length) return;
  return { players, sectors, seats };
}

function readMines(
  rawMines: unknown,
  heroes: Hero[],
  map: GameMap,
  nextId: number,
) {
  // Mines belong to a player whose kit lays them, a few each; FORTIFY and OVERCLOCK timers never outlast the spell.
  const layers = new Set(
    heroes.filter((h) => kitHas(h.kind, "stickyMine")).map((h) => h.seat),
  );
  const mines = list(rawMines, MAX_SEATS * MINES_PER_HERO, (each) =>
    mine(each, map, layers, nextId),
  );
  if (!mines) return;
  for (const seat of layers)
    if (mines.filter((m) => m.owner === seat).length > MINES_PER_HERO) return;
  return mines;
}

function readTimers(
  rawFortified: unknown,
  rawOverclock: unknown,
  rawCamps: unknown,
  map: GameMap,
  units: Unit[],
) {
  const timer = (most: number) => (each: unknown) =>
    isInt(each, 0, most) ? each : undefined;
  const fortified = list(
    rawFortified,
    map.flags.length,
    timer(longest("fortify")),
  );
  const overclock = list(rawOverclock, 2, timer(longest("overclock")));
  if (fortified?.length !== map.flags.length || overclock?.length !== 2) return;
  // A camp's timer runs 1 to `CAMP_RESPAWN` (`jungle.ts`).
  const camps = list(rawCamps, map.camps.length, (each) =>
    isInt(each, 1, CAMP_RESPAWN) ? each : undefined,
  );
  if (camps?.length !== map.camps.length) return;
  // A guarded camp's timer is held full.
  for (const [index, spot] of map.camps.entries()) {
    const tile = spot.y * map.width + spot.x;
    const guarded = units.some(
      (u) =>
        u.owner === NEUTRAL &&
        div(u.y, TILE) * map.width + div(u.x, TILE) === tile,
    );
    if (guarded && camps[index] !== CAMP_RESPAWN) return;
  }
  return { fortified, overclock, camps };
}

function readWorldHeader(step: unknown, rng: unknown, nextId: unknown) {
  if (
    !isInt(step, 0, COUNT) ||
    !isInt(rng, 0, UINT32) ||
    !isInt(nextId, 1, COUNT)
  )
    return;
  return { step, rng, nextId };
}

/** A world from a checkpoint for `map`, or undefined when anything in it is out of place. */
export function decodeWorld(raw: unknown, map: GameMap): World | undefined {
  const t = tuple(raw, 13);
  if (!t) return;
  const [
    rawStep,
    rawRng,
    rawNextId,
    rawPlayers,
    rawSectors,
    rawBuildings,
    rawUnits,
  ] = t;
  const [rawHeroes, winner, rawMines, rawFortified, rawOverclock, rawCamps] =
    t.slice(7);
  const header = readWorldHeader(rawStep, rawRng, rawNextId);
  if (!header) return;
  const { step, rng, nextId } = header;
  const participantsOnMap = participants(rawPlayers, rawSectors, map);
  if (!participantsOnMap) return;
  const { players, seats, sectors } = participantsOnMap;
  const army = { seats, nextId };
  const buildings = readBuildings(rawBuildings, map, army);
  if (!buildings) return;
  const units = readUnits(rawUnits, map, step, buildings, army);
  if (!units) return;
  const heroes = readHeroes(rawHeroes, map, players, seats, nextId);
  if (!heroes) return;
  // The recorded result is exactly the one the forts imply.
  const result = winnerOf(map, players, buildings);
  if (winner !== result) return;
  const mines = readMines(rawMines, heroes, map, nextId);
  if (!mines) return;
  const timers = readTimers(rawFortified, rawOverclock, rawCamps, map, units);
  if (!timers) return;
  const { fortified, overclock, camps } = timers;
  return {
    step,
    rng,
    nextId,
    players,
    sectors,
    buildings,
    units,
    heroes,
    mines,
    fortified,
    overclock,
    camps,
    winner: result,
    events: [],
  };
}
