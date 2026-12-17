/** A building's id is the order in which it is placed. Forts follow buildings, then lane towers. */
import { BUILDING_KINDS, MAX_SEATS, type BuildingKind } from "./tuning.js";
import { MAX_SITES, walkable, type GameMap, type Site } from "./map-schema.js";
import { fail, isInt, isRecord, type Claims } from "./map-input.js";
import type { Ground } from "./map-ground.js";

function sitePlacer(
  ground: Ground,
  claims: Claims,
  sectorOf: readonly number[],
) {
  const { width, height, at } = ground;
  const { tile, claim } = claims;
  const sites: Site[] = [];
  const place = (
    value: unknown,
    kind: BuildingKind,
    seat: number,
    label: string,
  ): void => {
    const spot = tile(value, label);
    if (at(spot) !== "open")
      fail(`${label}: (${spot.x}, ${spot.y}) is not open ground`);
    claim(spot, label);
    const door = { x: spot.x, y: spot.y + 1 };
    if (isFactory(kind)) {
      if (door.y >= height || !walkable(at(door)))
        fail(`${label}: its door (${door.x}, ${door.y}) is not walkable`);
    }
    sites.push({
      id: sites.length,
      kind,
      x: spot.x,
      y: spot.y,
      sector: sectorOf[spot.y * width + spot.x]!,
      seat,
      door,
      lane: -1,
      tier: -1,
      team: -1,
    });
  };
  return { sites, place };
}

function fortSortKey(value: unknown) {
  return isRecord(value) && isInt(value.seat, 0, MAX_SEATS)
    ? value.seat
    : MAX_SEATS;
}

function readFortSeat(value: unknown) {
  const seat = isRecord(value) ? value.seat : undefined;
  if (!isInt(seat, 0, MAX_SEATS - 1))
    return fail(`fort: seat ${String(seat)} is not 0 to ${MAX_SEATS - 1}`);
  return seat;
}

function placeForts(forts: unknown[], builder: ReturnType<typeof sitePlacer>) {
  const { sites, place } = builder;
  const seats = new Set<number>();
  const homes = new Map<number, number>();
  const ordered = [...forts].sort((a, b) => fortSortKey(a) - fortSortKey(b));
  for (const value of ordered) {
    const seat = readFortSeat(value);
    if (seats.has(seat)) fail(`fort: seat ${seat} has two forts`);
    seats.add(seat);
    place(value, "fort", seat, `fort ${seat}`);
    const home = sites[sites.length - 1]!.sector;
    const other = homes.get(home);
    if (other !== undefined)
      fail(`fort ${seat}: shares home sector ${home} with fort ${other}`);
    homes.set(home, seat);
  }
  if (!seats.has(0) || !seats.has(1))
    fail("forts: seats 0 and 1 need one each, so a duel can be played");
  return homes;
}

function placeBuildings(
  buildings: unknown[],
  { place }: ReturnType<typeof sitePlacer>,
) {
  for (const [index, value] of buildings.entries()) {
    const kind = isRecord(value) ? value.kind : undefined;
    if (
      typeof kind !== "string" ||
      kind === "fort" ||
      !(BUILDING_KINDS as readonly string[]).includes(kind)
    )
      fail(`building ${index}: unknown kind ${String(kind)}`);
    place(value, kind as BuildingKind, -1, `building ${index}`);
  }
}

export function isFactory(kind: BuildingKind) {
  return kind === "robotFactory" || kind === "vehicleFactory";
}

function checkDoors(sites: Site[], width: number, taken: Claims["taken"]) {
  // Doors last, once every site is placed: no door may open into another building.
  for (const site of sites)
    if (isFactory(site.kind)) {
      const other = taken.get(site.door.y * width + site.door.x);
      if (other !== undefined && !other.startsWith("flag"))
        fail(`${site.kind} at (${site.x}, ${site.y}): its door is ${other}`);
    }
}

export function readSites(
  raw: Record<string, unknown>,
  ground: Ground,
  claims: Claims,
  sectorOf: readonly number[],
) {
  const { buildings, forts } = raw;
  const { width } = ground,
    { taken } = claims;
  if (!Array.isArray(buildings) || !Array.isArray(forts))
    return fail("buildings and forts: arrays");
  if (buildings.length + forts.length > MAX_SITES)
    fail(`buildings and forts: at most ${MAX_SITES}`);
  const builder = sitePlacer(ground, claims, sectorOf);
  const { sites } = builder;
  placeBuildings(buildings, builder);
  const homes = placeForts(forts, builder);
  checkDoors(sites, width, taken);
  return { sites, homes };
}

export function addTowers(map: GameMap, sites: Site[]) {
  const { width, sectorOf } = map;
  // The lanes' structures, lane by lane and team by team, front line first: turrets of their team (`world.ts`).
  for (const [lane, each] of map.lanes.entries())
    for (const [team, side] of each.sides.entries())
      for (const [tier, spot] of [...side.towers, side.gate].entries())
        sites.push({
          id: sites.length,
          kind: "turret",
          x: spot.x,
          y: spot.y,
          sector: sectorOf[spot.y * width + spot.x]!,
          seat: -1,
          door: { x: spot.x, y: spot.y + 1 },
          lane,
          tier,
          team,
        });
}
