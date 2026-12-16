/** One initiative-ordered round of the pooled squadron simulation. */
import { CELLS, COLUMNS, columnOf } from "./formation.js";
import { ceilDiv, div, min } from "./math.js";
import type { Rules, ShipRule } from "./rules.js";
import {
  SHIP_CLASSES,
  noShips,
  type Formation,
  type ShipClass,
  type ShipCounts,
} from "./world.js";

/** One fleet in a battle: a planet's home fleet or a fleet that flew there. A round changes its ships and damage. */
export interface Force {
  readonly owner: number;
  /** The fleet's id, or `NONE` for a home fleet. */
  readonly fleet: number;
  readonly formation: Readonly<Formation>;
  /** How many of each class are left. */
  readonly ships: ShipCounts;
  /** The damage each class's squadron carries: less than one ship's armour. */
  readonly damage: ShipCounts;
}

/** What one round did. The pairs are the attackers' side, then the defenders'. */
export interface RoundOutcome {
  readonly lost: readonly [ShipCounts, ShipCounts];
  /** Ships that did not fire because they were frozen. */
  readonly frozen: readonly [number, number];
  /** The value of what each force destroyed, in the order the forces were given. */
  readonly destroyed: readonly [readonly number[], readonly number[]];
}

interface Squadron {
  readonly side: number;
  /** The force's place in its side's list. */
  readonly force: number;
  readonly shipClass: ShipClass;
  readonly rule: ShipRule;
  readonly cell: number;
  count: number;
  /** Pooled hit points: one armour for each ship, less the damage the squadron carries. */
  hp: number;
  /** Freezing damage taken this round. */
  stun: number;
  /** How many occupied cells of its own side stand in front of it. */
  depth: number;
  /** Whether no enemy stands anywhere in its column. */
  flanking: boolean;
  /** How many of its ships fire in the step being resolved. */
  firing: number;
  /** How many of its ships did not fire this round because they were frozen when their turn came. */
  held: number;
}

/** Whether a class takes part in a battle at all. */
export const fights = (rule: ShipRule): boolean => !rule.probe;

/** Whether a set of ships holds anything a battle can be fought with or against. */
export const hasCombatants = (
  ships: Readonly<ShipCounts>,
  rules: Rules,
): boolean =>
  SHIP_CLASSES.some(
    (shipClass) => ships[shipClass] > 0 && fights(rules.ships[shipClass]),
  );

function squadronsOf(
  forces: readonly Force[],
  side: number,
  rules: Rules,
): Squadron[] {
  const squadrons: Squadron[] = [];
  for (const [index, force] of forces.entries())
    for (const shipClass of SHIP_CLASSES) {
      const rule = rules.ships[shipClass];
      const count = force.ships[shipClass];
      if (count <= 0 || !fights(rule)) continue;
      squadrons.push({
        side,
        force: index,
        shipClass,
        rule,
        cell: force.formation[shipClass],
        count,
        hp: count * rule.armour - force.damage[shipClass],
        stun: 0,
        depth: 0,
        flanking: false,
        firing: 0,
        held: 0,
      });
    }
  return squadrons;
}

/** Sets every squadron's depth and whether it has turned a flank, from the cells each side occupies. */
function drawUp(squadrons: readonly Squadron[]): void {
  const occupied = [
    Array.from({ length: CELLS }, () => false),
    Array.from({ length: CELLS }, () => false),
  ];
  for (const squadron of squadrons)
    occupied[squadron.side]![squadron.cell] = true;
  for (const squadron of squadrons) {
    const column = columnOf(squadron.cell);
    let depth = 0;
    for (let cell = column; cell < squadron.cell; cell += COLUMNS)
      if (occupied[squadron.side]![cell]) depth += 1;
    let opposed = false;
    for (let cell = column; cell < CELLS; cell += COLUMNS)
      if (occupied[1 - squadron.side]![cell]) opposed = true;
    squadron.depth = depth;
    squadron.flanking = !opposed;
  }
}

/** The formation rule: reach is the shooter's depth plus the target's, and a flanker ignores the target's. */
const reaches = (shooter: Squadron, target: Squadron): boolean =>
  shooter.depth + (shooter.flanking ? 0 : target.depth) < shooter.rule.range;

