/**
 * Bots. A bot is a pure function of (round state, slot): it reads what a player could see, keeps its memory in the
 * state (`BotMind`), and returns the same `Input` a person's controller would. It gets no privileged physics. The
 * levels differ in reaction delay (how often a bot re-decides and re-reads its target's position), aim error, flap
 * precision, blunders and decision quality, never in what the rules let them do.
 */
import { NEUTRAL, heightOf } from "./motion.js";
import { chance, randInt } from "./rng.js";
import { UNIT } from "./tuning.js";
import type { BotLevel, BotMind, Input, Round, Unit } from "./types.js";
import { centreY, isQueenSlot } from "./units.js";
import { steerWorker } from "./bot-walk.js";
import { decideWorker } from "./bot-worker.js";
import { decideFlyer, steerFlyer } from "./bot-flyer.js";

export interface LevelRules {
  /** Steps between decisions: the reaction delay. A bot steers at where its target was when it last looked. */
  think: number;
  /** Largest error, in pixels, on the point a bot aims for. */
  aimError: number;
  /**
   * Fewest steps between two flaps, and the random extra on top: flap precision. No level presses faster than a
   * person comfortably can: 6 a second on hard, 5 on medium, 4 on easy.
   */
  flapMin: number;
  flapJitter: number;
  /** Chance, in percent per decision, of freezing for `idleSteps`. */
  blunder: number;
  idleSteps: number;
  /** How far, in pixels, a bot notices a threat. */
  awareness: number;
  /** Chance, in percent, that a decision is the considered one rather than "charge the nearest enemy". */
  smart: number;
  /** Steps of the target's motion a hunter leads by. */
  lead: number;
  /** How far, in pixels, a Worker starts running from a military unit; 0 never runs. */
  flee: number;
  /** Chance, in percent, that a team's first Worker plans to become a Warrior, and its second to ride the snail. */
  soldier: number;
  rider: number;
  /** Chance, in percent per step, that a flyer takes an opening to attack or dive that it sees. */
  swing: number;
  /** Chance, in percent per step, that a flyer meets a sword coming at it with its own. */
  parry: number;
  /**
   * How far along its track toward the enemy's goal the snail must be, in thousandths, before a free Worker rides it
   * back; 0 never does.
   */
  contest: number;
  /** A Queen who has lost no egg goes for an enemy Queen that cannot answer. */
  duel: boolean;
  /** Filled holes in the enemy hive from which flyers hunt berry carriers first, and from which a Queen presses. */
  carriers: number;
  press: number;
  /** Filled holes in the enemy hive from which a team without a Warrior turns its next berry into one. */
  muster: number;
}

export const BOT_LEVEL_ORDER: readonly BotLevel[] = ["easy", "medium", "hard"];
export const BOT_LEVELS: Readonly<Record<BotLevel, LevelRules>> = {
  easy: {
    think: 38,
    aimError: 14,
    flapMin: 15,
    flapJitter: 5,
    blunder: 14,
    idleSteps: 45,
    awareness: 20,
    smart: 65,
    lead: 0,
    flee: 0,
    soldier: 50,
    rider: 40,
    swing: 8,
    parry: 0,
    contest: 0,
    duel: false,
    carriers: 99,
    press: 99,
    muster: 99,
  },
  medium: {
    think: 16,
    aimError: 6,
    flapMin: 12,
    flapJitter: 3,
    blunder: 3,
    idleSteps: 24,
    awareness: 36,
    smart: 75,
    lead: 4,
    flee: 70,
    soldier: 50,
    rider: 35,
    swing: 30,
    parry: 10,
    contest: 300,
    duel: true,
    carriers: 4,
    press: 8,
    muster: 99,
  },
  hard: {
    think: 6,
    aimError: 2,
    flapMin: 10,
    flapJitter: 0,
    blunder: 0,
    idleSteps: 0,
    awareness: 50,
    smart: 96,
    lead: 8,
    flee: 70,
    soldier: 60,
    rider: 15,
    swing: 100,
    parry: 90,
    contest: 200,
    duel: true,
    carriers: 4,
    press: 8,
    muster: 10,
  },
};

const FLYER_GOALS: readonly BotMind["goal"][] = [
  "hunt",
  "claim",
  "evade",
  "guard",
];

const levelOf = (state: Round, unit: Unit): LevelRules =>
  BOT_LEVELS[state.teamLevels[unit.team] ?? state.botLevel];

/** A fresh mind for `slot`, with this round's plan drawn from the round's own random stream. */
export function newMind(state: Round, slot: number): BotMind {
  const level = BOT_LEVELS[state.teamLevels[slot % 2] ?? state.botLevel];
  const first = slot === 2 || slot === 3;
  return {
    think: 1 + randInt(state, 8),
    goal: "idle",
    target: -1,
    tx: 0,
    ty: 0,
    node: -1,
    edge: -1,
    edgeStep: 0,
    flapWait: 0,
    idle: 0,
    dive: false,
    strike: 0,
    plunge: 0,
    // 1 to 2 units, times 0.5 to 1.
    noise: Math.trunc(
      ((UNIT + randInt(state, UNIT)) * (50 + randInt(state, 51))) / 100,
    ),
    soldier: !isQueenSlot(slot) && first && chance(state, level.soldier),
    rider: !isQueenSlot(slot) && !first && chance(state, level.rider),
  };
}

/** The controls bot `slot` holds this step. Advances its memory and the round's random stream. */
export function botInput(state: Round, slot: number): Input {
  const unit = state.units[slot]!,
    mind = state.bots[slot]!;
  if (unit.dead) {
    mind.edge = -1;
    mind.edgeStep = 0;
    mind.goal = "idle";
    mind.think = 1;
    return NEUTRAL;
  }
  // A tutorial room's bots hold nothing, and draw nothing from the round's random stream.
  if (state.passive) return NEUTRAL;
  const level = levelOf(state, unit);
  if (mind.idle > 0) {
    mind.idle -= 1;
    return NEUTRAL;
  }
  mind.think -= 1;
  if (mind.think <= 0) {
    mind.think = level.think + randInt(state, 3);
    if (chance(state, level.blunder)) {
      mind.idle = level.idleSteps;
      return NEUTRAL;
    }
    if (unit.kind === "worker") decideWorker(state, unit, mind, level);
    else decideFlyer(state, unit, mind, level);
  }
  if (unit.kind === "worker") return steerWorker(state, unit, mind);
  // A Worker that just left a gate still has a Worker's plan in mind until its next decision.
  if (!FLYER_GOALS.includes(mind.goal)) {
    mind.tx = unit.x;
    mind.ty = centreY(unit) - heightOf(unit.kind);
  }
  return steerFlyer(state, unit, mind, level);
}
