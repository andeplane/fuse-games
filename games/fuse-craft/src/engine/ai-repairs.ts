import { STRUCTURES, canAttack, attackCells } from "./catalog.js";
import { neighbors } from "./map.js";
import type { BuildKind } from "./types.js";
import { type BuildPlan, type Site } from "./ai-sites.js";

function repairCoverage(plan: BuildPlan, repairs: number[]): Site | undefined {
  const {
    world,
    playerId,
    player,
    reach,
    own,
    sites,
    eligible,
    threats,
    brainDistance,
    cellOrder,
  } = plan;
  // Try durable repairs before escalating a supply cut into an artillery
  // fight. Clear dormant guns only after sustained attrition: at least three
  // losses and a loss count at least half the completed construction jobs
  // (including upgrades). This checkpointed attrition heuristic distinguishes
  // an isolated cut from a failing repair strategy.
  // Clearing a dormant gun that blocks a critical supply repair deliberately
  // takes precedence over the safe finishing shot selected above.
  const repairThreats = world.structures.filter(
    (s) =>
      s.ownerId !== playerId &&
      !s.connected &&
      canAttack(s.kind) &&
      repairs.some((cell) => reach.get(s.cell)!.has(cell)),
  );
  if (
    repairThreats.length &&
    player.research.includes("ballistics") &&
    player.statistics.lost >= 3 &&
    player.statistics.lost * 2 >= player.statistics.built
  ) {
    const uncovered = repairThreats.filter(
      (target) =>
        !own.some(
          (s) => s.kind === "siege" && reach.get(s.cell)!.has(target.cell),
        ),
    );
    const artillerySites = sites.filter(
      (cell) =>
        eligible("siege", cell) &&
        !threats(cell).length &&
        !repairThreats.some((s) => reach.get(s.cell)!.has(cell)) &&
        uncovered.some((s) =>
          attackCells(world.map, cell, "siege").has(s.cell),
        ),
    );
    artillerySites.sort(
      (a, b) => brainDistance(a) - brainDistance(b) || cellOrder(a, b),
    );
    if (artillerySites[0] !== undefined)
      return { kind: "siege", cell: artillerySites[0] };
  }
}
export function planRepairs(
  plan: BuildPlan,
  choice: Site | undefined,
): Site | undefined {
  const {
    world,
    playerId,
    reach,
    threats,
    isolated,
    cellOrder,
    eligible,
    sites,
  } = plan;
  // A dormant enemy gun can reactivate as soon as its own gap is repaired.
  // Repeatedly reconnecting with a fragile neuron creates a synchronized
  // cut/rebuild loop on narrow fronts; reserve a durable conduit instead.
  const repairKind = (cell: number): BuildKind => {
    const dormantThreat = world.structures.some(
      (s) =>
        s.ownerId !== playerId &&
        !s.connected &&
        canAttack(s.kind) &&
        reach.get(s.cell)!.has(cell),
    );
    if (dormantThreat) {
      if (eligible("bastion", cell)) return "bastion";
      if (eligible("tower", cell)) return "tower";
    }
    return "neuron";
  };
  const repairs = sites.filter(
    (cell) =>
      eligible(repairKind(cell), cell) &&
      threats(cell).length === 0 &&
      neighbors(world.map, cell).some((n) =>
        isolated.some((s) => s.cell === n),
      ),
  );
  const repairValue = (cell: number) =>
    isolated
      .filter((s) => neighbors(world.map, cell).includes(s.cell))
      .reduce((value, s) => value + STRUCTURES[s.kind].hp, 0);
  repairs.sort(
    (a, b) =>
      repairValue(b) - repairValue(a) ||
      threats(a).length - threats(b).length ||
      cellOrder(a, b),
  );
  choice = repairCoverage(plan, repairs) ?? choice;
  // A flank conduit can also be the reconnection gap. Preserve the durable
  // repair choice there instead of rebuilding a neuron under dormant guns.
  if (
    choice?.kind === "neuron" &&
    repairs.includes(choice.cell) &&
    repairKind(choice.cell) !== "neuron"
  )
    choice = { kind: repairKind(choice.cell), cell: choice.cell };
  if (!choice && repairs[0] !== undefined)
    choice = { kind: repairKind(repairs[0]), cell: repairs[0] };
  return choice;
}
