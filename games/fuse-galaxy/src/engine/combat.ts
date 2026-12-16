/**
 * Battles. A battle is fought at a planet between every fleet attacking it and its home fleet with the fleets
 * defending it, one round a tick, until one side is gone or the rules' number of rounds has been fought. Whoever
 * still has capture pods at the end takes asteroids, and the planet's owner salvages the wreckage.
 *
 * The engine never follows a single ship. A fleet is a squadron per class: a count and its pooled hit points, so a
 * round costs the same for ten ships as for ten thousand.
 *
 * A round, in full:
 *
 * - Where a squadron stands decides what it can reach (`formation.ts`), fixed as the lines stood when the round began.
 * - The classes fire in the order of their initiative, the lowest first; classes with the same initiative fire
 *   together, so what one of them destroys still fires back.
 * - A squadron fires `shots` for each ship that is not frozen, at the classes on its target list in that order, at
 *   whatever of each it can reach. A shot does `attack` damage and destroys at most one ship, so a heavy gun wastes
 *   what it does past a small ship's armour.
 * - A freezing shot destroys nothing: for every armour's worth of it, one ship of the target does not fire this round,
 *   unless its turn to fire has come already (then it counts for nothing).
 */
import { shipTotal, totalOf } from "./economy.js";
import { PERCENT, ceilDiv, clamp, div, max, min, percentOf } from "./math.js";
import type { Rules } from "./rules.js";
import { shipsValue } from "./score.js";
import {
  NONE,
  RESOURCE_IDS,
  SHIP_CLASSES,
  noResources,
  noShips,
  type Battle,
  type Fleet,
  type Planet,
  type ResourceId,
  type Resources,
  type ShipCounts,
  type WorldDraft,
} from "./world.js";
import { fightRound, fights, hasCombatants, type Force } from "./round.js";
export {
  fightRound,
  hasCombatants,
  type Force,
  type RoundOutcome,
} from "./round.js";

/** What a set of ships cost to build. */
function costOf(ships: Readonly<ShipCounts>, rules: Rules): Resources {
  const cost = noResources();
  for (const shipClass of SHIP_CLASSES)
    for (const resource of RESOURCE_IDS)
      cost[resource] +=
        ships[shipClass] * rules.ships[shipClass].cost[resource];
  return cost;
}

function addTo(stock: Resources, more: Readonly<Resources>): void {
  for (const resource of RESOURCE_IDS) stock[resource] += more[resource];
}

/** The battle at a planet, or undefined. */
export const battleAt = (
  world: WorldDraft,
  planet: number,
): Battle | undefined =>
  world.battles.find((battle) => battle.planet === planet);

/**
 * What it costs ships to leave a battle: a share of every class that fights is left behind as wreckage, at least one
 * of each.
 */
export function leaveBehind(
  battle: Battle,
  ships: ShipCounts,
  rules: Rules,
): void {
  const left = noShips();
  for (const shipClass of SHIP_CLASSES) {
    if (!fights(rules.ships[shipClass])) continue;
    left[shipClass] = ceilDiv(
      ships[shipClass] * rules.combat.retreatLossPercent,
      PERCENT,
    );
    ships[shipClass] -= left[shipClass];
  }
  addTo(battle.wreck, costOf(left, rules));
}

/**
 * A whole fleet, or the home fleet (`NONE`), leaving a battle: it leaves its share behind, and the damage its
 * squadrons carried (always less than one ship of each class, so less than what is left behind) goes with them.
 */
export function abandon(
  battle: Battle,
  fleet: number,
  ships: ShipCounts,
  rules: Rules,
): void {
  leaveBehind(battle, ships, rules);
  battle.wounds = battle.wounds.filter((wounds) => wounds.fleet !== fleet);
}

/** How many asteroids the ships of a fleet can carry off. */
const podsOf = (ships: Readonly<ShipCounts>, rules: Rules): number =>
  SHIP_CLASSES.reduce(
    (sum, shipClass) =>
      sum + ships[shipClass] * rules.ships[shipClass].captures,
    0,
  );

/**
 * How many asteroids a battle's winners may take from a planet at most: a share of what it has, in full when the
 * planet is nearly as large as the largest attacker and in proportion below that.
 */
