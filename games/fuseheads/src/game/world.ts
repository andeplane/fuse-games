import { getLevel, type FuseLevel as Level } from "../levels/index.js";
import { createHazards, type Hazards } from "./hazards.js";
import { PLAYER_HEIGHT, type Body } from "./playfield.js";
import { createRuler, type RulerState } from "./rulers.js";

export type Pack = "original" | "bonus";

export interface CampaignCarry {
  readonly players: readonly Pick<Player, "slot" | "lives" | "score">[];
  readonly tnt: number;
}

export interface Player extends Body {
  slot: number;
  lives: number;
  score: number;
  invincible: number;
  held: number;
  respawn: "active" | "rising" | "waiting" | "climbing";
  respawnTicks: number;
  power: number;
  powerTicks: number;
  reversed: number;
}
export interface Enemy extends Body {
  slowed?: true;
  ruler?: RulerState;
  id: number;
  type: number;
  stun: number;
  anger: number;
  hp: number;
  kicked: boolean;
  phase: number;
  variation: number;
}
export interface World {
  pack: Pack;
  levelIndex: number;
  rng: number;
  hazards: Hazards;
  tick: number;
  outcome: "playing" | "cleared" | "lost";
  players: Player[];
  enemies: Enemy[];
  nextPest: number;
  nextSpawnAt: number;
  tnt: number;
  bumps: { column: number; row: number; until: number }[];
  broken: number[];
  moved: number[];
  revealed: number[];
  pickups: {
    column: number;
    row: number;
    type: number;
    y: number;
    vy: number;
    age: number;
  }[];
  explosions: { column: number; row: number; age: number }[];
}

export const levelFor = (world: Pick<World, "pack" | "levelIndex">): Level =>
  getLevel(world.levelIndex + 1, world.pack)!;

export function spawnPlayer(
  level: Level,
  slot: number,
  old?: Pick<Player, "lives" | "score">,
): Player {
  const spawn = level.spawns[slot]!;
  return {
    slot,
    x: spawn.x + 24,
    y: spawn.y + PLAYER_HEIGHT,
    vx: 0,
    vy: 0,
    facing: slot === 0 ? 1 : -1,
    grounded: false,
    lives: old?.lives ?? 3,
    score: old?.score ?? 0,
    held: 0,
    invincible: 0,
    respawn: "active",
    respawnTicks: 0,
    power: 0,
    powerTicks: 0,
    reversed: 0,
  };
}

export function createWorld(
  levelIndex: number,
  slots: readonly number[],
  seed: number,
  previous?: CampaignCarry,
  pack: Pack = "original",
): World {
  const level = levelFor({ pack, levelIndex });
  const ruler = createRuler(level);
  return {
    pack,
    levelIndex,
    tick: 0,
    rng: seed >>> 0,
    outcome: "playing",
    hazards: createHazards(),
    players: [...slots]
      .sort((a, b) => a - b)
      .map((slot) =>
        spawnPlayer(
          level,
          slot,
          previous?.players.find((p) => p.slot === slot),
        ),
      ),
    enemies: ruler ? [ruler] : [],
    nextPest: 0,
    nextSpawnAt: level.pests[0]?.spacing ?? 0,
    tnt: previous ? Math.min(3, previous.tnt + (level.stage === 6 ? 1 : 0)) : 3,
    bumps: [],
    broken: [],
    moved: [],
    revealed: [],
    pickups: [],
    explosions: [],
  };
}
