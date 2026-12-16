import { balanceParticleDestinations } from "./particle-destinations.js";
import { findRoutes, type CellIndex, type Route } from "./routes.js";
import { PARTICLES, particleProfile } from "./catalog.js";
import { RULES, type Particle, type Player, type World } from "./types.ts";
import { brain, connectedAt } from "./network.js";

export function recoverParticle(w: World, particle: Particle) {
  particle.mode = "recovering";
  particle.recoverAt =
    w.tick + PARTICLES[particle.kind].recovery + particle.speed;
}
function advanceParticle(
  w: World,
  player: Player,
  particle: Particle,
  brainCell: number,
  index: CellIndex,
): void {
  if (particle.mode === "recovering") {
    if (particle.recoverAt > w.tick) return;
    particle.cell = brainCell;
    particle.mode = "stationed";
    particle.destination = brainCell;
    Object.assign(particle, particleProfile(player));
  }
  if (particle.mode === "transit") {
    if (
      !connectedAt(index, particle.from, player.id) ||
      !connectedAt(index, particle.to, player.id)
    )
      return recoverParticle(w, particle);
    if (particle.arrivesAt > w.tick) return;
    particle.cell = particle.to;
    particle.mode = "stationed";
  }
  if (!index.get(particle.cell)?.connected) recoverParticle(w, particle);
}

const particleEdge = (a: number, b: number) =>
  a < b ? `${a}:${b}` : `${b}:${a}`;

export function transitCounts(particles: readonly Particle[]) {
  const transitsOn = new Map<string, number>();
  for (const particle of particles) {
    if (particle.mode !== "transit") continue;
    const edge = particleEdge(particle.from, particle.to);
    transitsOn.set(edge, (transitsOn.get(edge) ?? 0) + 1);
  }
  return transitsOn;
}

function particleTraffic(w: World, active: readonly Particle[]) {
  const transitsOn = transitCounts(w.particles);
  const arriving = new Map<number, number>();
  for (const particle of active) {
    const cell = particle.mode === "transit" ? particle.to : particle.cell;
    arriving.set(cell, (arriving.get(cell) ?? 0) + 1);
  }
  return { transitsOn, arriving };
}

export function particles(
  w: World,
  p: Player,
  index: CellIndex,
  edgeLaunch: Map<string, number>,
) {
  const b = brain(w, p);
  if (!b) return;
  const all = w.particles.filter((q) => q.ownerId === p.id);
  for (const q of all) advanceParticle(w, p, q, b.cell, index);
  const active = all.filter((q) => q.mode !== "recovering");
  balanceParticleDestinations(w.map, p, active, b.cell, index);
  // Rotate arbitration to avoid permanently privileging low particle IDs.
  const ordered = [...all.slice(w.tick % 128), ...all.slice(0, w.tick % 128)];
  // Edge and arrival counts are kept as particles launch, matching a fresh count at every decision.
  const routes = new Map<string, Route | undefined>();
  const traffic = { ...particleTraffic(w, active), edgeLaunch };
  for (const q of ordered) {
    if (
      q.mode !== "stationed" ||
      q.cell === q.destination ||
      q.arrivesAt === w.tick
    )
      continue;
    if (q.cell === b.cell) {
      Object.assign(q, particleProfile(p));
    }
    const key = `${q.cell}>${q.destination}`;
    if (!routes.has(key))
      routes.set(
        key,
        findRoutes(w.map, p, index, q.cell, [q.destination]).get(q.destination),
      );
    const route = routes.get(key);
    if (!route || route.distance === 0) continue;
    launchParticle(w, q, route.next, traffic);
  }
}
type Traffic = ReturnType<typeof particleTraffic> & {
  edgeLaunch: Map<string, number>;
};
function launchParticle(
  w: World,
  q: Particle,
  next: number,
  { edgeLaunch, transitsOn, arriving }: Traffic,
) {
  const edge = particleEdge(q.cell, next);
  if (
    (edgeLaunch.get(edge) ?? 0) >= RULES.edgeLaunchCapacity ||
    (transitsOn.get(edge) ?? 0) >= RULES.edgeTransitCapacity ||
    (arriving.get(next) ?? 0) >= 128
  )
    return;
  edgeLaunch.set(edge, (edgeLaunch.get(edge) ?? 0) + 1);
  transitsOn.set(edge, (transitsOn.get(edge) ?? 0) + 1);
  arriving.set(q.cell, (arriving.get(q.cell) ?? 0) - 1);
  arriving.set(next, (arriving.get(next) ?? 0) + 1);
  q.from = q.cell;
  q.to = next;
  q.departedAt = w.tick;
  q.arrivesAt = w.tick + q.speed;
  q.mode = "transit";
}