export function captureCap(
  asteroids: number,
  targetScore: number,
  attackerScore: number,
  rules: Rules,
): number {
  const full = percentOf(asteroids, rules.capture.maxPercent);
  const ratio = div(targetScore * PERCENT, max(1, attackerScore));
  const scaled =
    ratio >= rules.capture.fullRatioPercent
      ? full
      : div(full * ratio, max(1, rules.capture.fullRatioPercent));
  return min(asteroids, max(scaled, rules.capture.minimum));
}

function captureShares(
  carriers: readonly Fleet[],
  pods: readonly number[],
  values: readonly number[],
  total: number,
) {
  // Each fleet's share is by its value, as far as its pods carry.
  const allValue = max(
    1,
    values.reduce((sum, value) => sum + value, 0),
  );
  const shares = carriers.map((_, index) =>
    min(pods[index]!, div(total * values[index]!, allValue)),
  );
  // What rounding and short-handed fleets leave over goes one at a time to the most valuable fleet with a pod free.
  const order = carriers
    .map((_, index) => index)
    .sort(
      (a, b) => values[b]! - values[a]! || carriers[a]!.id - carriers[b]!.id,
    );
  let spare = total - shares.reduce((sum, share) => sum + share, 0);
  while (spare > 0)
    for (const index of order) {
      if (spare <= 0) break;
      if (shares[index]! >= pods[index]!) continue;
      shares[index]! += 1;
      spare -= 1;
    }
  return shares;
}
function removeAsteroids(planet: Planet, share: number) {
  const taken = noResources();
  for (let count = 0; count < share; count++) {
    // The planet gives up whichever kind it has most of.
    let richest: ResourceId = RESOURCE_IDS[0];
    for (const resource of RESOURCE_IDS)
      if (planet.asteroids[resource] > planet.asteroids[richest])
        richest = resource;
    planet.asteroids[richest] -= 1;
    taken[richest] += 1;
  }
  return taken;
}
function spendPods(fleet: Fleet, share: number, rules: Rules) {
  // A pod is spent on what it captures.
  let carried = share;
  for (const shipClass of SHIP_CLASSES) {
    const each = rules.ships[shipClass].captures;
    if (each <= 0 || carried <= 0) continue;
    const spent = min(fleet.ships[shipClass], ceilDiv(carried, each));
    fleet.ships[shipClass] -= spent;
    carried -= spent * each;
  }
}

/** Takes asteroids from a planet for the attacking fleets that still have pods. Returns how many were taken. */
function capture(
  world: WorldDraft,
  planet: Planet,
  fleets: readonly Fleet[],
  rules: Rules,
): number {
  const carriers = fleets.filter((fleet) => podsOf(fleet.ships, rules) > 0);
  const asteroids = totalOf(planet.asteroids);
  if (carriers.length === 0 || asteroids === 0) return 0;
  const largest = fleets.reduce(
    (score, fleet) => max(score, world.planets[fleet.owner]!.score),
    0,
  );
  const pods = carriers.map((fleet) => podsOf(fleet.ships, rules));
  const values = carriers.map((fleet) => shipsValue(fleet.ships, rules));
  const total = min(
    captureCap(asteroids, planet.score, largest, rules),
    pods.reduce((sum, count) => sum + count, 0),
  );
  const shares = captureShares(carriers, pods, values, total);

  for (const [index, fleet] of carriers.entries()) {
    const share = shares[index]!;
    if (share === 0) continue;
    const owner = world.planets[fleet.owner]!;
    const taken = removeAsteroids(planet, share);
    for (const resource of RESOURCE_IDS)
      owner.asteroids[resource] = min(
        rules.asteroid.maxPerResource,
        owner.asteroids[resource] + taken[resource],
      );
    spendPods(fleet, share, rules);
    owner.xp += share * rules.xp.perAsteroid;
    world.events.push({
      type: "asteroidsCaptured",
      player: fleet.owner,
      fleet: fleet.id,
      from: planet.id,
      asteroids: taken,
    });
  }
  return total;
}

/** The fleets attacking a planet now, and the fleets defending it. */
export const attackersAt = <T extends Pick<Fleet, "target" | "phase">>(
  fleets: readonly T[],
  planet: number,
): T[] =>
  fleets.filter(
    (fleet) => fleet.target === planet && fleet.phase === "fighting",
  );

export const defendersAt = <
  T extends Pick<Fleet, "target" | "phase" | "mission">,
>(
  fleets: readonly T[],
  planet: number,
): T[] =>
  fleets.filter(
    (fleet) =>
      fleet.target === planet &&
      fleet.phase === "stationed" &&
      fleet.mission === "defend",
  );

