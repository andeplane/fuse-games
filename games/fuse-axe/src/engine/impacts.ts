import {
  BACK_ATTACK,
  BOSS,
  type BeastBlow,
  type Blow,
  ENEMY_BODY,
  HEAVY_HITSTOP,
  HITSTOP,
  HURT_FRICTION,
  HURT_PUSH,
  JUMP_ATTACK,
  LANE,
  SADDLE,
  SPARK_HEIGHT,
  STAB_BELOW,
  SWING_HEIGHT,
} from "./tuning.js";
import { thinks } from "./ai.js";
import { brace, breaks } from "./ogre.js";
import { shatter } from "./bonewalker.js";
import { HURTS, away, reaches } from "./mount.js";
import { isImp, kick, kickable } from "./imps.js";
import {
  flinch,
  inView,
  launch,
  spark,
  type Enemy,
  type Hero,
  type HeroState,
  type Mount,
  type World,
} from "./world.js";

/** A nudge slowing toward a stop by `HURT_FRICTION` a step. */
export const slow = (v: number): number =>
  Math.sign(v) * Math.max(0, Math.abs(v) - HURT_FRICTION) + 0;

/**
 * A riding hero's beast strikes: its tail, or its breath's flame on each of its steps, lands on every enemy a blade could
 * (never a hero) that it reaches and under its height (`HURTS`), each once a blow (`struck`), a blow that knocks down,
 * away from the beast or along its facing.
 */
export function lash(world: World, hero: Hero, mount: Mount): void {
  const hurt = HURTS[mount.state as BeastBlow];
  for (const enemy of world.enemies)
    if (
      hittable(world, enemy) &&
      !hero.struck.includes(enemy.id) &&
      enemy.z < hurt.height &&
      reaches(mount, enemy.x, enemy.y, ENEMY_BODY[enemy.kind].half)
    )
      hit(world, hero, enemy, hurt.damage, {
        heavy: true,
        dir: away(mount, enemy.x),
      });
}

/**
 * An enemy a blade can land on: on its feet (thinking or reeling), a bonewalker's bone pile, or walking, leaping or
 * riding in once its whole body is on screen; a sack imp as `kickable` says. A bonewalker clawing out of its grave is not,
 * nor Vorhal roaring.
 */
export const hittable = (world: World, enemy: Enemy): boolean =>
  isImp(enemy)
    ? kickable(world, enemy)
    : (thinks(enemy) && enemy.state !== "roar") ||
      enemy.state === "hurt" ||
      enemy.state === "pile" ||
      ((enemy.state === "enter" ||
        enemy.state === "leap" ||
        enemy.state === "ride") &&
        inView(world, enemy));

/** The blows that knock down whatever they land on: the finisher, the dash, the back attack and the jump attack. */
const KNOCKS: readonly HeroState[] = [
  "attack3",
  "dash",
  "backattack",
  "jumpattack",
];
/** Which way along the road a hero's blade lands: behind it in the back attack, in front otherwise. */
const aim = (hero: Hero): 1 | -1 =>
  hero.state === "backattack" ? (hero.facing > 0 ? -1 : 1) : hero.facing;

/**
 * The blade's window: it reaches `reach` from the hero's centre the way it aims (`aim`), sweeps `SWING_HEIGHT` up
 * from its feet (the jump attack's stab `STAB_BELOW` under them too) and lands only in the depth lane. Every hittable
 * enemy whose body overlaps it takes the hit, each at most once a swing, a dash or a jump; heroes are never in its way.
 */
export function strike(world: World, hero: Hero, blade: Blow): void {
  const below = hero.state === "jumpattack" ? STAB_BELOW : 0;
  for (const enemy of world.enemies) {
    const ahead = (enemy.x - hero.x) * aim(hero),
      { half, height } = ENEMY_BODY[enemy.kind];
    if (
      hittable(world, enemy) &&
      !hero.struck.includes(enemy.id) &&
      ahead + half >= 0 &&
      ahead - half <= blade.reach &&
      Math.abs(enemy.y - hero.y) <= LANE &&
      enemy.z < hero.z + SWING_HEIGHT &&
      hero.z - below < enemy.z + height
    )
      hit(world, hero, enemy, blade.damage);
  }
}

