import {
  constructionDispatchAvailability,
  constructionUpgradeSource,
  STRUCTURES,
  canAttack,
  attackCells,
  protectionCells,
} from "./catalog.js";
import { neighbors } from "./map.js";
import type { BuildKind } from "./types.js";
import { type BuildPlan, type Site } from "./ai-sites.js";

export function finishingSite(plan: BuildPlan): Site | undefined {
  const { world, armed, sites, eligible, threats, player, enemy, cellOrder } =
    plan;
  const finishingSites = armed.some(
    (s) => s.kind !== "brain" && s.kind !== "neuron",
  )
    ? sites.filter((cell) => {
        if (
          !eligible("siege", cell) ||
          threats(cell).length > 0 ||
          !constructionDispatchAvailability(world, player, {
            kind: "siege",
            cell,
            upgradeFrom: constructionUpgradeSource(world, player, "siege", cell)
              ?.id,
          }).allowed
        )
          return false;
        const cells = attackCells(world.map, cell, "siege");
        return enemy.some((s) => s.kind === "brain" && cells.has(s.cell));
      })
    : [];
  finishingSites.sort((a, b) => cellOrder(a, b));
  if (finishingSites[0] !== undefined)
    return { kind: "siege", cell: finishingSites[0] };
}
export function fortification(plan: BuildPlan): Site | undefined {
  const {
    world,
    own,
    strategy,
    forward,
    sites,
    eligible,
    distance,
    threats,
    brainDistance,
    cellOrder,
  } = plan;
  // Establish a supplied anchor before the enemy reaches it, then use
  // artillery behind that line. A range-one bunker cannot advance by itself.
  const anchors = own.filter((s) => s.kind === "bastion");
  if (strategy === "defensive" && anchors.length < 1 && forward <= 5) {
    const fortifications = sites.filter(
      (cell) =>
        eligible("bastion", cell) &&
        distance(cell) >= 2 &&
        distance(cell) <= 3 &&
        !threats(cell).length &&
        !anchors.some((s) => neighbors(world.map, s.cell).includes(cell)),
    );
    fortifications.sort(
      (a, b) =>
        distance(a) - distance(b) ||
        brainDistance(a) - brainDistance(b) ||
        cellOrder(a, b),
    );
    if (fortifications[0] !== undefined)
      return { kind: "bastion", cell: fortifications[0] };
  }
}
function availableTower(plan: BuildPlan) {
  const { player, policy, own, strategy, forward, artilleryThreat } = plan;
  let tower: BuildKind = policy.weapon;
  const anchors = own.filter((s) => s.kind === "bastion");
  if (
    (artilleryThreat || (strategy === "defensive" && anchors.length > 0)) &&
    player.research.includes("ballistics")
  )
    tower = "siege";
  if (tower === "siege" && !player.research.includes("ballistics"))
    tower = "tower";
  if (tower === "relay" && !player.research.includes("resonance"))
    tower = "tower";
  if (tower === "bastion" && !player.research.includes("growth"))
    tower = "tower";
  // Support artillery with the opening's close-range weapon when the front
  // has entered its blind spot. Siege/Economy use a Pulse tower for support.
  if (tower === "siege" && forward < (STRUCTURES.siege.minRange ?? 0))
    tower = policy.weapon === "siege" ? "tower" : policy.weapon;
  return tower;
}
export function selectTower(plan: BuildPlan): BuildKind {
  const { enemy, player, strategy } = plan;
  let tower = availableTower(plan);
  // Answer a creep spread with splash: an enemy mostly made of neurons.
  const enemyNeurons = enemy.filter((s) => s.kind === "neuron").length;
  const enemyGuns = enemy.filter(
    (s) => s.kind !== "brain" && s.kind !== "neuron" && canAttack(s.kind),
  ).length;
  if (
    strategy !== "swarm" &&
    enemyNeurons >= 12 &&
    enemyNeurons >= enemyGuns * 3 &&
    player.research.includes("growth") &&
    tower !== "siege"
  )
    tower = "spore";
  return tower;
}
function gunsAllowed(plan: BuildPlan) {
  const { own, armed, policy, fighting } = plan;
  const ownNeurons = own.filter((s) => s.kind === "neuron").length;
  const ownGuns = armed.filter(
    (s) => s.kind !== "brain" && s.kind !== "neuron",
  ).length;
  // A creep spread keeps its guns scarce unless it is already fighting.
  return (
    !policy.neuronsPerWeapon ||
    fighting.length > 0 ||
    ownNeurons >= (ownGuns + 1) * policy.neuronsPerWeapon
  );
}
export function firingSite(
  plan: BuildPlan,
  tower: BuildKind,
): Site | undefined {
  const {
    world,
    own,
    player,
    sites,
    enemy,
    eligible,
    threats,
    fighting,
    distance,
    brainDistance,
    cellOrder,
  } = plan;
  if (!gunsAllowed(plan)) return;
  const firingSites = sites.filter((cell) => {
    if (!eligible(tower, cell)) return false;
    const cells = attackCells(world.map, cell, tower);
    return enemy.some((s) => cells.has(s.cell));
  });
  firingSites.sort(
    (a, b) =>
      threats(a).length - threats(b).length ||
      brainDistance(a) - brainDistance(b) ||
      distance(b) - distance(a) ||
      cellOrder(a, b),
  );
  if (
    firingSites[0] !== undefined &&
    (!threats(firingSites[0]).length ||
      fighting.length > 0 ||
      tower === "siege" ||
      tower === "bastion")
  )
    return {
      kind:
        player.statistics.sitesLost >= 2 &&
        threats(firingSites[0]).length > 0 &&
        eligible("bastion", firingSites[0]) &&
        !own.some((s) =>
          protectionCells(world, s.kind, s.cell).has(firingSites[0]!),
        )
          ? "bastion"
          : tower,
      cell: firingSites[0],
    };
}
export function artillerySite(
  plan: BuildPlan,
  tower: BuildKind,
): Site | undefined {
  const {
    world,
    player,
    enemy,
    armed,
    sites,
    eligible,
    threats,
    distance,
    brainDistance,
    cellOrder,
  } = plan;
  // A short-range army with no admissible firing site must be able to
  // establish an artillery position outside the opposing weapon's reach.
  if (
    armed.some((s) => s.kind !== "brain" && s.kind !== "neuron") &&
    STRUCTURES[tower].range < STRUCTURES.siege.range &&
    player.research.includes("ballistics")
  ) {
    const artillery = sites.filter((cell) => {
      if (!eligible("siege", cell) || threats(cell).length > 0) return false;
      const targets = attackCells(world.map, cell, "siege");
      return enemy.some((s) => targets.has(s.cell));
    });
    artillery.sort(
      (a, b) =>
        brainDistance(a) - brainDistance(b) ||
        distance(b) - distance(a) ||
        cellOrder(a, b),
    );
    if (artillery[0] !== undefined)
      return { kind: "siege", cell: artillery[0] };
  }
}
