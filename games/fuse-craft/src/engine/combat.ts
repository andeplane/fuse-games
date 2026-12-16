import { hasBuff } from "./powerups.js";
import { neighbors, homeCellOrder, homeOrder } from "./map.ts";
import { cellIndex } from "./routes.js";
import {
  STRUCTURES,
  canAttack,
  attackCells,
  protectionCells,
  isSprout,
} from "./catalog.js";
import {
  type Particle,
  type Player,
  type Structure,
  type World,
} from "./types.ts";
import { brain, emit } from "./network.js";
import { recoverParticle } from "./particle-flow.js";

interface CombatShot {
  player: Player;
  from: number;
  cell: number;
  owner: string;
  site: boolean;
  id: number;
  damage: number;
}

function unshieldedDamage(
  w: World,
  shot: CombatShot,
  owner: Player,
  availableAt: (structure: Structure) => Particle[],
): number {
  const order = homeOrder(w.map, owner.slot);
  const protectors = w.structures
    .filter(
      (s) =>
        s.ownerId === owner.id &&
        s.connected &&
        protectionCells(w, s.kind, s.cell).has(shot.cell),
    )
    .sort((a, b) => order(a.cell, b.cell));
  // Fields do not stack their percentage. Supplied protectors share the finite cost.
  const percent = Math.max(
    0,
    ...protectors.map((s) => STRUCTURES[s.kind].protection!.absorbPercent),
  );
  const limit = Math.floor((shot.damage * percent) / 100);
  let remaining = limit;
  for (const protector of protectors) {
    if (remaining <= 0) break;
    const definition = STRUCTURES[protector.kind].protection!;
    const before = remaining;
    for (const particle of availableAt(protector)) {
      if (remaining <= 0) break;
      remaining -= Math.min(
        remaining,
        particle.attack * definition.capacityPerAttack,
      );
      recoverParticle(w, particle);
    }
    const absorbed = before - remaining;
    if (absorbed)
      emit(w, owner, "shielded", {
        cell: shot.cell,
        fromCell: protector.cell,
        amount: absorbed,
      });
  }
  return shot.damage - (limit - remaining);
}

function chooseTarget(
  w: World,
  s: Structure,
  p: Player,
  adjacentEnemies: (cell: number, owner: string) => Structure[],
) {
  const weapon = STRUCTURES[s.kind];
  const cells = attackCells(w.map, s.cell, s.kind);
  const targets = [
    ...w.structures
      .filter((t) => t.ownerId !== s.ownerId && cells.has(t.cell))
      .map((t) => ({
        cell: t.cell,
        hp: t.hp,
        id: t.id,
        owner: t.ownerId,
        site: false,
        priority:
          t.kind === "brain"
            ? 0
            : t.connected &&
                canAttack(t.kind) &&
                attackCells(w.map, t.cell, t.kind).has(s.cell)
              ? 1
              : 2,
      })),
    ...w.players
      .filter((o) => o.id !== p.id)
      .flatMap((o) =>
        o.queue
          .filter(
            (j) => j.paid && j.upgradeFrom === undefined && cells.has(j.cell),
          )
          .map((j) => ({
            cell: j.cell,
            hp: j.hp,
            id: -1,
            owner: o.id,
            site: true,
            priority: 3,
          })),
      ),
  ];
  // Splash weapons aim where the burst hits most: the target with the most
  // enemy structures beside it. Others finish the weakest target first.
  const cluster = (cell: number) =>
    weapon.splashPercent ? adjacentEnemies(cell, s.ownerId).length : 0;
  const density = new Map(targets.map((t) => [t.cell, cluster(t.cell)]));
  targets.sort(
    (a, b) =>
      a.priority - b.priority ||
      density.get(b.cell)! - density.get(a.cell)! ||
      a.hp - b.hp ||
      homeCellOrder(w.map, p.slot, a.cell, b.cell),
  );
  const first = targets[0];
  if (!first) return undefined;
  const equal = targets.filter(
    (t) =>
      t.priority === first.priority &&
      density.get(t.cell) === density.get(first.cell) &&
      t.hp === first.hp,
  );
  return equal[(s.firingCursor ?? 0) % equal.length];
}

function resolveSalvos(
  w: World,
  shots: CombatShot[],
  players: Map<string, Player>,
  availableAt: (s: Structure) => Particle[],
) {
  const brainIds = new Set(
    w.structures.filter((s) => s.kind === "brain").map((s) => s.id),
  );
  // Resolve protection after every gun reserves its salvo. A particle cannot
  // fire and shield in the same tick. Protectors and victims remain alive until
  // simultaneous damage is applied, as with offensive fire.
  // Spend shared protection on brain attacks first, then strongest salvos.
  // Home-relative cell ties preserve swapped-seat symmetry and make allocation
  // independent of structure-array insertion order.
  shots.sort((a, b) => {
    if (a.owner !== b.owner) return a.owner < b.owner ? -1 : 1;
    const slot = players.get(a.owner)!.slot;
    const priority = (shot: typeof a) => (brainIds.has(shot.id) ? 0 : 1);
    return (
      priority(a) - priority(b) ||
      b.damage - a.damage ||
      homeCellOrder(w.map, slot, a.cell, b.cell) ||
      homeCellOrder(w.map, slot, a.from, b.from)
    );
  });
  const hits = new Map<number, number>();
  const siteHits = new Map<string, number>();
  for (const shot of shots) {
    const damage = unshieldedDamage(
      w,
      shot,
      players.get(shot.owner)!,
      availableAt,
    );
    if (shot.site) {
      const key = `${shot.owner}:${shot.cell}`;
      siteHits.set(key, (siteHits.get(key) ?? 0) + damage);
    } else hits.set(shot.id, (hits.get(shot.id) ?? 0) + damage);
    shot.player.statistics.damage += damage;
    emit(w, shot.player, "damage", {
      cell: shot.cell,
      fromCell: shot.from,
      amount: damage,
    });
  }
  return { hits, siteHits };
}