/**
 * A hit: the damage, then hitstun and a nudge away from the hero, which breaks off the enemy's swing, or, from a blow
 * that knocks down (`KNOCKS`), at no hp left or in the air (a lancer's leap), a knockdown that launches the enemy up
 * and away and frees its place by the hero it was going for (and knocks a rider off its beast). Attacker and target
 * both hold still for the hit-stop. A sack imp is kicked (`kick`) instead, and the hero's tallies are left alone. A
 * boss's super armour (an ogre's, the lancer captain's) takes the blow (`brace`) unless it breaks (`breaks`), and a
 * rider's saddle any but a knockdown (`flinch`): the captain's saddle takes any that does not break his poise, and only
 * a heavy one breaks off his drake's blow. A beast's blow (`lash`) is `heavy` and lands away from the beast or along its
 * facing (`dir`). A bonewalker's bone pile is shattered (`shatter`).
 */
function hit(
  world: World,
  hero: Hero,
  enemy: Enemy,
  damage: number,
  { heavy, dir }: { heavy: boolean; dir: 1 | -1 } = {
    heavy: KNOCKS.includes(hero.state),
    dir: aim(hero),
  },
): void {
  const taken = Math.min(damage, enemy.hp),
    armoured = BOSS[enemy.kind],
    knocked = knocksDown(world, enemy, taken, heavy),
    until = world.step + (knocked ? HEAVY_HITSTOP : HITSTOP);
  // In id order, the one way the checkpoint spells it: an enemy that gets up or is nudged into reach later in the
  // window can have a lower id than one already hit.
  hero.struck = [...hero.struck, enemy.id].sort((a, b) => a - b);
  hero.stopUntil = Math.max(hero.stopUntil, until);
  if (isImp(enemy)) return kick(world, enemy, dir, heavy);
  if (enemy.state === "pile") return shatter(world, enemy, hero);
  enemy.hp -= taken;
  hero.damage += taken;
  if (knocked) {
    launch(world, enemy, dir);
    hero.knockdowns++;
  } else if (enemy.state === "ride") {
    saddleHit(world, enemy, { armoured, taken, heavy, dir, until });
  } else if (armoured) brace(world, enemy, taken, heavy, dir);
  else {
    enemy.stopUntil = until;
    enemy.facing = dir > 0 ? -1 : 1;
    // Not `setState`, which ignores a change to the state the enemy is already in: a hit on a reeling enemy restarts
    // its hitstun.
    enemy.state = "hurt";
    enemy.timer = enemy.vz = 0;
    enemy.vx = dir * HURT_PUSH;
  }
  spark(
    world,
    enemy.hp === 0 ? "ko" : heavy ? "heavy" : "hit",
    enemy.x - dir * ENEMY_BODY[enemy.kind].half,
    enemy.y,
    enemy.z + SPARK_HEIGHT + (enemy.state === "ride" ? SADDLE : 0),
  );
}

function saddleHit(
  world: World,
  enemy: Enemy,
  {
    armoured,
    taken,
    heavy,
    dir,
    until,
  }: {
    armoured: boolean;
    taken: number;
    heavy: boolean;
    dir: 1 | -1;
    until: number;
  },
) {
  // The captain's armour takes a light blow as an ogre's does; a heavy one holds him and breaks off his drake's.
  if (armoured) brace(world, enemy, taken, heavy, dir);
  if (!armoured || heavy) {
    enemy.stopUntil = until;
    flinch(world, enemy);
  }
}

function knocksDown(world: World, enemy: Enemy, taken: number, heavy: boolean) {
  return BOSS[enemy.kind]
    ? breaks(world, enemy, taken, heavy)
    : heavy || ((enemy.hp === taken || enemy.z > 0) && !isImp(enemy));
}

/**
 * The moves' blades, once the hero has moved: the back attack's behind it while it is out, and the jump attack's stab
 * from its wind-up until the hero lands.
 */
export function moveStrike(world: World, hero: Hero): void {
  if (hero.state === "backattack") {
    const back = BACK_ATTACK[hero.kind];
    if (hero.timer >= back.startup && hero.timer < back.startup + back.active)
      strike(world, hero, back);
  } else if (hero.state === "jumpattack") {
    const stab = JUMP_ATTACK[hero.kind];
    if (hero.timer >= stab.startup) strike(world, hero, stab);
  }
}
