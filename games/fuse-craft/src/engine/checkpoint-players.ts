import { isBuffKind, POWERUP_RULES } from "./powerups.js";
import { neighbors } from "./map.ts";
import { type CellIndex } from "./routes.js";
import {
  CONSTRUCTIONS,
  RESEARCH,
  PARTICLES,
  canAttack,
  constructionSiteRequirements,
  isParticleKind,
  researchPrerequisites,
  constructionUpgradeSource,
  constructionDurations,
  isSprout,
  SPROUT,
  isBuildKind,
  isResearchKind,
} from "./catalog.js";
import {
  RULES,
  type Construction,
  type Player,
  type Structure,
  type World,
} from "./types.ts";
import { hp, connectedAt } from "./network.js";
import { integer, record } from "./setup.js";

function checkInventory(p: Player) {
  if (
    typeof p.alive !== "boolean" ||
    !integer(p.biomass, 0, RULES.bankCap) ||
    !integer(p.insight, 0, RULES.bankCap) ||
    typeof p.autoExpand !== "boolean" ||
    !isParticleKind(p.particleKind) ||
    (!p.alive && p.autoExpand) ||
    !integer(p.sequence, -1) ||
    !validQueueAndResearch(p)
  )
    throw new Error("checkpoint: invalid player");
}
function validQueueAndResearch(p: Player) {
  return !(
    !Array.isArray(p.queue) ||
    p.queue.length > RULES.queueLimit ||
    !Array.isArray(p.research) ||
    p.research.some((r) => !isResearchKind(r)) ||
    new Set(p.research).size !== p.research.length
  );
}
function checkWorkAndTerritory(w: World, p: Player) {
  if (
    !record(p.worker) ||
    !["idle", "outbound", "building", "returning", "recovering"].includes(
      p.worker.mode,
    ) ||
    !record(p.priorities) ||
    Object.keys(p.priorities).length > 8 ||
    !record(p.miningRemainders) ||
    !record(p.statistics) ||
    !validTerritory(w, p)
  )
    throw new Error("checkpoint: invalid player");
}
function validTerritory(w: World, p: Player) {
  return !(
    !integer(p.territory, 0, w.map.cells.length) ||
    (p.dominanceSince !== null && !integer(p.dominanceSince, 0, w.tick)) ||
    (!p.alive && (p.territory !== 0 || p.dominanceSince !== null))
  );
}
function checkBuffs(w: World, p: Player) {
  if (
    !Array.isArray(p.buffs) ||
    p.buffs.length > 2 ||
    (!w.settings.powerups && p.buffs.length > 0) ||
    p.buffs.some(
      (b, i) =>
        !record(b) ||
        !isBuffKind(b.kind) ||
        // Stacked pickups extend a buff, at most once per powerup spawned.
        !integer(
          b.expiresAt,
          w.tick + 1,
          w.tick +
            Math.max(POWERUP_RULES.surgeTicks, POWERUP_RULES.frenzyTicks) *
              Math.max(1, w.powerupSerial),
        ) ||
        (i > 0 && p.buffs[i - 1]!.kind >= b.kind),
    )
  )
    throw new Error("checkpoint: invalid player");
}
function checkResearch(p: Player) {
  if (
    researchPrerequisites(p, PARTICLES[p.particleKind].requires).length ||
    p.research.some(
      (kind) => researchPrerequisites(p, RESEARCH[kind].requires).length,
    )
  )
    throw new Error("checkpoint: unmet research prerequisite");
}
function checkPriorities(w: World, p: Player, structures: CellIndex) {
  for (const [key, value] of Object.entries(p.priorities))
    if (
      !integer(Number(key), 0, w.map.cells.length - 1) ||
      String(Number(key)) !== key ||
      !integer(value, 1, 3) ||
      structures.get(Number(key))?.ownerId !== p.id ||
      !canAttack(structures.get(Number(key))!.kind)
    )
      throw new Error("checkpoint: invalid priorities");
}
function checkIncome(w: World, p: Player) {
  for (const [cell, n] of Object.entries(p.miningRemainders))
    if (
      String(Number(cell)) !== cell ||
      w.map.cells[Number(cell)]?.terrain !== "deposit" ||
      !integer(n, 0, 119)
    )
      throw new Error("checkpoint: invalid remainder");
  for (const key of [
    "biomassEarned",
    "insightEarned",
    "built",
    "damage",
    "lost",
    "sitesLost",
  ] as const)
    if (!integer(p.statistics[key]))
      throw new Error("checkpoint: invalid statistics");
}
function checkResearchJob(w: World, p: Player) {
  if (
    p.researchJob !== null &&
    (!record(p.researchJob) ||
      !isResearchKind(p.researchJob.kind) ||
      researchPrerequisites(p, RESEARCH[p.researchJob.kind].requires).length >
        0 ||
      p.research.includes(p.researchJob.kind) ||
      !integer(
        p.researchJob.completesAt,
        w.tick + 1,
        w.tick + RESEARCH[p.researchJob.kind].duration,
      ))
  )
    throw new Error("checkpoint: invalid research job");
}
function validConstructionDuration(job: Construction, instant: boolean) {
  // Zero-time paid work exists only with debug instant construction.
  if (job.paid && instant) return job.duration === 0;
  if (job.duration === 0) return !job.paid;
  return constructionDurations(job.kind).includes(job.duration);
}

