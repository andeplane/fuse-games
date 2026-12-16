import {
  DOMINANCE_LEAD,
  dominanceCells,
  territoryCounts,
} from "./territory.js";
import { brainIndex } from "./routes.js";
import {
  CONSTRUCTIONS,
  constructionSiteRequirements,
  researchPrerequisites,
  isBuildKind,
} from "./catalog.js";
import { RULES, type Player, type Structure, type World } from "./types.ts";
import { hp } from "./network.js";
import { integer, record, validateSetup } from "./setup.js";
import { checkPlayers } from "./checkpoint-players.js";
import {
  checkParticles,
  checkPowerups,
  checkConnectivity,
} from "./checkpoint-network.js";
import { checkOutcomes, checkTimeline } from "./checkpoint-history.js";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, v]) => [key, canonical(v)]),
    );
  return value;
}
export function encodeState(world: World): string {
  return JSON.stringify(canonical(world));
}
export function hashState(world: World): string {
  let hash = 2166136261;
  const text = encodeState({ ...world, outcomes: [] });
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
export function decodeState(raw: unknown): World {
  if (typeof raw !== "string" || raw.length > 4_000_000)
    throw new Error("checkpoint: invalid size");
  const w: World = JSON.parse(raw);
  checkFormat(w);
  validateSetup(
    w.map,
    w.settings,
    w.players.map((p) => ({ id: p.id, slot: p.slot })),
  );
  checkMetadata(w);
  const owners = new Map(w.players.map((p) => [p.id, p])),
    ids = new Set<number>();
  checkOutcomes(w, owners);
  const structures = indexStructures(w, owners, ids);
  const brains = brainIndex(w.structures);
  checkPlayers(w, structures, brains);
  checkPrerequisites(w, owners);
  checkParticles(w, owners, structures, ids);
  checkPowerups(w, ids);
  if ([...ids].some((id) => id >= w.nextEntityId))
    throw new Error("checkpoint: invalid identity counter");
  checkConnectivity(w, structures, brains);
  checkOutcome(w);
  checkTimeline(w, owners);
  return structuredClone(w);
}
function checkFormat(w: World) {
  if (
    !record(w) ||
    w.formatVersion !== 1 ||
    w.rulesVersion !== RULES.version ||
    !integer(w.tick) ||
    !Array.isArray(w.players) ||
    !Array.isArray(w.structures) ||
    !Array.isArray(w.particles) ||
    !record(w.settings) ||
    w.structures.length > 4096 ||
    w.particles.length > RULES.particleCount * RULES.maxPlayers
  )
    throw new Error("checkpoint: unsupported or malformed");
}
function checkMetadata(w: World) {
  if (
    typeof w.matchId !== "string" ||
    w.matchId.length > 128 ||
    w.matchId !== (w.settings.matchId ?? "sandbox") ||
    !integer(w.nextEntityId, 1) ||
    typeof w.finished !== "boolean" ||
    !Array.isArray(w.outcomes) ||
    w.outcomes.length > 2048
  )
    throw new Error("checkpoint: invalid world");
  if (w.players.some((p, i) => i > 0 && w.players[i - 1]!.id >= p.id))
    throw new Error("checkpoint: players out of order");
}
function indexStructures(
  w: World,
  owners: ReadonlyMap<string, Player>,
  ids: Set<number>,
) {
  const structures = new Map<number, Structure>();
  for (const s of w.structures) {
    if (
      !record(s) ||
      !owners.has(s.ownerId) ||
      !integer(s.id, 1) ||
      ids.has(s.id) ||
      !integer(s.cell, 0, w.map.cells.length - 1) ||
      w.map.cells[s.cell]?.terrain !== "open" ||
      structures.has(s.cell) ||
      (s.kind !== "brain" && !isBuildKind(s.kind)) ||
      !integer(s.hp, 1, hp(s.kind)) ||
      typeof s.connected !== "boolean" ||
      (s.firingCursor !== undefined && !integer(s.firingCursor))
    )
      throw new Error("checkpoint: invalid structure");
    ids.add(s.id);
    structures.set(s.cell, s);
  }
  return structures;
}
function checkPrerequisites(w: World, owners: ReadonlyMap<string, Player>) {
  for (const s of w.structures) {
    const owner = owners.get(s.ownerId)!;
    if (
      s.kind !== "brain" &&
      (researchPrerequisites(owner, CONSTRUCTIONS[s.kind].requires).length ||
        constructionSiteRequirements(w, s.kind, s.cell).length)
    )
      throw new Error("checkpoint: structure requires research");
  }
}
function checkTerritory(w: World, alive: Player[]) {
  // Territory and the dominance clock come from the network. A match still
  // in play cannot claim more than its structures claim, nor run a clock
  // without the dominant share and lead (an ended match may be a tick stale).
  if (!w.finished) {
    const counts = territoryCounts(w);
    const needed = dominanceCells(w);
    for (const p of alive) {
      const rival = Math.max(
        0,
        ...alive.filter((q) => q !== p).map((q) => q.territory),
      );
      if (
        p.territory > (counts.get(p.id) ?? 0) ||
        (p.dominanceSince !== null &&
          (w.players.length < 2 ||
            p.territory < needed ||
            p.territory < rival * DOMINANCE_LEAD))
      )
        throw new Error("checkpoint: invalid territory");
    }
  }
}
function checkOutcome(w: World) {
  const alive = w.players.filter((p) => p.alive);
  const eliminated = w.players.length > 1 && alive.length <= 1;
  checkTerritory(w, alive);
  if (
    !["elimination", "dominance", null].includes(w.victory) ||
    (!w.finished && (w.winnerId !== null || w.victory !== null)) ||
    (w.winnerId !== null && !alive.some((p) => p.id === w.winnerId)) ||
    !matchesVictory(w, alive, eliminated)
  )
    throw new Error("checkpoint: invalid outcome");
}
function matchesVictory(w: World, alive: Player[], eliminated: boolean) {
  if (w.victory === "dominance")
    return w.finished && w.winnerId !== null && !eliminated;
  if (w.finished !== eliminated) return false;
  if (w.finished && w.winnerId !== (alive[0]?.id ?? null)) return false;
  return (w.victory === "elimination") === (w.finished && w.winnerId !== null);
}