/** The initiatives of the classes that fire, the first to fire first. */
function initiatives(rules: Rules): number[] {
  const steps: number[] = [];
  for (const shipClass of SHIP_CLASSES) {
    const rule = rules.ships[shipClass];
    if (rule.shots > 0 && rule.attack > 0 && !steps.includes(rule.initiative))
      steps.push(rule.initiative);
  }
  return steps.sort((a, b) => a - b);
}

interface Tally {
  lost: [ShipCounts, ShipCounts];
  destroyed: [number[], number[]];
}

function resolveHits(
  shooter: Squadron,
  target: Squadron,
  shots: number,
  { lost, destroyed }: Tally,
) {
  const perShot = min(shooter.rule.attack, target.rule.armour);
  if (shooter.rule.effect === "freeze") {
    const unfrozen = target.count * target.rule.armour - target.stun;
    if (unfrozen <= 0) return shots;
    const used = min(shots, ceilDiv(unfrozen, perShot));
    target.stun += used * perShot;
    return shots - used;
  }
  const used = min(shots, ceilDiv(target.hp, perShot));
  const damage = min(target.hp, used * perShot);
  shots -= used;
  target.hp -= damage;
  const left = ceilDiv(target.hp, target.rule.armour);
  lost[target.side]![target.shipClass] += target.count - left;
  target.count = left;
  destroyed[shooter.side]![shooter.force]! += div(
    damage * target.rule.value,
    target.rule.armour,
  );
  return shots;
}
function fire(shooter: Squadron, squadrons: readonly Squadron[], tally: Tally) {
  let shots = shooter.firing * shooter.rule.shots;
  for (const targetClass of shooter.rule.targets) {
    if (shots <= 0) break;
    for (const target of squadrons) {
      if (shots <= 0) break;
      if (
        target.side === shooter.side ||
        target.shipClass !== targetClass ||
        target.count <= 0 ||
        !reaches(shooter, target)
      )
        continue;
      shots = resolveHits(shooter, target, shots, tally);
    }
  }
}
function fireTogether(
  squadrons: readonly Squadron[],
  initiative: number,
  tally: Tally,
) {
  const shooters = squadrons.filter(
    (squadron) =>
      squadron.count > 0 &&
      squadron.rule.shots > 0 &&
      squadron.rule.attack > 0 &&
      squadron.rule.initiative === initiative,
  );
  // Everything with this initiative fires together: who fires is settled before any of it lands.
  for (const shooter of shooters) {
    shooter.held = min(shooter.count, div(shooter.stun, shooter.rule.armour));
    shooter.firing = shooter.count - shooter.held;
  }
  for (const shooter of shooters) fire(shooter, squadrons, tally);
}

/**
 * Fights one round between two sides and leaves each force's ships and damage as the round left them. Pure but for
 * that: the same forces and rules always give the same round.
 */
export function fightRound(
  attackers: readonly Force[],
  defenders: readonly Force[],
  rules: Rules,
): RoundOutcome {
  const sides = [attackers, defenders] as const;
  const squadrons = [
    ...squadronsOf(attackers, 0, rules),
    ...squadronsOf(defenders, 1, rules),
  ];
  drawUp(squadrons);
  const lost: [ShipCounts, ShipCounts] = [noShips(), noShips()];
  const destroyed: [number[], number[]] = [
    attackers.map(() => 0),
    defenders.map(() => 0),
  ];

  const tally = { lost, destroyed };
  for (const initiative of initiatives(rules))
    fireTogether(squadrons, initiative, tally);

  const frozen: [number, number] = [0, 0];
  for (const squadron of squadrons) {
    const force = sides[squadron.side]![squadron.force]!;
    force.ships[squadron.shipClass] = squadron.count;
    force.damage[squadron.shipClass] =
      squadron.count * squadron.rule.armour - squadron.hp;
    // Only what was frozen when its turn to fire came: a ship frozen after it fired did fire.
    frozen[squadron.side]! += squadron.held;
  }
  // A class with no ship left carries no damage, so ships of it built or brought home later start whole.
  for (const force of [...attackers, ...defenders])
    for (const shipClass of SHIP_CLASSES)
      if (force.ships[shipClass] <= 0) force.damage[shipClass] = 0;
  return { lost, frozen, destroyed };
}
