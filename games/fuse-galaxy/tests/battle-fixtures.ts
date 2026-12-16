import {
  RESOURCE_IDS,
  SHIP_CLASSES,
  fightRound,
  noResources,
  noShips,
  type Force,
  type Formation,
  type ShipCounts,
  type Rules,
  type Resources,
} from "../src/engine/index.js";
import { LINE, RULES, ships } from "./support.js";
/** The cells of the battle grid by name: the line, then the column. */
export const CELL = {
  frontLeft: 0,
  frontCentre: 1,
  frontRight: 2,
  middleLeft: 3,
  middleCentre: 4,
  middleRight: 5,
  rearLeft: 6,
  rearCentre: 7,
  rearRight: 8,
} as const;

/** A force for `fightRound`: these ships, standing where `cells` says and elsewhere as in the line formation. */
export const force = (
  counts: Partial<ShipCounts>,
  cells: Partial<Formation> = {},
  owner = 0,
  fleet = 1,
): Force => ({
  owner,
  fleet,
  formation: { ...LINE, ...cells },
  ships: ships(counts),
  damage: noShips(),
});

/** Whether any of these forces still has a ship that fights. */
const standing = (forces: readonly Force[]): boolean =>
  forces.some((one) =>
    SHIP_CLASSES.some(
      (shipClass) => one.ships[shipClass] > 0 && !RULES.ships[shipClass].probe,
    ),
  );

/** A whole battle between two forces through `fightRound`, as many rounds as the rules allow. Returns the rounds. */
export function fightOut(
  attacker: Force,
  defender: Force,
  rules: Rules = RULES,
) {
  let rounds = 0;
  while (
    rounds < rules.combat.rounds &&
    standing([attacker]) &&
    standing([defender])
  ) {
    fightRound([attacker], [defender], rules);
    rounds += 1;
  }
  return rounds;
}

/** What a set of ships cost to build. */
export const costOf = (counts: Readonly<ShipCounts>): Resources => {
  const cost = noResources();
  for (const shipClass of SHIP_CLASSES)
    for (const resource of RESOURCE_IDS)
      cost[resource] +=
        counts[shipClass] * RULES.ships[shipClass].cost[resource];
  return cost;
};

export const add = (
  a: Readonly<Resources>,
  b: Readonly<Resources>,
): Resources => ({
  metal: a.metal + b.metal,
  crystal: a.crystal + b.crystal,
  eonium: a.eonium + b.eonium,
});

export const share = (
  stock: Readonly<Resources>,
  percent: number,
): Resources => ({
  metal: Math.floor((stock.metal * percent) / 100),
  crystal: Math.floor((stock.crystal * percent) / 100),
  eonium: Math.floor((stock.eonium * percent) / 100),
});
