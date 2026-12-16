import type {
  DeepReadonly,
  Planet,
  Resources,
  ShipCounts,
  World,
  WorldDraft,
} from "./world.js";

/*
 * The copies below name every field instead of spreading the object. A world is frozen, and a JavaScript engine
 * copies a frozen object with a spread several times slower than it copies it field by field; that was most of
 * what freezing cost. The types keep the lists honest: a field added to `Planet` and left out here does not compile.
 */

const copyResources = (from: Readonly<Resources>): Resources => ({
  metal: from.metal,
  crystal: from.crystal,
  eonium: from.eonium,
});

const copyShips = (from: Readonly<ShipCounts>): ShipCounts => ({
  probe: from.probe,
  fighter: from.fighter,
  corvette: from.corvette,
  frigate: from.frigate,
  destroyer: from.destroyer,
  cruiser: from.cruiser,
  battleship: from.battleship,
  pod: from.pod,
});

const clonePlanet = (planet: DeepReadonly<Planet>): Planet => ({
  id: planet.id,
  kind: planet.kind,
  team: planet.team,
  x: planet.x,
  y: planet.y,
  resources: copyResources(planet.resources),
  asteroids: copyResources(planet.asteroids),
  structures: {
    metalRefinery: planet.structures.metalRefinery,
    crystalRefinery: planet.structures.crystalRefinery,
    eoniumRefinery: planet.structures.eoniumRefinery,
    researchLab: planet.structures.researchLab,
    shipyard: planet.structures.shipyard,
  },
  research: {
    travel: planet.research.travel,
    hulls: planet.research.hulls,
    sensors: planet.research.sensors,
    mining: planet.research.mining,
    jamming: planet.research.jamming,
  },
  construction: planet.construction.map((job) => ({
    structure: job.structure,
    remaining: job.remaining,
  })),
  researchQueue: planet.researchQueue.map((job) => ({
    branch: job.branch,
    level: job.level,
    remaining: job.remaining,
  })),
  production: planet.production.map((order) => ({
    shipClass: order.shipClass,
    count: order.count,
    remaining: order.remaining,
  })),
  ships: copyShips(planet.ships),
  formation: planet.formation,
  sheltered: planet.sheltered,
  xp: planet.xp,
  value: planet.value,
  score: planet.score,
  parts: planet.parts,
});

/**
 * A private copy of a world for one tick to change. Scout reports, formations and a score's parts are never changed
 * once made, only replaced, so they are shared.
 */
export const draftOf = (world: World): WorldDraft => ({
  rulesVersion: world.rulesVersion,
  seed: world.seed,
  tick: world.tick,
  rng: world.rng,
  phase: world.phase,
  result: null,
  planets: world.planets.map(clonePlanet),
  fleets: world.fleets.map((fleet) => ({
    id: fleet.id,
    owner: fleet.owner,
    mission: fleet.mission,
    target: fleet.target,
    ships: copyShips(fleet.ships),
    formation: fleet.formation,
    phase: fleet.phase,
    eta: fleet.eta,
    travelTicks: fleet.travelTicks,
  })),
  nextFleetId: world.nextFleetId,
  battles: world.battles.map((battle) => ({
    planet: battle.planet,
    round: battle.round,
    wounds: battle.wounds.map((wounds) => ({
      fleet: wounds.fleet,
      damage: copyShips(wounds.damage),
    })),
    wreck: copyResources(battle.wreck),
  })),
  teams: world.teams.map((team) => ({
    id: team.id,
    members: [...team.members],
    fund: copyResources(team.fund),
    taxPercent: team.taxPercent,
    commander: team.commander,
    votes: [...team.votes],
    defencePriority: team.defencePriority,
  })),
  knowledge: [...world.knowledge],
  events: [],
});
