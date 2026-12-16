import assert from "node:assert/strict";
import {
  createWorld,
  decodeWorld,
  encodeWorld,
  step,
  stepTick,
  type HeroKind,
  type World,
} from "../src/engine/index.js";

export const hero = (world: World, index = 0) => world.heroes[index]!;
export const kept = (world: World) =>
  assert.deepEqual(decodeWorld(structuredClone(encodeWorld(world))), world);
export const enemy = (world: World, index = 0) => world.enemies[index]!;
export const ridingParty = (...kinds: HeroKind[]) =>
  createWorld({ seed: 5, heroes: kinds.map((kind, seat) => ({ seat, kind })) });

export function run(world: World, steps: number, held: readonly number[] = []) {
  for (let index = 0; index < steps; index++) world = step(world, held);
  return world;
}

export function waitForState(
  world: World,
  done: (world: World) => boolean,
  limit: number,
) {
  for (let index = 0; index < limit && !done(world); index++)
    world = step(world, []);
  assert.ok(done(world), "never happened");
  return world;
}

/** Replaying from a saved frame or its checkpoint must reach the same final state. */
export function verifyRollback(
  trail: World[],
  held: (world: World, tick: number) => number[],
  cuts: readonly number[],
) {
  const end = trail.at(-1)!;
  for (const cut of cuts) {
    const saved = trail[cut]!;
    for (const from of [saved, decodeWorld(encodeWorld(saved))!]) {
      let world = from;
      for (let i = cut; i < trail.length - 1; i++)
        world = stepTick(world, held(world, i + 1));
      assert.deepEqual(world, end);
    }
  }
}
