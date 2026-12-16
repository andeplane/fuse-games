import { STRUCTURES } from "./catalog.js";
import { neighbors } from "./map.js";
import { distancesFrom } from "./ai-board.js";
import { type BuildPlan, type Site } from "./ai-sites.js";
import { flankSite } from "./ai-flank.js";
import { planRepairs } from "./ai-repairs.js";
import {
  selectTower,
  firingSite,
  artillerySite,
  finishingSite,
  fortification,
} from "./ai-towers.js";

function harvestSite(plan: BuildPlan): Site | undefined {
  const {
    world,
    sites,
    eligible,
    threats,
    deposits,
    own,
    distance,
    cellOrder,
    policy,
    forward,
    fighting,
  } = plan;
  const specialistSites = sites.filter(
    (cell) =>
      eligible("harvester", cell) &&
      !threats(cell).length &&
      deposits(cell).some(
        (deposit) =>
          !own.some(
            (s) =>
              (STRUCTURES[s.kind].miningBonus ?? 0) > 0 &&
              neighbors(world.map, deposit).includes(s.cell),
          ),
      ),
  );
  specialistSites.sort(
    (a, b) =>
      deposits(b).length - deposits(a).length ||
      distance(b) - distance(a) ||
      cellOrder(a, b),
  );
  if (
    own.filter((s) => s.kind === "harvester").length < policy.harvesters &&
    specialistSites[0] !== undefined &&
    (forward > 3 || fighting.length > 0)
  )
    return { kind: "harvester", cell: specialistSites[0] };
}
// Race for a nearby powerup through safe ground, once the front has no
// weapon to place. A contested one (both networks already touching it) is
// left to whoever breaks contact.
function pursuePowerup(plan: BuildPlan): Site | undefined {
  const { world, cellOrder, own, sites, eligible, threats } = plan;
  if (!world.powerups.length) return;
  const queue = world.powerups.map((p) => p.cell).sort(cellOrder);
  const toward = distancesFrom(world, queue);
  const gap = (cell: number) => toward.get(cell) ?? Infinity;
  const best = Math.min(...own.map((s) => gap(s.cell)));
  if (best > 1 && best <= 5) {
    const steps = sites.filter(
      (cell) =>
        eligible("neuron", cell) && !threats(cell).length && gap(cell) < best,
    );
    steps.sort((a, b) => gap(a) - gap(b) || cellOrder(a, b));
    if (steps[0] !== undefined) return { kind: "neuron", cell: steps[0] };
  }
}
function expand(plan: BuildPlan): Site | undefined {
  const {
    sites,
    eligible,
    threats,
    distance,
    policy,
    brainDistance,
    deposits,
    freshTerritory,
    cellOrder,
  } = plan;
  const candidates = sites.filter(
    (cell) => eligible("neuron", cell) && !threats(cell).length,
  );
  const score = (cell: number) =>
    distance(cell) * (policy.advance ?? 4) +
    brainDistance(cell) -
    deposits(cell).length * policy.deposits -
    freshTerritory(cell) * (policy.territory ?? 1);
  candidates.sort((a, b) => score(a) - score(b) || cellOrder(a, b));
  if (candidates[0] !== undefined)
    return { kind: "neuron", cell: candidates[0] };
}
export function selectBuild(plan: BuildPlan): Site | undefined {
  const advance = finishingSite(plan) ?? flankSite(plan);
  const priority =
    planRepairs(plan, advance) ?? harvestSite(plan) ?? fortification(plan);
  if (priority) return priority;
  const tower = selectTower(plan);
  return (
    firingSite(plan, tower) ??
    pursuePowerup(plan) ??
    artillerySite(plan, tower) ??
    expand(plan)
  );
}
