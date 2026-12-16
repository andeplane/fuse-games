import test from "node:test";
import assert from "node:assert/strict";
import {
  DOWN,
  JUMP,
  RIGHT,
  STAGES,
  STAGE_1,
  STAGE_2,
  botInput,
  campOver,
  carryOf,
  createWorld,
  decodeWorld,
  defeated,
  encodeWorld,
  revive,
  spawnEnemy,
  stageCleared,
  stepTick,
  waveSpawns,
  type World,
} from "../src/engine/index.js";
import { cleared } from "./fixtures/stage.js";
import {
  CAMERA_END,
  HERO_KINDS,
  STAGE_LENGTH,
  px,
} from "../src/engine/tuning.js";

/** Three heroes well down the road: two walking, one in the air, the camera moved on. */
function busy(): World {
  let world = createWorld({
    seed: 9,
    heroes: [
      { seat: 0, kind: "brakka" },
      { seat: 2, kind: "rhea" },
      { seat: 4, kind: "gorm" },
    ],
  });
  for (let tick = 0; tick < 200; tick++)
    world = stepTick(world, [
      RIGHT,
      0,
      RIGHT | DOWN,
      0,
      tick === 197 ? JUMP : 0,
    ]);
  return world;
}

test("a world survives the checkpoint whole, and steps on from it identically", () => {
  const world = busy();
  assert.ok(world.camX > 0);
  assert.deepEqual(
    world.heroes.map((hero) => hero.state),
    ["walk", "walk", "jump"],
  );
  const back = decodeWorld(structuredClone(encodeWorld(world)));
  assert.deepEqual(back, world);
  const held = [RIGHT, 0, JUMP, 0, DOWN];
  assert.deepEqual(stepTick(back!, held), stepTick(world, held));
  const empty = createWorld({ seed: 1, heroes: [] });
  assert.deepEqual(decodeWorld(encodeWorld(empty)), empty);
});

test("a corrupt, oversized or out-of-range world is refused whole", () => {
  const good = encodeWorld(busy()) as unknown[];
  const broken = (change: (fields: unknown[]) => void) => {
    const copy = structuredClone(good);
    change(copy);
    return decodeWorld(copy);
  };
  const heroes = (f: unknown[]) => f[5] as unknown[][];
  const hero = (f: unknown[], index = 0) => heroes(f)[index]!;
  assert.ok(broken(() => {}));
  for (const raw of [null, "world", {}, 7])
    assert.equal(decodeWorld(raw), undefined, String(raw));
  for (const [what, change] of [
    ["a field short", (f) => f.pop()],
    ["a field over", (f) => f.push(0)],
    ["a fractional seed", (f) => (f[0] = 1.5)],
    ["a negative step", (f) => (f[1] = -1)],
    ["a step past 32 bits", (f) => (f[1] = 2 ** 32)],
    ["a random state as text", (f) => (f[2] = "1")],
    ["no next id", (f) => (f[3] = 0)],
    ["a camera past the stage", (f) => (f[4] = CAMERA_END + 1)],
    ["a camera behind it", (f) => (f[4] = -1)],
    ["heroes not a list", (f) => (f[5] = {})],
    ["six heroes", (f) => (f[5] = Array(6).fill(hero(f)))],
    ["a hero not a tuple", (f) => (heroes(f)[0] = 7 as never)],
    ["a hero field short", (f) => hero(f).pop()],
    ["an unknown hero", (f) => (hero(f)[2] = "wizard")],
    ["a sixth seat", (f) => (hero(f)[1] = 5)],
    ["a hero off the road", (f) => (hero(f)[3] = STAGE_LENGTH + px(400))],
    ["a hero below the screen", (f) => (hero(f)[4] = px(180) + 1)],
    ["a hero under the floor", (f) => (hero(f)[5] = -1)],
    ["a hero too fast", (f) => (hero(f)[6] = px(17))],
    ["a hero facing nowhere", (f) => (hero(f)[9] = 0)],
    ["an unknown state", (f) => (hero(f)[10] = "fly")],
    ["a negative timer", (f) => (hero(f)[11] = -1)],
    ["unknown held bits", (f) => (hero(f)[12] = 128)],
    ["NaN", (f) => (hero(f)[3] = NaN)],
    ["heroes out of order", (f) => heroes(f).reverse()],
    ["a repeated seat", (f) => (hero(f, 1)[1] = hero(f)[1])],
    ["a repeated id", (f) => (hero(f, 1)[0] = hero(f)[0])],
    ["an id not yet issued", (f) => (f[3] = hero(f, 2)[0])],
    ["no stage", (f) => (f[16] = 0)],
    ["a stage past the last", (f) => (f[16] = STAGES.length + 1)],
    ["a fractional stage", (f) => (f[16] = 1.5)],
  ] as [string, (fields: unknown[]) => void][])
    assert.equal(broken(change), undefined, what);
});

