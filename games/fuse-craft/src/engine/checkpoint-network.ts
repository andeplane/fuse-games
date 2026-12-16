import { isPowerupKind, POWERUP_RULES } from "./powerups.js";
import { neighbors } from "./map.ts";
import { connectedStructures, type CellIndex } from "./routes.js";
import { PARTICLES, isParticleKind, researchPrerequisites } from "./catalog.js";
import {
  RULES,
  type Particle,
  type Player,
  type Structure,
  type World,
} from "./types.ts";
import { connectedAt } from "./network.js";
import { integer, record } from "./setup.js";
import { transitCounts } from "./particle-flow.js";

function validParticleProfile(q: Particle, owner: Player): boolean {
  const stats = PARTICLES[q.kind];
  // Re-equipping applies stat upgrades, so a researched profile may carry either value.
  const validAttack =
    q.attack === stats.attack ||
    (q.attack === stats.attack + 1 && owner.research.includes("excitation"));
  const validSpeed =
    q.speed === stats.speed ||
    (q.speed === stats.speed - 1 && owner.research.includes("conduction"));
  return (
    validAttack &&
    validSpeed &&
    !researchPrerequisites(owner, stats.requires).length
  );
}

function checkMovement(w: World, q: Particle, structures: CellIndex) {
  if (
    q.mode === "transit" &&
    (!neighbors(w.map, q.from).includes(q.to) ||
      q.arrivesAt - q.departedAt !== q.speed ||
      q.departedAt > w.tick ||
      q.cell !== q.from ||
      !connectedAt(structures, q.from, q.ownerId) ||
      !connectedAt(structures, q.to, q.ownerId))
  )
    throw new Error("checkpoint: invalid transit");
  if (
    q.mode === "recovering" &&
    !integer(
      q.recoverAt,
      w.tick + 1,
      w.tick + PARTICLES[q.kind].recovery + q.speed,
    )
  )
    throw new Error("checkpoint: invalid recovery");
}
export function checkParticles(
  w: World,
  owners: ReadonlyMap<string, Player>,
  structures: CellIndex,
  ids: Set<number>,
) {
  for (const q of w.particles) {
    const owner = record(q) ? owners.get(q.ownerId) : undefined;
    if (
      !owner ||
      !integer(q.id, 1) ||
      ids.has(q.id) ||
      !["stationed", "transit", "recovering"].includes(q.mode) ||
      !isParticleKind(q.kind) ||
      !validParticleProfile(q, owner)
    )
      throw new Error("checkpoint: invalid particle");
    ids.add(q.id);
    checkParticleFields(w, q);
    checkMovement(w, q, structures);
  }
}
function checkPowerupCounts(w: World) {
  if (
    !Array.isArray(w.powerups) ||
    w.powerups.length > POWERUP_RULES.maxActive ||
    !integer(w.powerupSerial, w.powerups.length) ||
    (!w.settings.powerups && (w.powerups.length > 0 || w.powerupSerial > 0))
  )
    throw new Error("checkpoint: invalid powerups");
}
export function checkPowerups(w: World, ids: Set<number>) {
  checkPowerupCounts(w);
  for (const p of w.powerups) {
    if (
      !record(p) ||
      !integer(p.id, 1) ||
      ids.has(p.id) ||
      !integer(p.cell, 0, w.map.cells.length - 1) ||
      w.map.cells[p.cell]?.terrain !== "open" ||
      w.powerups.filter((q) => q.cell === p.cell).length > 1 ||
      !isPowerupKind(p.kind) ||
      !integer(p.expiresAt, w.tick + 1, w.tick + POWERUP_RULES.lifetime)
    )
      throw new Error("checkpoint: invalid powerup");
    ids.add(p.id);
  }
}
export function checkConnectivity(
  w: World,
  structures: CellIndex,
  brains: ReadonlyMap<string, Structure>,
) {
  const connected = connectedStructures(w, structures, brains);
  if (
    w.structures.some(
      (structure) => structure.connected !== connected.has(structure),
    )
  )
    throw new Error("checkpoint: invalid connectivity");
  for (const q of w.particles) {
    if (q.mode === "stationed" && !connectedAt(structures, q.cell, q.ownerId))
      throw new Error("checkpoint: invalid stationary particle");
    if (q.mode === "transit" && q.arrivesAt <= w.tick)
      throw new Error("checkpoint: overdue transit");
  }
  const edges = transitCounts(w.particles);
  if ([...edges.values()].some((n) => n > RULES.edgeTransitCapacity))
    throw new Error("checkpoint: edge capacity exceeded");
}

function checkParticleFields(w: World, q: Particle) {
  for (const key of ["cell", "from", "to", "destination"] as const)
    if (!integer(q[key], 0, w.map.cells.length - 1))
      throw new Error("checkpoint: invalid particle location");
  for (const key of ["departedAt", "arrivesAt", "recoverAt"] as const)
    if (!integer(q[key]))
      throw new Error("checkpoint: invalid particle timing");
}