function validProgress(j: Construction) {
  return !(
    (!j.paid &&
      (j.progress !== 0 || j.duration !== 0 || j.hp !== hp(j.kind))) ||
    (j.paid && (j.duration === 0 ? j.progress !== 0 : j.progress >= j.duration))
  );
}
function checkQueue(w: World, p: Player, occupied: Set<number>) {
  for (const j of p.queue) {
    const source = isBuildKind(j.kind)
      ? constructionUpgradeSource(w, p, j.kind, j.cell)
      : undefined;
    if (
      !validSite(w, p, j) ||
      !validWork(w, j) ||
      !validUpgrade(j, source, occupied)
    )
      throw new Error("checkpoint: invalid construction");
    if (j.paid) occupied.add(j.cell);
  }
}
function validWork(w: World, j: Construction) {
  return !(
    typeof j.paid !== "boolean" ||
    !integer(j.progress) ||
    !integer(j.duration) ||
    !validConstructionDuration(j, w.settings.instantConstruction === true) ||
    !integer(j.hp, 1, hp(j.kind)) ||
    !validProgress(j)
  );
}
function checkWorkerFields(w: World, p: Player) {
  for (const key of ["cell", "from", "to"] as const)
    if (!integer(p.worker[key], 0, w.map.cells.length - 1))
      throw new Error("checkpoint: invalid worker location");
  for (const key of ["departedAt", "arrivesAt", "recoverAt"] as const)
    if (!integer(p.worker[key]))
      throw new Error("checkpoint: invalid worker timing");
}
function checkWorker(w: World, p: Player, brain: Structure | undefined) {
  checkWorkerFields(w, p);
  if (!p.alive) return;
  const worker = p.worker;
  const paid = p.queue.some((j) => j.paid && !isSprout(j));
  if (
    worker.departedAt > w.tick ||
    (["outbound", "building"].includes(worker.mode) && !paid) ||
    (["idle", "returning"].includes(worker.mode) && paid) ||
    (worker.mode === "idle" && worker.cell !== brain?.cell) ||
    (worker.mode === "recovering" &&
      !integer(worker.recoverAt, w.tick + 1, w.tick + RULES.recoveryTicks))
  )
    throw new Error("checkpoint: inconsistent worker");
}
function checkWorkerTransit(w: World, p: Player, structures: CellIndex) {
  const worker = p.worker;
  if (!p.alive || worker.mode === "recovering") return;
  if (
    !connectedAt(structures, worker.cell, p.id) ||
    !connectedAt(structures, worker.to, p.id) ||
    worker.from !== worker.cell ||
    !validArrival(w, worker)
  )
    throw new Error("checkpoint: invalid worker transit");
}
function validArrival(w: World, worker: Player["worker"]) {
  if (worker.to === worker.cell) return worker.arrivesAt <= w.tick;
  return (
    neighbors(w.map, worker.from).includes(worker.to) &&
    worker.arrivesAt > w.tick &&
    [3, 4].includes(worker.arrivesAt - worker.departedAt)
  );
}
function validCapacity(p: Player) {
  return (
    p.queue.filter((j) => j.paid && !isSprout(j)).length <= 1 &&
    p.queue.filter((j) => j.paid && isSprout(j)).length <= SPROUT.maxSlots &&
    new Set(p.queue.map((j) => j.cell)).size === p.queue.length
  );
}
function checkConservation(
  w: World,
  p: Player,
  brains: ReadonlyMap<string, Structure>,
) {
  if (
    !validCapacity(p) ||
    w.structures.filter((s) => s.ownerId === p.id && s.kind === "brain")
      .length !== (p.alive ? 1 : 0) ||
    p.alive !== brains.has(p.id) ||
    (!p.alive &&
      (p.queue.length > 0 ||
        p.researchJob !== null ||
        Object.keys(p.priorities).length > 0 ||
        w.structures.some((s) => s.ownerId === p.id))) ||
    w.particles.filter((q) => q.ownerId === p.id).length !== (p.alive ? 128 : 0)
  )
    throw new Error("checkpoint: particle conservation or brain mismatch");
}
export function checkPlayers(
  w: World,
  structures: CellIndex,
  brains: ReadonlyMap<string, Structure>,
) {
  const occupied = new Set(structures.keys());
  for (const p of w.players) {
    checkInventory(p);
    checkWorkAndTerritory(w, p);
    checkBuffs(w, p);
    checkResearch(p);
    checkPriorities(w, p, structures);
    checkIncome(w, p);
    checkResearchJob(w, p);
    checkQueue(w, p, occupied);
    checkWorker(w, p, brains.get(p.id));
    checkWorkerTransit(w, p, structures);
    checkConservation(w, p, brains);
  }
}
function validUpgrade(
  j: Construction,
  source: Structure | undefined,
  occupied: Set<number>,
) {
  return !(
    (j.upgradeFrom !== undefined &&
      (!integer(j.upgradeFrom) ||
        source?.id !== j.upgradeFrom ||
        j.hp !== hp(j.kind))) ||
    (j.paid &&
      occupied.has(j.cell) &&
      (j.upgradeFrom === undefined || source?.id !== j.upgradeFrom))
  );
}

function validSite(w: World, p: Player, j: Construction) {
  return (
    record(j) &&
    integer(j.cell, 0, w.map.cells.length - 1) &&
    w.map.cells[j.cell]?.terrain === "open" &&
    isBuildKind(j.kind) &&
    constructionSiteRequirements(w, j.kind, j.cell).length === 0 &&
    researchPrerequisites(p, CONSTRUCTIONS[j.kind].requires).length === 0
  );
}