function reserveAmmunition(w: World) {
  const supplies = new Map<number, Particle[]>();
  for (const q of w.particles) {
    if (q.mode !== "stationed" || q.cell !== q.destination) continue;
    const atCell = supplies.get(q.cell);
    if (atCell) atCell.push(q);
    else supplies.set(q.cell, [q]);
  }
  // The index keeps particle order. A particle already reserved this tick is recovering.
  const availableAt = (s: Structure) =>
    (supplies.get(s.cell) ?? []).filter(
      (q) => q.ownerId === s.ownerId && q.mode === "stationed",
    );
  return availableAt;
}
export function combat(w: World) {
  const structures = cellIndex(w);
  const players = new Map(w.players.map((player) => [player.id, player]));
  const adjacentEnemies = (cell: number, owner: string): Structure[] =>
    neighbors(w.map, cell)
      .map((adjacent) => structures.get(adjacent))
      .filter((s): s is Structure => s !== undefined && s.ownerId !== owner);
  const availableAt = reserveAmmunition(w);
  const shots: CombatShot[] = [];
  for (const s of w.structures) {
    const weapon = STRUCTURES[s.kind];
    if (!s.connected || !canAttack(s.kind)) continue;
    const p = players.get(s.ownerId)!;
    // Synaptic frenzy halves the time between volleys.
    const cadence = hasBuff(p, "frenzy", w.tick)
      ? Math.max(1, Math.floor(weapon.cadence / 2))
      : weapon.cadence;
    if (w.tick % cadence !== 0) continue;
    const target = chooseTarget(w, s, p, adjacentEnemies);
    if (!target) continue;
    const ammo = availableAt(s).slice(0, weapon.volley);
    const damage = ammo.reduce((sum, q) => sum + q.attack, 0);
    if (!damage) continue;
    s.firingCursor = (s.firingCursor ?? 0) + 1;
    for (const q of ammo) recoverParticle(w, q);
    const shot = { player: p, from: s.cell, ...target, damage };
    shots.push(shot);
    addSplash(shots, adjacentEnemies, shot, weapon.splashPercent);
  }
  const { hits, siteHits } = resolveSalvos(w, shots, players, availableAt);
  applyCombatLosses(w, hits, siteHits);
}
function applyCombatLosses(
  w: World,
  hits: Map<number, number>,
  siteHits: Map<string, number>,
) {
  for (const s of w.structures) s.hp -= hits.get(s.id) ?? 0;
  for (const p of w.players) {
    applySiteDamage(w, p, siteHits);
  }
  const destroyed = w.structures.filter((s) => s.hp <= 0);
  for (const s of destroyed) {
    const p = w.players.find((p) => p.id === s.ownerId)!;
    p.statistics.lost++;
    delete p.priorities[String(s.cell)];
    emit(w, p, "destroyed", { cell: s.cell });
  }
  w.structures = w.structures.filter((s) => s.hp > 0);
  const survivors = new Set(w.structures.map((s) => s.id));
  for (const p of w.players) {
    p.queue = p.queue.filter((job) => {
      if (job.upgradeFrom === undefined || survivors.has(job.upgradeFrom))
        return true;
      if (job.paid) p.worker.mode = "returning";
      return false;
    });
  }
  eliminateDefeatedPlayers(w);
}

function eliminateDefeatedPlayers(w: World) {
  for (const p of w.players)
    if (p.alive && !brain(w, p)) {
      p.alive = false;
      p.autoExpand = false;
      p.queue = [];
      p.researchJob = null;
      p.priorities = {};
      p.territory = 0;
      p.dominanceSince = null;
      w.structures = w.structures.filter((s) => s.ownerId !== p.id);
      w.particles = w.particles.filter((q) => q.ownerId !== p.id);
      emit(w, p, "eliminated");
    }
  const alive = w.players.filter((p) => p.alive);
  if (w.players.length > 1 && alive.length <= 1) {
    w.finished = true;
    w.winnerId = alive[0]?.id ?? null;
    w.victory = alive.length ? "elimination" : null;
  }
}

function addSplash(
  shots: CombatShot[],
  adjacentEnemies: (cell: number, owner: string) => Structure[],
  shot: CombatShot,
  percent: number | undefined,
) {
  // Spores burst on impact. Every enemy structure beside the target is hit too.
  const splash = Math.floor((shot.damage * (percent ?? 0)) / 100);
  if (splash <= 0) return;
  for (const t of adjacentEnemies(shot.cell, shot.player.id))
    shots.push({
      player: shot.player,
      from: shot.from,
      cell: t.cell,
      owner: t.ownerId,
      site: false,
      id: t.id,
      damage: splash,
    });
}

function applySiteDamage(w: World, p: Player, siteHits: Map<string, number>) {
  let builderLostSite = false;
  p.queue = p.queue.filter((job) => {
    job.hp -= siteHits.get(`${p.id}:${job.cell}`) ?? 0;
    if (job.hp > 0) return true;
    if (!job.paid) return false;
    builderLostSite ||= !isSprout(job);
    if (job.upgradeFrom === undefined) {
      p.statistics.sitesLost++;
      emit(w, p, "destroyed", { cell: job.cell });
    }
    return false;
  });
  if (builderLostSite && p.worker.mode !== "recovering")
    p.worker.mode = "returning";
}
