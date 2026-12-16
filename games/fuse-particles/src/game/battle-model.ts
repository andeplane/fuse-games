export const MAPS = [
  "random",
  "maze",
  "hourglass",
  "lanes",
  "islands",
  "rooms",
  "fortress",
] as const;
export type MapId = (typeof MAPS)[number];
export const UPGRADES = [
  "health",
  "attack",
  "radius",
  "spawnRate",
  "speed",
  "maxParticles",
  "defense",
  "interestRate",
] as const;
export type UpgradeId = (typeof UPGRADES)[number];
export type TowerKind = "laser" | "weakness";
export const PATHS = [
  "territory_income",
  "territory_income_rate",
  "tower_regen",
  "tower_range",
  "laser_bounce",
  "laser_overcharge",
  "weakness_slow",
  "weakness_stun",
] as const;
export type ResearchPath = (typeof PATHS)[number];
export type BattleAction =
  | { type: "upgrade"; upgrade: UpgradeId }
  | { type: "research"; tower: TowerKind }
  | { type: "build"; tower: TowerKind; site: number }
  | { type: "tower"; site: number }
  | { type: "path"; path: ResearchPath }
  | { type: "nuke" };
export type Levels = Record<UpgradeId, number>;
export interface Point {
  x: number;
  y: number;
}
export interface Job {
  action: BattleAction;
  ready: number;
}
export interface Core extends Point {
  hp: number;
  gold: number;
  kills: number;
  bot: boolean;
  upgrades: Levels;
  research: Record<TowerKind | "nuke", boolean>;
  paths: Record<ResearchPath, number>;
  jobs: Job[];
  nukeReadyTick: number;
  spawnCredit: number;
  produced: number;
  towerKills: number;
  damage: number;
  recentKills: number[];
  lastKills: number;
}
export interface Particle extends Point {
  owner: number;
  target: number;
  id: number;
  born: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  hp: number;
  maxHp: number;
  attack: number;
  stunnedUntil: number;
}
export interface Tower {
  site: number;
  owner: number;
  kind: TowerKind;
  hp: number;
  level: number;
  nextShot: number;
  shots: number;
}
export interface BattlePlayerSample {
  army: number;
  power: number;
  kpm: number;
  hp: number;
  gold: number;
  produced: number;
  totalUpgrades: number;
  capPressure: number;
  dps: number;
  frontline: number | null;
  towers: number;
  towerKills: number;
  territory: number;
  upgrades: Levels;
}
export interface BattleSample {
  timeSec: number;
  players: BattlePlayerSample[];
}
export interface BattleState {
  tick: number;
  rng: number;
  nextId: number;
  map: MapId;
  cols: number;
  rows: number;
  walls: boolean[];
  ownership: number[];
  cores: Core[];
  particles: Particle[];
  towers: Tower[];
  sites: Point[];
  winner: number | null;
  samples: BattleSample[];
  affinities: number[][];
}
export const TICKS_PER_SECOND = 20;
export const CORE_HP = 1000;
export const CORE_RADIUS = 2.5;
export const DUEL_BASE_WIDTH = 4;
export const BATTLE_TIMEOUT_TICKS = 20 * 60 * 12;
export const PIXELS = 32;
export const CAP = 2000;
export const DT = 1 / TICKS_PER_SECOND;
export const upgradeMax: Levels = {
  health: 50,
  attack: 50,
  radius: 7,
  spawnRate: 50,
  speed: 50,
  maxParticles: 50,
  defense: 28,
  interestRate: 20,
};
export const pathSpecs: Record<ResearchPath, [number, number, number]> = {
  territory_income: [150, 30, 1],
  territory_income_rate: [100, 15, 5],
  tower_regen: [100, 10, 5],
  tower_range: [80, 10, 5],
  laser_bounce: [130, 15, 5],
  laser_overcharge: [120, 12, 5],
  weakness_slow: [100, 10, 5],
  weakness_stun: [150, 20, 5],
};

export const q = (v: number) => Math.round(v * 1e6) / 1e6;

export function random(s: BattleState): number {
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}

export function earn(c: Core, amount: number) {
  c.gold += amount;
  c.produced += amount;
}

export function battleOutcome(state: BattleState): number | null {
  const living = state.cores.flatMap((core, index) =>
    core.hp > 0 ? [index] : [],
  );
  if (living.length < 2 && state.cores.length > 1) return living[0] ?? -1;
  if (state.tick < BATTLE_TIMEOUT_TICKS) return null;
  const best = Math.max(...state.cores.map((core) => core.hp));
  const tied = state.cores.flatMap((core, index) =>
    core.hp === best ? [index] : [],
  );
  return tied.length === 1 ? tied[0]! : -1;
}
