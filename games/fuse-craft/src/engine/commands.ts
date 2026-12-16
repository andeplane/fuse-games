import {
  RESEARCH,
  PARTICLES,
  canAttack,
  isParticleKind,
  researchPrerequisites,
  constructionQueueAvailability,
  constructionUpgradeSource,
  isSprout,
  researchAvailability,
  isBuildKind,
  isResearchKind,
} from "./catalog.js";
import { type Action, type Command, type Player, type World } from "./types.ts";
import { structure, emit } from "./network.js";
import { integer } from "./setup.js";
import { constructionPlan } from "./construction.js";

export function isAction(raw: unknown): raw is Action {
  const a = raw as Action;
  if (!a || typeof a !== "object") return false;
  const keys: Record<Action["type"], string[]> = {
    setParticleKind: ["type", "kind"],
    setAutoExpand: ["type", "enabled"],
    queueConstruction: ["type", "cell", "kind"],
    cancelConstruction: ["type", "cell"],
    setPriority: ["type", "cell", "weight"],
    startResearch: ["type", "research"],
    cancelResearch: ["type"],
  };
  if (
    !Object.hasOwn(keys, a.type) ||
    Object.keys(a).some((k) => !keys[a.type].includes(k))
  )
    return false;
  switch (a.type) {
    case "setParticleKind":
      return isParticleKind(a.kind);
    case "setAutoExpand":
      return typeof a.enabled === "boolean";
    case "queueConstruction":
      return integer(a.cell) && isBuildKind(a.kind);
    case "cancelConstruction":
      return integer(a.cell);
    case "setPriority":
      return integer(a.cell) && integer(a.weight, 0, 3);
    case "startResearch":
      return isResearchKind(a.research);
    case "cancelResearch":
      return true;
    default:
      return false;
  }
}
export function apply(w: World, c: Command) {
  const p = w.players.find((p) => p.id === c.playerId);
  if (!p) return;
  const reject = (reason: string) => emit(w, p, "rejected", { reason });
  if (
    !integer(c.sequence) ||
    !isAction(c.action) ||
    (c.matchId !== undefined && c.matchId !== w.matchId)
  ) {
    reject("invalid command");
    return;
  }
  if (c.sequence <= p.sequence) return;
  p.sequence = c.sequence;
  if (!p.alive) {
    reject("player eliminated");
    return;
  }
  applyAction(w, p, c.action, reject);
}
type Reject = (reason: string) => void;
function applyAction(w: World, p: Player, a: Action, reject: Reject) {
  switch (a.type) {
    case "cancelConstruction":
      return cancelConstruction(p, a.cell, reject);
    case "setPriority":
      return setPriority(w, p, a, reject);
    case "setAutoExpand":
      p.autoExpand = a.enabled;

      return;
    case "queueConstruction": {
      if (!constructionQueueAvailability(w, p, a.kind, a.cell).allowed) {
        reject("invalid construction cell or full queue");
        return;
      }
      const upgrade = constructionUpgradeSource(w, p, a.kind, a.cell);
      p.queue.push(constructionPlan(a.kind, a.cell, upgrade?.id));
      emit(w, p, "queued", { cell: a.cell });

      return;
    }
    case "setParticleKind":
      if (researchPrerequisites(p, PARTICLES[a.kind].requires).length) {
        reject("particle profile unavailable");
        return;
      }
      p.particleKind = a.kind;

      return;
    case "startResearch": {
      if (!researchAvailability(p, a.research).allowed) {
        reject("research unavailable");
        return;
      }
      const definition = RESEARCH[a.research];
      p.insight -= definition.cost;
      p.researchJob = {
        kind: a.research,
        completesAt:
          w.tick + (w.settings.instantResearch ? 0 : definition.duration),
      };
      emit(w, p, "researchStarted", {
        amount: definition.cost,
        resource: "insight",
      });

      return;
    }
    case "cancelResearch":
      p.researchJob = null;
      return;
  }
}

function cancelConstruction(p: Player, cell: number, reject: Reject) {
  const i = p.queue.findIndex((j) => j.cell === cell);
  if (i < 0) {
    reject("no owned construction");
    return;
  }
  const j = p.queue[i]!;
  p.queue.splice(i, 1);
  // Delivered work is spent; queued ghosts cost nothing. Only the builder's
  // own job sends it home: sprouts never use it, and a recovering builder
  // keeps its penalty.
  if (j.paid && !isSprout(j) && p.worker.mode !== "recovering")
    p.worker.mode = "returning";
}
function setPriority(
  w: World,
  p: Player,
  a: Extract<Action, { type: "setPriority" }>,
  reject: Reject,
) {
  // Clearing an old destination must remain possible after its destruction.
  if (a.weight === 0) {
    delete p.priorities[String(a.cell)];
    return;
  }
  const s = structure(w, a.cell);
  if (
    !s ||
    s.ownerId !== p.id ||
    !canAttack(s.kind) ||
    (!Object.hasOwn(p.priorities, String(a.cell)) &&
      Object.keys(p.priorities).length >= 8)
  ) {
    reject("invalid priority destination");
    return;
  }
  p.priorities[String(a.cell)] = a.weight;
}
