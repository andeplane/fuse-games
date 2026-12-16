import { canAttack, attackCells } from "./catalog.js";
import { neighbors, homeOrder } from "./map.js";
import type {
  World,
  Structure,
  Player,
  AiStrategy,
  Research,
  BuildKind,
  ParticleKind,
} from "./types.js";
export type Policy = {
  research: readonly Research[];
  deposits: number;
  harvesters: number;
  weapon: BuildKind;
  profile: ParticleKind;
  /** How much a new neuron's fresh territory counts against pushing forward. */
  territory?: number;
  /** How strongly new neurons are pulled toward the enemy (default 4). */
  advance?: number;
  /** Neurons kept per weapon before another gun is built (default none). */
  neuronsPerWeapon?: number;
};

/** Shortest distances along open terrain from any of the supplied cells. */
export function distancesFrom(world: Readonly<World>, frontier: number[]) {
  const distances = new Map<number, number>();
  for (const cell of frontier) distances.set(cell, 0);
  for (const cell of frontier)
    for (const next of neighbors(world.map, cell)) {
      if (world.map.cells[next]?.terrain !== "open" || distances.has(next))
        continue;
      distances.set(next, distances.get(cell)! + 1);
      frontier.push(next);
    }
  return distances;
}
function enemyCoverage(
  enemy: readonly Structure[],
  reach: ReadonlyMap<number, ReadonlySet<number>>,
) {
  // The armed enemy structures covering each cell, in enemy order, built
  // once per decision: sorts below ask for them many times per cell.
  const covering = new Map<number, Structure[]>();
  for (const s of enemy)
    if (canAttack(s.kind))
      for (const cell of reach.get(s.cell)!) {
        const list = covering.get(cell);
        if (list) list.push(s);
        else covering.set(cell, [s]);
      }
  return covering;
}
export function assess(
  world: Readonly<World>,
  player: Player,
  strategy: AiStrategy,
  policy: Policy,
) {
  const playerId = player.id;
  const cellOrder = homeOrder(world.map, player.slot);
  const own = world.structures.filter(
    (s) => s.ownerId === playerId && s.connected,
  );
  // Orphaned enemy branches do not fire and should not pull the whole army
  // away from the brain and its living supply network.
  const enemy = world.structures.filter(
    (s) => s.ownerId !== playerId && s.connected,
  );
  if (!enemy.length) return undefined;
  const distances = distancesFrom(
    world,
    enemy.map((s) => s.cell).sort(cellOrder),
  );
  const distance = (cell: number) =>
    distances.get(cell) ?? world.map.cells.length;
  const brainFrontier = enemy
    .filter((s) => s.kind === "brain")
    .map((s) => s.cell);
  const brainDistances = distancesFrom(world, brainFrontier);
  const brainDistance = (cell: number) =>
    brainDistances.get(cell) ?? world.map.cells.length;
  const reach = new Map(
    world.structures.map((s) => [
      s.cell,
      attackCells(world.map, s.cell, s.kind),
    ]),
  );
  const covering = enemyCoverage(enemy, reach);
  const threats = (cell: number): readonly Structure[] =>
    covering.get(cell) ?? [];
  // Strategic pursuit ignores orphan branches, but guns can still engage them
  // and paid construction. Match combat's actual targets when allocating ammo.
  const attackable = [
    ...world.structures
      .filter((s) => s.ownerId !== playerId)
      .map((s) => s.cell),
    ...world.players
      .filter((p) => p.id !== playerId)
      .flatMap((p) =>
        p.queue
          .filter((j) => j.paid && j.upgradeFrom === undefined)
          .map((j) => j.cell),
      ),
  ];
  const firing = (cell: number) =>
    attackable.some((target) => reach.get(cell)?.has(target));
  const forward = Math.min(...own.map((s) => distance(s.cell)));
  const artilleryThreat = enemy.some(
    (s) =>
      s.connected &&
      s.kind === "siege" &&
      own.some((o) =>
        [o.cell, ...neighbors(world.map, o.cell)].some((cell) =>
          reach.get(s.cell)!.has(cell),
        ),
      ),
  );
  const armed = own.filter((s) => canAttack(s.kind));
  const isolated = world.structures.filter(
    (s) => s.ownerId === playerId && !s.connected,
  );

  return {
    world,
    player,
    playerId,
    strategy,
    policy,
    cellOrder,
    own,
    enemy,
    distance,
    brainDistance,
    reach,
    threats,
    firing,
    forward,
    artilleryThreat,
    armed,
    isolated,
  };
}
export type Decision = NonNullable<ReturnType<typeof assess>>;
