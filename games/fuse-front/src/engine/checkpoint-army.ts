import { sectorAt, type GameMap } from "./map.js";
import { div } from "./math.js";
import { FLARE, FOLLOW_HERO, isGoalTile } from "./move.js";
import { DROP_HP, longest } from "./spells.js";
import { shielded } from "./towers.js";
import {
  FACTORY_KINDS,
  FORT_GUN,
  MAX_SEATS,
  TILE,
  CAMP_GUARDS,
  RAZE_WAVES,
  TOWER,
  TURRET,
  UNITS,
  UNIT_CAP,
  UNIT_KINDS,
  WAVE_CAP,
  teamOf,
} from "./tuning.js";
import {
  razedBy,
  WAVE_KINDS,
  laneCounts,
  lastWave,
  surgeAt,
  waveHp,
} from "./waves.js";
import { NEUTRAL, type Building, type Unit, siteHp } from "./world.js";
import { MAX_ID, isInt } from "./input-values.js";
import { tuple, list, ascending, positionInMap } from "./checkpoint-fields.js";

const COUNT = MAX_ID;

type ArmyBounds = { seats: ReadonlySet<number>; nextId: number };
type Site = GameMap["sites"][number];

function enemyHero(id: unknown, team: number, seats: ReadonlySet<number>) {
  return isInt(id, 0, MAX_SEATS - 1) && seats.has(id) && teamOf(id) !== team;
}

function towerAim(
  { seats, nextId }: ArmyBounds,
  { team }: Site,
  standing: boolean,
  { aimOf, aim, ramp }: { aimOf: unknown; aim: unknown; ramp: unknown },
) {
  // A standing lane tower's target (`towers.ts`): none, a unit id given out, or an enemy hero in play.
  if (!isInt(aimOf, -1, standing ? 1 : -1)) return;
  if (aimOf === -1 ? aim !== -1 || ramp !== 0 : !isInt(ramp, 0, TOWER.rampMax))
    return;
  if (aimOf === 0 && !isInt(aim, 1, nextId - 1)) return;
  if (aimOf === 1 && !enemyHero(aim, team, seats)) return;
  return { aimOf, aim: aim as number, ramp: ramp as number };
}

function production(kind: Site["kind"], order: unknown, progress: unknown) {
  const kinds = FACTORY_KINDS[kind];
  if (
    kinds.length === 0 ? order !== -1 : !isInt(order, 0, UNIT_KINDS.length - 1)
  )
    return;
  const made = order === -1 ? null : UNIT_KINDS[order as number]!;
  if (made !== null && !kinds.includes(made)) return;
  // A batch resets on completion, so stored work stays below a whole batch.
  const most = made === null ? 0 : UNITS[made].build * 100 - 1;
  if (!isInt(progress, 0, most)) return;
  return { order: made, progress };
}

function reloadLimit(site: Site, hp: number) {
  if (hp === 0) return 0;
  if (site.lane >= 0) return TOWER.cooldown;
  if (site.kind === "turret") return TURRET.cooldown;
  if (site.kind === "fort") return FORT_GUN.cooldown;
  return 0;
}

function buildingHealth(site: Site, hp: unknown): hp is number {
  const { kind } = site;
  // Only turrets and forts are shot at, so only they can stand at 0 hit points (a ruin).
  const lowest = kind === "turret" || kind === "fort" ? 0 : 1;
  return isInt(hp, lowest, siteHp(site));
}

/** A building of `map`, given the seats in play and the next unit id (a lane tower's target names one of them). */
function building(
  raw: unknown,
  map: GameMap,
  army: ArmyBounds,
): Building | undefined {
  const t = tuple(raw, 8);
  if (!t) return;
  const [id, hp, order, progress, cooldown, aimOf, aim, ramp] = t;
  if (!isInt(id, 0, map.sites.length - 1)) return;
  const site = map.sites[id]!;
  const kind = site.kind;
  if (!buildingHealth(site, hp)) return;
  // Standing turrets and forts reload their guns; nothing else has one.
  if (!isInt(cooldown, 0, reloadLimit(site, hp))) return;
  const target = towerAim(army, site, site.lane >= 0 && hp > 0, {
    aimOf,
    aim,
    ramp,
  });
  if (!target) return;
  const batch = production(kind, order, progress);
  if (!batch) return;
  return { id, hp, ...batch, cooldown, ...target };
}

export function readBuildings(
  rawBuildings: unknown,
  map: GameMap,
  army: ArmyBounds,
) {
  const { seats } = army;
  const buildings = list(rawBuildings, map.sites.length, (each) =>
    building(each, map, army),
  );
  if (!buildings || !ascending(buildings, (b) => b.id)) return;
  // Exactly the map's buildings and the forts of the seats in play.
  const expected = map.sites.filter(
    (site) => site.kind !== "fort" || seats.has(site.seat),
  );
  if (
    buildings.length !== expected.length ||
    buildings.some((b, index) => b.id !== expected[index]!.id)
  )
    return;
  // A protected structure (`towers.ts`) has never been hit: protection only ever lifts.
  const world = { buildings };
  for (const b of buildings)
    if (b.hp < siteHp(map.sites[b.id]!) && shielded(map, world, b)) return;
  return buildings;
}

