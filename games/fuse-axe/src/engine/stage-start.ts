import {
  CAPACITY,
  HERO_HP,
  HERO_KINDS,
  IMP_POTS,
  LIVES,
  MAX_POTS,
  enemyMaxHp,
  fighterOf,
  type EnemyKind,
  type Tier,
} from "./tuning.js";
import { px } from "./coordinates.js";
import { clamp } from "./math.js";
import { STAGES, planOf } from "./stages.js";
import type { Enemy, Hero, HeroEntry, World } from "./world.js";

/** Where each seat's hero starts, in pixels: spread across the left of the screen and the depth of the floor. */
export const SPAWNS: readonly (readonly [number, number])[] = [
  [64, 138],
  [48, 116],
  [48, 160],
  [32, 127],
  [32, 149],
];
/** Where each seat's hero sits at camp, in pixels: round the fire in the middle of the clearing. */
export const CAMP_SPAWNS: readonly (readonly [number, number])[] = [
  [128, 136],
  [196, 136],
  [112, 158],
  [212, 158],
  [160, 166],
];

const whole = (value: number, low: number, high: number) =>
  Number.isInteger(value) && value >= low && value <= high;

/**
 * Stage `stage` (1 if not given) setting out, or with `camp` the camp after it, its heroes at their seats' spawns
 * (`SPAWNS`, at camp `CAMP_SPAWNS`), each with every life, full health and no pots or with what it carries from the
 * stage or camp before. Throws on a bad or repeated seat, an unknown kind, a stage `STAGES` lacks or a carry the
 * checkpoint would refuse (no life or hit point, more than the kind's health, or more pots than it holds).
 */
export function createWorld(options: {
  seed: number;
  heroes: readonly HeroEntry[];
  stage?: number;
  camp?: boolean;
}): World {
  const camp = options.camp ?? false;
  const stage = options.stage ?? 1;
  if (!whole(stage, 1, STAGES.length))
    throw new RangeError(`fuse-axe: no stage ${stage}`);
  const entries = [...options.heroes].sort((a, b) => a.seat - b.seat);
  entries.forEach((entry, index) => {
    if (
      !whole(entry.seat, 0, CAPACITY - 1) ||
      entries[index - 1]?.seat === entry.seat
    )
      throw new RangeError(`fuse-axe: bad or repeated seat ${entry.seat}`);
    if (!HERO_KINDS.includes(entry.kind))
      throw new RangeError(`fuse-axe: unknown hero kind ${entry.kind}`);
    const carry = entry.carry;
    if (
      carry &&
      (!whole(carry.lives, 1, LIVES) ||
        !whole(carry.pots, 0, MAX_POTS[entry.kind]) ||
        !whole(carry.hp, 1, HERO_HP[entry.kind]))
    )
      throw new RangeError(
        `fuse-axe: a ${entry.kind} carrying ${carry.lives} lives, ${carry.pots} pots and ${carry.hp} hp`,
      );
  });
  const heroes = entries.map((entry, index): Hero => {
    const [x, y] = (camp ? CAMP_SPAWNS : SPAWNS)[entry.seat]!;
    return {
      id: index + 1,
      seat: entry.seat,
      kind: entry.kind,
      x: px(x),
      y: px(y),
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      facing: 1,
      state: "idle",
      timer: 0,
      held: 0,
      attackBuf: 0,
      jumpBuf: 0,
      stopUntil: 0,
      struck: [],
      damage: 0,
      knockdowns: 0,
      hp: entry.carry?.hp ?? HERO_HP[entry.kind],
      lives: entry.carry?.lives ?? LIVES,
      invulnUntil: 0,
      stagger: 0,
      staggerUntil: 0,
      tap: 0,
      tapUntil: 0,
      runBuf: 0,
      throws: 0,
      pots: entry.carry?.pots ?? 0,
      magicBuf: 0,
      casts: 0,
      magicDamage: 0,
    };
  });
  return {
    seed: options.seed >>> 0,
    step: 0,
    rng: (options.seed ^ 0x5bd1e995) >>> 0,
    nextId: heroes.length + 1,
    camX: 0,
    heroes,
    enemies: [],
    fx: [],
    wave: 0,
    locked: false,
    waveStep: 0,
    spawned: 0,
    goUntil: 0,
    items: [],
    impsSent: 0,
    spells: [],
    stage,
    mounts: [],
    camp,
    sigils: [],
  };
}

/**
 * A new enemy at full hit points for its tier and the party, with the world's next id, facing `facing`: a sack imp
 * scurrying that way with a full sack (`IMP_POTS`). The caller adds it to the world's enemies (which keeps them in id
 * order) and checks `ENEMY_MAX`.
 */
export function newEnemy(
  world: World,
  kind: EnemyKind,
  tier: Tier,
  x: number,
  y: number,
  facing: 1 | -1,
): Enemy {
  const imp = kind === "imp";
  return {
    id: world.nextId++,
    kind,
    x,
    y,
    z: 0,
    vx: 0,
    vz: 0,
    facing,
    hp: enemyMaxHp(kind, tier, world.heroes.length),
    state: imp ? "walk" : "idle",
    timer: 0,
    stopUntil: 0,
    tier,
    // On the road, as every goal is: one appearing beyond the stage's end has its own set as it walks in.
    goal: clamp(x, 0, planOf(world).length),
    goalY: y,
    target: 0,
    thinkAt: world.step + fighterOf(kind, tier, false).think,
    holder: 0,
    pots: imp ? IMP_POTS : 0,
    poise: 0,
    flashUntil: 0,
    enraged: false,
    remounted: false,
    reassembled: false,
  };
}
