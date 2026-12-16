import {
  BODY_DAMAGE,
  BOSS,
  ENEMY_HALF_W,
  ENEMY_HEIGHT,
  LANE,
  SPARK_HEIGHT,
  THROW_DAMAGE,
} from "./tuning.js";
import { GRAVITY } from "./coordinates.js";
import { fallen, shatter } from "./bonewalker.js";
import { isImp, kick } from "./imps.js";
import {
  launch,
  setState,
  spark,
  type Enemy,
  type Hero,
  type World,
} from "./world.js";
import { THROW_VX, THROW_VZ, THROW_LIFT } from "./tuning.js";
import { hittable } from "./impacts.js";

/**
 * The grab runs out and the hero throws: the body it holds leaves from over its shoulder and flies behind it
 * (`fly`), its thrower kept as its holder. The throw counts in the hero's tallies as a throw and a knockdown.
 */
export function throwHeld(world: World, hero: Hero): void {
  setState(hero, "throw");
  hero.throws++;
  hero.knockdowns++;
  const body = world.enemies.find(
    (each) => each.state === "held" && each.holder === hero.id,
  )!;
  setState(body, "thrown");
  body.x = hero.x;
  body.y = hero.y;
  body.z = THROW_LIFT;
  body.vx = -hero.facing * THROW_VX;
  body.vz = THROW_VZ;
  body.facing = hero.facing;
  body.stopUntil = 0;
}

/**
 * A thrown body's step, after it has moved along the road: it rises and falls under gravity and knocks down every
 * hittable enemy it meets in its lane (`BODY_DAMAGE`, each once, as one knocked down is no longer hittable), then
 * lands with `THROW_DAMAGE`, down or, at no hp left, dead (`fallen`). Its thrower is credited with what it does; a
 * sack imp it meets is kicked as by a heavy blow, and a bone pile shattered.
 */
export function fly(world: World, body: Enemy): void {
  const thrower = world.heroes.find((each) => each.id === body.holder)!,
    dir = body.vx > 0 ? 1 : -1;
  body.z += body.vz;
  body.vz -= GRAVITY;
  for (const enemy of world.enemies)
    if (
      enemy !== body &&
      !BOSS[enemy.kind] &&
      hittable(world, enemy) &&
      Math.abs(enemy.x - body.x) <= 2 * ENEMY_HALF_W &&
      Math.abs(enemy.y - body.y) <= LANE &&
      body.z < enemy.z + ENEMY_HEIGHT
    ) {
      if (isImp(enemy)) {
        kick(world, enemy, dir, true);
        continue;
      }
      if (enemy.state === "pile") {
        shatter(world, enemy, thrower);
        continue;
      }
      const taken = Math.min(BODY_DAMAGE, enemy.hp);
      enemy.hp -= taken;
      thrower.damage += taken;
      thrower.knockdowns++;
      launch(world, enemy, dir);
      spark(
        world,
        enemy.hp === 0 ? "ko" : "heavy",
        enemy.x - dir * ENEMY_HALF_W,
        enemy.y,
        enemy.z + SPARK_HEIGHT,
      );
    }
  if (body.z > 0) return;
  const taken = Math.min(THROW_DAMAGE, body.hp);
  body.hp -= taken;
  thrower.damage += taken;
  body.z = body.vx = body.vz = body.holder = 0;
  setState(body, fallen(body));
  spark(world, body.hp > 0 ? "heavy" : "ko", body.x, body.y, 0);
}