test("a world's road is its own stage's: what lies past the village's end is refused on Stage 1, kept on Wyrmbone Pass", () => {
  // The pass won, a ravager walking to a spot past the village's end.
  const pass = spawnEnemy(
    cleared(createWorld({ seed: 2, heroes: [{ seat: 0, kind: "gorm" }], stage: 2 })),
    "ravager",
    px(1500),
    px(140),
  ); // prettier-ignore
  assert.equal(pass.camX, STAGE_2.cameraEnd);
  assert.deepEqual(decodeWorld(structuredClone(encodeWorld(pass))), pass);
  const enemy = (f: unknown[]) => (f[6] as unknown[][])[0]!;
  /** The pass's world told it is on Stage 1, with the village's camera and waves if `village`. */
  const asStage1 = (village: boolean, change = (_: unknown[]) => {}) => {
    const fields = structuredClone(encodeWorld(pass)) as unknown[];
    fields[16] = 1;
    if (village)
      [fields[4], fields[8], fields[11]] = [
        CAMERA_END,
        STAGE_1.waves.length,
        waveSpawns(STAGE_1.waves.at(-1)!, 1).length,
      ];
    change(fields);
    return decodeWorld(fields);
  };
  assert.equal(asStage1(false), undefined, "the pass's camera and sixth wave");
  assert.equal(asStage1(true), undefined, "a goal past the village's end");
  const near = (f: unknown[]) => (enemy(f)[13] = CAMERA_END);
  const beyond = (f: unknown[]) => (near(f), (enemy(f)[2] = px(1700)));
  assert.equal(asStage1(true, beyond), undefined, "a ravager past it");
  assert.equal(asStage1(true, near)?.stage, 1, "within reach of its end");
});

test("every world the bots reach on any stage, in a party of one or five, is accepted by the checkpoint", () => {
  let checked = 0;
  for (const party of [1, 5]) {
    let world = createWorld({
      seed: 42,
      heroes: Array.from({ length: party }, (_, seat) => ({
        seat,
        kind: HERO_KINDS[seat % HERO_KINDS.length]!,
      })),
    });
    let furthest = 0;
    // A party wiped out continues once a stage, as a room's does (`revive`). A lone bot hero is wiped out on a quarter to
    // a half of the seeds in each of Stages 2 to 4 (the keep no oftener than the crypt), a party of two or more in none
    // of those tried; a second wipe-out in one stage still ends its play and fails the stage's clear below. The seeds
    // are ones a lone bot gets through (of 41 to 60, eight in twenty are not): any change to a rule that draws from the
    // stream moves them, and this test's seed with it.
    const play = (from: World, name: string) => {
      let at = from,
        continued = false;
      while (
        at.step < 14_000 &&
        !stageCleared(at) &&
        !(defeated(at) && continued) &&
        !campOver(at)
      ) {
        if (defeated(at)) [at, continued] = [revive(at), true];
        const held: number[] = [];
        for (const hero of at.heroes) held[hero.seat] = botInput(at, hero.id);
        at = stepTick(at, held);
        furthest = Math.max(furthest, at.camX);
        if (at.step % 15 === 0) {
          checked++;
          assert.deepEqual(
            decodeWorld(JSON.parse(JSON.stringify(encodeWorld(at)))),
            at,
            `${name} at step ${at.step} with ${party}`,
          );
        }
      }
      return at;
    };
    const carried = (from: World) =>
      from.heroes.map((hero) => ({
        seat: hero.seat,
        kind: hero.kind,
        carry: carryOf(hero),
      }));
    // Each stage won, the party makes camp (its imps' meat heals) and goes on with what it carries, as a room does.
    for (const [index, plan] of STAGES.entries()) {
      if (index > 0) {
        const camp = play(
          createWorld({
            seed: 142 + index,
            stage: index,
            camp: true,
            heroes: carried(world),
          }),
          "Camp",
        );
        assert.ok(campOver(camp));
        world = createWorld({
          seed: 42 + index,
          stage: index + 1,
          heroes: carried(camp),
        });
      }
      furthest = 0;
      world = play(world, plan.name);
      assert.ok(stageCleared(world), `${plan.name} cleared by ${party}`);
      assert.equal(furthest, plan.cameraEnd, "to the end of its road");
    }
  }
  assert.ok(checked > 1000, `${checked} worlds`);
});