function readWave(
  map: GameMap,
  step: number,
  razed: readonly number[],
  { kind, owner, lane, wave }: RawAssignment,
) {
  // A wave unit (`waves.ts`): a lane of this map and a wave already sent; exactly the units with a lane have a wave.
  if (!isInt(lane, -1, map.lanes.length - 1)) return;
  // Razing only adds up (a lane structure never stands again) and the surge only grows, so no grade outruns the
  // count now.
  const graded =
    lane < 0
      ? 0
      : lastWave(step) + surgeAt(step) + RAZE_WAVES * razed[teamOf(owner)]!;
  if (!isInt(wave, lane < 0 ? 0 : 1, lane < 0 ? 0 : graded)) return;
  if (lane >= 0 && !WAVE_KINDS.includes(UNIT_KINDS[kind]!)) return;
  return { lane, wave };
}

function validGoal(map: GameMap, lane: number, goal: unknown, robot: boolean) {
  // A goal is a flag or fort tile (a lane unit's a waypoint, turret or fort), or -1 for none yet: a few dozen tiles,
  // so their flow fields stay cached. Only a unit outside the waves follows its hero or a flare.
  const special =
    lane < 0 && (goal === FOLLOW_HERO || (goal === FLARE && robot));
  if (
    goal !== -1 &&
    !special &&
    !(isInt(goal, 0, COUNT) && isGoalTile(map, goal, lane >= 0))
  )
    return false;
  return true;
}

function hpLimit(kind: number, { lane, wave }: Pick<Unit, "lane" | "wave">) {
  const stats = UNITS[UNIT_KINDS[kind]!];
  // An Orbital Drop tank lands tougher than a factory's, and a wave's units grow with their wave.
  return lane >= 0
    ? waveHp(UNIT_KINDS[kind]!, wave)
    : UNIT_KINDS[kind] === "lightTank"
      ? DROP_HP
      : stats.hp;
}

interface RawAssignment {
  kind: number;
  owner: number;
  lane: unknown;
  wave: unknown;
}

function campGuard(
  map: GameMap,
  { kind, lane, wave }: RawAssignment,
  { x, y }: Pick<Unit, "x" | "y">,
  goal: unknown,
) {
  // A neutral sentry stands still on a camp's tile, outside the waves.
  const tile = div(y, TILE) * map.width + div(x, TILE);
  return (
    UNIT_KINDS[kind] === "sentry" &&
    lane === -1 &&
    wave === 0 &&
    goal === -1 &&
    map.camps.some((c) => c.y * map.width + c.x === tile)
  );
}

function statuses(robot: boolean, stun: unknown, rally: unknown) {
  // Only robots take statuses, and none outlasts its spell at the top level.
  if (!isInt(stun, 0, robot ? longest("shockwave") : 0)) return;
  if (!isInt(rally, 0, robot ? longest("rally") : 0)) return;
  return { stun, rally };
}

/** A unit of `map` at `step`, given the enemy structures each team has razed (a wave's grade counts them). */
function unit(
  raw: unknown,
  map: GameMap,
  step: number,
  razed: readonly number[],
): Unit | undefined {
  const t = tuple(raw, 12);
  if (!t) return;
  const [
    id,
    kind,
    owner,
    rawX,
    rawY,
    hp,
    cooldown,
    goal,
    stun,
    rally,
    rawLane,
    rawWave,
  ] = t;
  if (!isInt(id, 1, COUNT) || !isInt(kind, 0, UNIT_KINDS.length - 1)) return;
  const stats = UNITS[UNIT_KINDS[kind]!];
  if (!isInt(owner, NEUTRAL, MAX_SEATS - 1)) return;
  const position = positionInMap(map, rawX, rawY);
  if (!position) return;
  const { x, y } = position;
  const assignment = { kind, owner, lane: rawLane, wave: rawWave };
  if (owner === NEUTRAL && !campGuard(map, assignment, position, goal)) return;
  const grade = readWave(map, step, razed, assignment);

  if (!grade) return;
  const { lane, wave } = grade;
  const most = hpLimit(kind, grade);
  if (!isInt(hp, 1, most) || !isInt(cooldown, 0, stats.cooldown)) return;
  // Units stand on ground something walks on, never in rock or water.
  if (sectorAt(map, div(x, TILE), div(y, TILE)) < 0) return;
  if (!validGoal(map, lane, goal, stats.robot)) return;
  const effects = statuses(stats.robot, stun, rally);
  if (!effects) return;
  const unitKind = UNIT_KINDS[kind]!;
  // prettier-ignore
  return { id, kind: unitKind, owner, x, y, hp, cooldown, goal: goal as number, ...effects, lane, wave };
}

function withinCaps(
  map: GameMap,
  units: Unit[],
  { seats, nextId }: ArmyBounds,
) {
  // Each seat's own units under its cap, each team's lane waves under theirs, and each camp's guards (by tile).
  const owned = new Map<number, number>();
  for (const u of units) {
    if (u.id >= nextId || (u.owner !== NEUTRAL && !seats.has(u.owner)))
      return false;
    const key =
      u.owner === NEUTRAL
        ? -1 - div(u.y, TILE) * map.width - div(u.x, TILE)
        : u.owner;
    if (u.lane < 0) owned.set(key, (owned.get(key) ?? 0) + 1);
  }
  for (const [key, count] of owned)
    if (count > (key < 0 ? CAMP_GUARDS : UNIT_CAP)) return false;
  return true;
}

export function readUnits(
  rawUnits: unknown,
  map: GameMap,
  step: number,
  buildings: Building[],
  army: ArmyBounds,
) {
  const razed = razedBy(map, buildings);
  const most =
    MAX_SEATS * UNIT_CAP + 2 * WAVE_CAP + CAMP_GUARDS * map.camps.length;
  const units = list(rawUnits, most, (each) => unit(each, map, step, razed));
  if (!units || !ascending(units, (u) => u.id)) return;
  if (!withinCaps(map, units, army)) return;
  if (laneCounts(units).some((count) => count > WAVE_CAP)) return;
  return units;
}
