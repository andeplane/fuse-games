/** What the Fuse Galaxy tests share: building a world in a chosen state, sending commands, reading what happened. */
import {
  DEFAULT_RULES,
  SETUP_2V2,
  createWorld,
  noShips,
  viewFor as engineViewFor,
  type DeepReadonly,
  type Fleet,
  type Formation,
  type MatchSetup,
  type Planet,
  type PlayerView,
  type Resources,
  type Rules,
  type ScoutReport,
  type ShipCounts,
  type Team,
  type World,
} from "../src/engine/index.js";

export {
  from,
  tick,
  idle,
  rejections,
  reasons,
  refusal,
  eventsOf,
} from "./tick-assertions.js";
export const RULES = DEFAULT_RULES;

/** The formation every planet starts in. */
export const LINE: Readonly<Formation> = RULES.combat.formations.line!;

/** Ship counts with these classes and none of the others. */
export const ships = (counts: Partial<ShipCounts>): ShipCounts => ({
  ...noShips(),
  ...counts,
});

/** A player's view, under the default rules unless told otherwise. */
export const viewFor = (
  world: World,
  player: number,
  rules: Rules = RULES,
): PlayerView => engineViewFor(world, player, rules);

/** A fleet written by hand: one probe on its way to observe, unless the patch says otherwise. */
export const fleetOf = (
  id: number,
  owner: number,
  target: number,
  patch: Partial<Fleet> = {},
): Fleet => ({
  id,
  owner,
  mission: "observe",
  target,
  ships: ships({ probe: 1 }),
  formation: LINE,
  phase: "outbound",
  eta: 9,
  travelTicks: 20,
  ...patch,
});

/** A scout report written by hand: the least detail, unless the patch says otherwise. */
export const reportOf = (
  target: number,
  at: number,
  by: number,
  patch: Partial<ScoutReport> = {},
): ScoutReport => ({
  target,
  tick: at,
  by,
  detail: 1,
  asteroids: { metal: 1, crystal: 1, eonium: 1 },
  structures: null,
  research: null,
  ships: null,
  resources: null,
  formation: null,
  sheltered: null,
  ...patch,
});

/** The world with these reports as what each planet named knows. */
export const knowing = (
  world: World,
  reports: Readonly<Record<number, readonly ScoutReport[]>>,
): World => ({
  ...world,
  knowledge: world.knowledge.map((known, id) => ({
    reports: reports[id] ?? known.reports,
  })),
});

/** More of everything than any test spends. */
export const RICH: Resources = {
  metal: 1_000_000,
  crystal: 1_000_000,
  eonium: 1_000_000,
};

/**
 * A 2v2 world with six neutral planets unless told otherwise. Seats 0 and 2 are team 0, seats 1 and 3 team 1, and
 * planets 4 to 9 are neutral.
 */
export const start = (
  seed = 1,
  setup: MatchSetup = SETUP_2V2,
  rules: Rules = RULES,
): World => createWorld(seed, setup, rules);

/** The world with one planet changed: a state to test from, built without playing up to it. */
export const withPlanet = (
  world: World,
  id: number,
  patch: Partial<DeepReadonly<Planet>>,
): World => ({
  ...world,
  planets: world.planets.map((planet) =>
    planet.id === id ? { ...planet, ...patch } : planet,
  ),
});

export const withTeam = (
  world: World,
  id: number,
  patch: Partial<DeepReadonly<Team>>,
): World => ({
  ...world,
  teams: world.teams.map((team) =>
    team.id === id ? { ...team, ...patch } : team,
  ),
});

/** Every seat and neutral planet as rich as `RICH`. */
export const rich = (world: World): World => ({
  ...world,
  planets: world.planets.map((planet) => ({ ...planet, resources: RICH })),
});

/** Whether a value is frozen all the way down, so that nothing given it can change it. */
export const frozen = (value: unknown): boolean =>
  typeof value !== "object" ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(frozen));

/** An attack fleet one tick from landing. */
export const raid = (
  id: number,
  owner: number,
  target: number,
  counts: Partial<ShipCounts>,
  patch: Partial<Fleet> = {},
): Fleet =>
  fleetOf(id, owner, target, {
    mission: "attack",
    ships: ships(counts),
    eta: 1,
    ...patch,
  });

/** The world with these fleets added, and the fleet counter past them. */
export const withFleets = (world: World, ...fleets: Fleet[]): World => ({
  ...world,
  fleets: [...world.fleets, ...fleets],
  nextFleetId: Math.max(world.nextFleetId, ...fleets.map((one) => one.id + 1)),
});

/** The world with this home fleet on a planet, in the line formation unless told otherwise. */
export const homeFleet = (
  world: World,
  id: number,
  counts: Partial<ShipCounts>,
  formation: Readonly<Formation> = LINE,
): World => withPlanet(world, id, { ships: ships(counts), formation });