/** Fights one tick of a battle. Returns whether the battle is over. */
function fightAt(world: WorldDraft, battle: Battle, rules: Rules): boolean {
  const planet = world.planets[battle.planet]!;
  const attacking = attackersAt(world.fleets, planet.id);
  const defending = defendersAt(world.fleets, planet.id);
  const damageOf = (fleet: number): ShipCounts =>
    battle.wounds.find((wounds) => wounds.fleet === fleet)?.damage ?? noShips();
  const attackers: Force[] = attacking.map((fleet) => ({
    owner: fleet.owner,
    fleet: fleet.id,
    formation: fleet.formation,
    ships: fleet.ships,
    damage: damageOf(fleet.id),
  }));
  const defenders: Force[] = defending.map((fleet) => ({
    owner: fleet.owner,
    fleet: fleet.id,
    formation: fleet.formation,
    ships: fleet.ships,
    damage: damageOf(fleet.id),
  }));
  if (!planet.sheltered && hasCombatants(planet.ships, rules))
    defenders.unshift({
      owner: planet.id,
      fleet: NONE,
      formation: planet.formation,
      ships: planet.ships,
      damage: damageOf(NONE),
    });
  const parties = [
    ...new Set([
      planet.id,
      ...[...attackers, ...defenders].map((f) => f.owner),
    ]),
  ].sort((a, b) => a - b);
  const standing = (forces: readonly Force[]): boolean =>
    forces.some((force) => hasCombatants(force.ships, rules));

  if (
    standing(attackers) &&
    standing(defenders) &&
    battle.round < rules.combat.rounds
  ) {
    const outcome = fightRound(attackers, defenders, rules);
    battle.round += 1;
    battle.wounds = [...attackers, ...defenders]
      .filter((force) => shipTotal(force.damage) > 0)
      .map((force) => ({ fleet: force.fleet, damage: force.damage }));
    for (const lost of outcome.lost) addTo(battle.wreck, costOf(lost, rules));
    // Fighting earns its own score: more for hitting a planet larger than yourself, and for defending.
    for (const [index, force] of attackers.entries()) {
      const owner = world.planets[force.owner]!;
      owner.xp += percentOf(
        percentOf(outcome.destroyed[0][index]!, rules.xp.attackPercent),
        clamp(
          div(planet.score * PERCENT, max(1, owner.score)),
          rules.xp.minRatioPercent,
          rules.xp.maxRatioPercent,
        ),
      );
    }
    for (const [index, force] of defenders.entries())
      world.planets[force.owner]!.xp += percentOf(
        outcome.destroyed[1][index]!,
        rules.xp.defendPercent,
      );
    world.events.push({
      type: "battleRound",
      planet: planet.id,
      round: battle.round,
      parties,
      attackersLost: outcome.lost[0],
      defendersLost: outcome.lost[1],
      attackersFrozen: outcome.frozen[0],
      defendersFrozen: outcome.frozen[1],
    });
  }

  const attackersLeft = standing(attackers);
  if (
    attackersLeft &&
    standing(defenders) &&
    battle.round < rules.combat.rounds
  )
    return false;

  const captured = attackersLeft
    ? capture(
        world,
        planet,
        attacking.filter((fleet) => shipTotal(fleet.ships) > 0),
        rules,
      )
    : 0;
  const salvage = noResources();
  for (const resource of RESOURCE_IDS) {
    salvage[resource] = percentOf(
      battle.wreck[resource],
      rules.combat.salvagePercent,
    );
    planet.resources[resource] = min(
      rules.limits.resourceCap,
      planet.resources[resource] + salvage[resource],
    );
  }
  for (const fleet of attacking) {
    fleet.phase = "returning";
    fleet.eta = fleet.travelTicks;
  }
  world.events.push({
    type: "battleEnded",
    planet: planet.id,
    rounds: battle.round,
    parties,
    captured,
    salvage,
  });
  return true;
}

/** One round of every battle in progress; ends those that are over and removes the fleets that were destroyed. */
export function fightBattles(world: WorldDraft, rules: Rules): void {
  if (world.battles.length === 0) return;
  world.battles = world.battles.filter(
    (battle) => !fightAt(world, battle, rules),
  );
  world.fleets = world.fleets.filter((fleet) => {
    if (shipTotal(fleet.ships) > 0) return true;
    world.events.push({
      type: "fleetLost",
      player: fleet.owner,
      fleet: fleet.id,
    });
    return false;
  });
}
