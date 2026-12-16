import { powerupPhase } from "./powerups.js";
import { territoryPhase } from "./territory.js";
import { recordTimeline } from "./timeline.js";
import { brainIndex, cellIndex, connectedStructures } from "./routes.js";
import { depositContribution } from "./catalog.js";
import { RULES, type Command, type Player, type World } from "./types.ts";
import { structure, emit } from "./network.js";
import { apply } from "./commands.js";
import { constructionPhase } from "./construction.js";
import { particles } from "./particle-flow.js";
import { combat } from "./combat.js";

export * from "./types.ts";
export { loadMap, neighbors } from "./map.ts";
export * from "./powerups.js";
export * from "./territory.js";
export * from "./timeline.js";
export { SPROUT, isSprout, sproutSlots } from "./catalog.js";
export { createMatch } from "./setup.js";
export { isAction } from "./commands.js";
export { claimPrecedence } from "./construction.js";
export { encodeState, decodeState, hashState } from "./checkpoint.js";
function connectivity(w: World) {
  const connected = connectedStructures(
    w,
    cellIndex(w),
    brainIndex(w.structures),
  );
  for (const structure of w.structures)
    structure.connected = connected.has(structure);
}
function economy(w: World, p: Player) {
  const initialBiomass = p.biomass,
    initialInsight = p.insight;
  const add = (kind: "biomass" | "insight", amount: number) => {
    const actual = Math.min(amount, RULES.bankCap - p[kind]);
    p[kind] += actual;
    p.statistics[kind === "biomass" ? "biomassEarned" : "insightEarned"] +=
      actual;
  };
  add("biomass", 50);
  add("insight", 25);
  w.map.cells.forEach((cell, index) => {
    if (cell.terrain !== "deposit") return;
    const n = depositContribution(w, p.id, index);
    const numerator =
      (p.miningRemainders[index] ?? 0) +
      (cell.resourceKind === "biomass" ? 6000 : 3000) * n;
    add(cell.resourceKind, Math.floor(numerator / 120));
    p.miningRemainders[index] = numerator % 120;
  });
  if (p.researchJob && p.researchJob.completesAt <= w.tick) {
    p.research.push(p.researchJob.kind);
    emit(w, p, "researched", { reason: p.researchJob.kind });
    p.researchJob = null;
  }
  emit(w, p, "income", {
    resource: "biomass",
    amount: p.biomass - initialBiomass,
  });
  emit(w, p, "income", {
    resource: "insight",
    amount: p.insight - initialInsight,
  });
}
function clearLostPriorities(w: World) {
  for (const p of w.players)
    for (const cell of Object.keys(p.priorities))
      if (structure(w, Number(cell))?.ownerId !== p.id)
        delete p.priorities[cell];
}
function checkDominance(w: World) {
  if (w.finished) return;
  const dominant = territoryPhase(w, (id, type) =>
    emit(
      w,
      w.players.find((p) => p.id === id)!,
      type,
    ),
  );
  if (dominant) {
    w.finished = true;
    w.winnerId = dominant;
    w.victory = "dominance";
  }
}
export function step(state: World, commands: readonly Command[] = []): World {
  if (commands.length > 256) throw new Error("too many commands in one tick");
  const w = structuredClone(state);
  w.outcomes = [];
  if (w.finished) return w;
  w.tick++;
  connectivity(w);
  for (const c of [...commands].sort((a, b) =>
    a.playerId < b.playerId
      ? -1
      : a.playerId > b.playerId
        ? 1
        : a.sequence - b.sequence,
  ))
    apply(w, c);
  for (const p of w.players) if (p.alive) economy(w, p);
  // Damage resolves before completion, so a killed site cannot become a healthy building.
  combat(w);
  connectivity(w);
  clearLostPriorities(w);
  constructionPhase(w);
  connectivity(w);
  powerupPhase(w);
  checkDominance(w);
  const launches = new Map<string, number>();
  const particleIndex = cellIndex(w);
  for (const p of w.players)
    if (p.alive) particles(w, p, particleIndex, launches);
  recordTimeline(w, w.outcomes);
  return w;
}
export function observe(world: World): Readonly<World> {
  return structuredClone(world);
}
