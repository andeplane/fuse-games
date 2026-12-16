import { ENEMY_MAX, ENTER_OUT, GO_STEPS } from "./tuning.js";
import {
  CAMERA_LEAD,
  CAMERA_SPEED,
  HERO_MARGIN,
  SUB,
  VIEW_W,
} from "./coordinates.js";
import { planOf, waveSpawns, type Placed, type Side } from "./stages.js";
import { isLancer, takeOff } from "./lancer.js";
import { rise } from "./bonewalker.js";
import { saddle } from "./mount.js";
import { isImp } from "./imps.js";
import {
  newEnemy,
  present,
  setState,
  type Enemy,
  type World,
} from "./world.js";

/** Sends an enemy walking in to `inset` inside the screen's edge on `side`, facing its way, going for nobody. */
export function walkIn(
  world: World,
  enemy: Enemy,
  side: Side,
  inset: number,
): void {
  const left = side === "left";
  enemy.goal = left ? world.camX + inset : world.camX + VIEW_W * SUB - inset;
  enemy.facing = left ? 1 : -1;
  enemy.vx = enemy.target = 0;
  setState(enemy, "enter");
}

/**
 * The camera only moves forward: it keeps the leading hero `CAMERA_LEAD` from its left edge, but never past the
 * leftmost hero (who therefore holds it), the next wave's trigger (or, while a wave is fought, its own) or the
 * stage's end, and no faster than `CAMERA_SPEED`. A hero off the field (fallen, dropping back in or out) counts
 * for nothing, or a fallen one would hold the camera where it lies; with no hero on the field it stays put.
 */
export function advanceCamera(world: World): void {
  let leader = -Infinity,
    leftmost = Infinity;
  for (const hero of world.heroes) {
    if (!present(hero)) continue;
    if (hero.x > leader) leader = hero.x;
    if (hero.x < leftmost) leftmost = hero.x;
  }
  const { waves, cameraEnd } = planOf(world);
  const hold = waves[world.locked ? world.wave - 1 : world.wave];
  const target = Math.min(
    leader - CAMERA_LEAD,
    leftmost - HERO_MARGIN,
    hold?.at ?? cameraEnd,
    world.camX + CAMERA_SPEED,
  );
  if (target > world.camX) world.camX = target;
}

/**
 * A wave's spawn appears just outside the screen's edge on its side and walks in, or a rider rides in on its beast
 * (`saddle`: the captain on his drake), or a lancer leaps in (`takeOff`), or a bonewalker claws up out of its grave
 * (`rise`).
 */
function enter(world: World, spawn: Placed): void {
  const x =
    spawn.side === "left"
      ? world.camX - ENTER_OUT
      : world.camX + VIEW_W * SUB + ENTER_OUT;
  const enemy = newEnemy(world, spawn.kind, spawn.tier, x, spawn.y, 1);
  const grave = planOf(world).graves?.[spawn.grave ?? -1];
  if (grave) rise(world, enemy, grave);
  else walkIn(world, enemy, spawn.side, spawn.inset);
  if (spawn.mount) saddle(world, enemy, spawn.mount);
  if (isLancer(enemy) && enemy.state !== "ride") takeOff(enemy);
  world.enemies.push(enemy);
}

/**
 * The camera at the next trigger begins its wave and locks the screen. The locked wave's spawns enter in order as
 * their delays come due (one waits while the world holds `ENEMY_MAX`), and once all are in and no enemy is left but
 * sack imps, which leave on their own, the screen unlocks: GO shows, or after the last wave the stage is cleared.
 */
export function advanceWaves(world: World): void {
  const { waves } = planOf(world);
  if (!world.locked) {
    if (world.wave >= waves.length || world.camX < waves[world.wave]!.at)
      return;
    world.wave++;
    world.locked = true;
    world.waveStep = world.step;
    world.spawned = 0;
  }
  const spawns = waveSpawns(waves[world.wave - 1]!, world.heroes.length);
  for (
    let due = spawns[world.spawned];
    due &&
    world.waveStep + due.delay <= world.step &&
    world.enemies.length < ENEMY_MAX;
    due = spawns[++world.spawned]
  )
    enter(world, due);
  if (
    world.spawned < spawns.length ||
    world.enemies.some((enemy) => !isImp(enemy))
  )
    return;
  world.locked = false;
  if (world.wave < waves.length) world.goUntil = world.step + GO_STEPS;
}
