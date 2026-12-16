import assert from "node:assert/strict";
import {
  ATTACK,
  createWorld,
  spawnEnemy,
  step,
  type World,
} from "../src/engine/index.js";
import { RAVAGER, TIERS, enemyMaxHp, px } from "../src/engine/tuning.js";

/** A rust ravager's full hit points against two heroes, and an ash one's. */
export const RUST = enemyMaxHp("ravager", 1, 2),
  ASH = enemyMaxHp("ravager", 0, 2);

export const thinkingLimit = Math.max(
  ...TIERS.map((t) => RAVAGER[t].think + RAVAGER[t].jitter),
);
/** The bits for a world's next step: seat 0 presses Attack every other step, seat 1 every third from step 41 on. */
export const mash = (world: World) => {
  const now = world.step + 1;
  return [now % 2 ? ATTACK : 0, now > 40 && now % 3 === 1 ? ATTACK : 0];
};
/** A hero swinging with a hit landed, a hurt enemy in hit-stop, another knocked down, and more than one spark. */
const midFight = (world: World) =>
  world.heroes.some(
    (hero) => hero.state.startsWith("attack") && hero.struck.length > 0,
  ) &&
  world.enemies.some(
    (enemy) => enemy.state === "hurt" && world.step <= enemy.stopUntil,
  ) &&
  world.enemies.some((enemy) => enemy.state === "knockdown") &&
  world.fx.length > 1;

/** Brakka and Rhea at a ravager each, stopped mid-fight (`midFight`). */
export function fight(): World {
  let world = createWorld({
    seed: 5,
    heroes: [
      { seat: 0, kind: "brakka" },
      { seat: 1, kind: "rhea" },
    ],
  });
  for (const hero of world.heroes)
    world = spawnEnemy(world, "ravager", hero.x + px(20), hero.y);
  while (world.step < 600 && !midFight(world)) world = step(world, mash(world));
  assert.ok(midFight(world), "the fight got going");
  return world;
}
