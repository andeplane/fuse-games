import { researchAvailability } from "./catalog.js";
import { neighbors } from "./map.js";
import { powerupDraw } from "./powerups.js";
import type { Action, Command, World } from "./types.js";
import { AI_STRATEGIES, type AiStrategy } from "./types.js";
import { type Decision, type Policy, assess } from "./ai-board.js";
import { planSites } from "./ai-sites.js";
import { updatePriorities } from "./ai-priorities.js";
import { selectBuild } from "./ai-building.js";

export { AI_STRATEGIES, type AiStrategy } from "./types.js";
const openings: Record<AiStrategy, Policy> = {
  balanced: {
    research: ["growth", "excitation", "ballistics", "conduction", "resonance"],
    deposits: 5,
    harvesters: 1,
    weapon: "tower",
    profile: "heavy",
  },
  // A rush: hit harder sooner and drive straight at the rival before a
  // greedy economy pays off.
  pressure: {
    research: ["excitation", "growth", "conduction", "ballistics", "resonance"],
    deposits: 5,
    harvesters: 0,
    weapon: "tower",
    profile: "pulse",
    advance: 7,
  },
  // Greed: deposits and harvesters first, guns only once fighting starts.
  economy: {
    research: ["growth", "conduction", "excitation", "ballistics", "resonance"],
    deposits: 12,
    harvesters: 2,
    weapon: "siege",
    profile: "heavy",
    neuronsPerWeapon: 3,
  },
  // Containment: Ballistics straight after Growth so artillery arrives
  // before the rival's defences settle.
  siege: {
    research: ["growth", "ballistics", "excitation", "conduction", "resonance"],
    deposits: 7,
    harvesters: 0,
    weapon: "siege",
    profile: "heavy",
  },
  relay: {
    research: ["growth", "conduction", "resonance", "excitation", "ballistics"],
    deposits: 6,
    harvesters: 0,
    weapon: "relay",
    profile: "swift",
  },
  defensive: {
    research: ["growth", "excitation", "ballistics", "conduction", "resonance"],
    deposits: 7,
    harvesters: 0,
    weapon: "bastion",
    profile: "heavy",
  },
  // Zerg-style creep spread: claim the map fast and win by dominance, with
  // few, cheap guns. Loses to early pressure and to Spore splash.
  swarm: {
    research: ["growth", "conduction", "resonance", "excitation", "ballistics"],
    deposits: 4,
    harvesters: 1,
    weapon: "relay",
    profile: "swift",
    territory: 2,
    advance: 2,
    neuronsPerWeapon: 4,
  },
};

/**
 * A random opening for the AI in one seat, drawn from the match id so every
 * peer and every replay picks the same one, while different matches and
 * seats vary.
 */
export function randomOpening(matchId: string, slot: number): AiStrategy {
  const kinds = AI_STRATEGIES;
  return kinds[Math.floor(powerupDraw(matchId, slot, 7919) * kinds.length)]!;
}

function cancelBlocked(board: Decision, actions: Action[]) {
  const { player, world, own, playerId } = board;
  for (const job of player.queue)
    if (
      !neighbors(world.map, job.cell).some((cell) =>
        own.some((s) => s.cell === cell),
      ) ||
      world.structures.some(
        (s) => s.cell === job.cell && s.id !== job.upgradeFrom,
      ) ||
      // A rival already paid for this cell: the job can never start.
      (!job.paid &&
        world.players.some(
          (o) =>
            o.id !== playerId &&
            o.queue.some((j) => j.paid && j.cell === job.cell),
        ))
    )
      actions.push({ type: "cancelConstruction", cell: job.cell });
}
function chooseProfile(board: Decision, actions: Action[]) {
  const { artilleryThreat, policy, player } = board;
  const profile = artilleryThreat ? "heavy" : policy.profile;
  const unlocked =
    profile === "pulse" ||
    player.research.includes(profile === "heavy" ? "ballistics" : "resonance");
  if (unlocked && profile !== player.particleKind)
    actions.push({ type: "setParticleKind", kind: profile });
}
/** Stateless, public-information opponent. All decisions enter ordinary apply(). */
export function aiCommands(
  world: Readonly<World>,
  playerId: string,
  strategy: AiStrategy = "balanced",
): Command[] {
  const player = world.players.find((p) => p.id === playerId);
  if (!player?.alive || world.finished || world.tick % 20 !== 0) return [];
  const policy = openings[strategy];
  const board = assess(world, player, strategy, policy);
  if (!board) return [];
  const actions: Action[] = [];
  cancelBlocked(board, actions);
  chooseProfile(board, actions);
  const fighting = updatePriorities(board, actions);
  const research = policy.research.find(
    (kind) => !player.research.includes(kind),
  );
  if (research && researchAvailability(player, research).allowed)
    actions.push({ type: "startResearch", research });

  // One decision a second: while nothing waits unpaid, queue the next
  // structure for whichever of the builder or a sprout slot is free.
  const cancelled = new Set(
    actions.flatMap((a) => (a.type === "cancelConstruction" ? [a.cell] : [])),
  );
  if (!player.queue.some((j) => !j.paid && !cancelled.has(j.cell))) {
    const choice = selectBuild(planSites(board, fighting));
    if (choice) actions.push({ type: "queueConstruction", ...choice });
  }
  return actions.map((action, index) => ({
    playerId,
    matchId: world.matchId,
    sequence: player.sequence + index + 1,
    action,
  }));
}
