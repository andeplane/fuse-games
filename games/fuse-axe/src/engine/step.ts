import { DEAD_STEPS, FX_LIFE, STEPS_PER_TICK } from "./tuning.js";
import { INPUT_MASK } from "./input.js";
import { advanceSpells, spellbound } from "./magic.js";
import { enrage } from "./ogre.js";
import { advanceSigils, vanquish } from "./vorhal.js";
import { advanceMounts } from "./mount.js";
import { advanceImps, advanceItems, gone } from "./imps.js";
import { type World } from "./world.js";
import { moveHero } from "./hero-step.js";
import { moveEnemy } from "./enemy-step.js";
import { advanceWaves, advanceCamera } from "./stage-step.js";

/**
 * One 1/60 s step, as a pure function: the input world is left untouched. The order is part of the rules: effects
 * past their life are dropped; every hero in id order reads its seat's held bits, swings, walks, runs, dashes, jumps
 * or falls (or reels, lies, gets up, drops back in, charges or casts magic, or rides its beast, `mount.ts`), is held
 * to the floor band and the screen, and lands its blade (or its beast's tail) on the enemies in id order; then the
 * spells play in the order they were cast (`magic.ts`), landing the blows due; then, unless a spell holds them frozen,
 * every enemy in id order walks in, reels, flies, lies or gets up, or thinks (`ai.ts`, an ogre `ogre.ts`) and lands its
 * blows on the heroes in id order, and every beast no hero rides moves in id order (`advanceMounts`), an enemy's
 * lashing its tail at the heroes; an ogre whose twin has fallen enrages (`enrage`); a defeated enemy
 * that has blinked long enough is gone, as
 * is a sack imp that has left the screen (`imps.ts`); then the items on the floor fall, vanish or are picked up; then
 * the camera follows, no further than the next wave's trigger; then the waves begin, spawn and clear
 * (`advanceWaves`), and the imps the camera has reached are sent. `held` holds each seat's bits by seat index; a
 * missing seat holds nothing.
 */
export function step(world: World, held: readonly number[]): World {
  const now = world.step + 1;
  const next: World = {
    ...world,
    step: now,
    heroes: world.heroes.map((hero) => ({ ...hero })),
    enemies: world.enemies.map((enemy) => ({ ...enemy })),
    fx: world.fx.filter((fx) => now - fx.born < FX_LIFE),
    items: world.items.map((item) => ({ ...item })),
    spells: [...world.spells],
    mounts: world.mounts.map((mount) => ({ ...mount })),
    sigils: world.sigils.map((sigil) => ({ ...sigil })),
  };
  for (const hero of next.heroes)
    moveHero(next, hero, (held[hero.seat] ?? 0) & INPUT_MASK);
  advanceSpells(next);
  if (!spellbound(next)) {
    advanceSigils(next);
    // Those there at the step's start: a bonewalker Vorhal summons joins the list as it is walked and takes its first
    // step with the next, as a wave's spawn does.
    for (const enemy of [...next.enemies]) moveEnemy(next, enemy);
    advanceMounts(next);
  }
  enrage(next);
  vanquish(next);
  next.enemies = next.enemies.filter(
    (enemy) =>
      (enemy.state !== "dead" || enemy.timer < DEAD_STEPS) &&
      !gone(next, enemy),
  );
  advanceItems(next);
  advanceCamera(next);
  advanceWaves(next);
  advanceImps(next);
  return next;
}

/**
 * One 50 ms log tick of `STEPS_PER_TICK` steps, as Choppers folds them: the first step takes `first` (by seat, the
 * last bits logged this tick together with every tap logged during it, so a tap shorter than a tick still
 * presses) and the others take `held` (the last bits logged).
 */
export function stepTick(
  world: World,
  held: readonly number[],
  first: readonly number[] = held,
): World {
  let next = world;
  for (let index = 0; index < STEPS_PER_TICK; index++)
    next = step(next, index === 0 ? first : held);
  return next;
}

export { revive } from "./hero-step.js";
export { SWINGS } from "./hero-moves.js";
export { hittable } from "./impacts.js";
