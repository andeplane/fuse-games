import test from "node:test";
import assert from "node:assert/strict";
import type {
  EnemyView,
  HeroView,
  ItemView,
  Tier,
} from "../src/engine/view.js";
import { ENEMY_KINDS, ENEMY_STATES, SPEAR } from "../src/engine/view-kit.js";
import { enemyFrame, HERO_ANIMS } from "../src/render/art/animate.js";
import {
  BONE_KNIGHT,
  BONEWALKER,
  type BonewalkerFrame,
} from "../src/render/art/bonewalker.js";
import { IMP, IMP_WALK_STEPS } from "../src/render/art/imp.js";
import { FIGURES } from "../src/render/art/index.js";
import {
  LANCER,
  LANCER_TIERS,
  type LancerFrame,
} from "../src/render/art/lancer.js";
import { MEAT } from "../src/render/art/meat.js";
import { POT } from "../src/render/art/pot.js";
import { RAVAGER } from "../src/render/art/ravager.js";
import { BLINK_FRAMES } from "../src/render/hud.js";
import {
  deadShows,
  ENEMY_ART,
  ITEM_SHADE,
  SHADOW_RX,
} from "../src/render/scene.js";
import { fillsOf, hero, enemy, world, draw } from "./scene-fixture.js";

test("a lancer draws from its own art in its tier's colours, the spear in its sprite: the thrust's point at the reach either way", () => {
  const sprites = (more: Partial<EnemyView>) =>
    draw(world({ enemies: [enemy(1, 150, 140, { kind: "lancer", ...more })] }))
      .sprites;
  const anims = [
    ...[
      ["idle", 0],
      ["walk", 9],
      ["windup", 5],
      ["thrust", 3],
    ],
    ...[
      ["recover", 4],
      ["leap", 30],
      ["plunge", 2],
      ["down", 9],
    ],
  ] as const;
  for (const tier of [0, 1, 2] as const)
    for (const [anim, animStep] of anims)
      for (const facing of [1, -1] as const) {
        const z = anim === "leap" ? 20 : 0;
        const drawn = sprites({ tier, anim, animStep, facing, z });
        const frame = enemyFrame("lancer", anim, animStep) as LancerFrame;
        assert.equal(drawn.length, 1);
        assert.deepEqual(
          drawn[0]!.image.fills,
          fillsOf(LANCER.sprite(frame), {
            ...{ swap: LANCER_TIERS[tier], flash: false },
            flip: facing < 0,
          }),
          `${tier} ${anim} ${facing}`,
        );
      }
  // The thrust's steel point on screen, found in the sprite's rows and placed by the blit: on the column the spear
  // reaches from the lancer's.
  const thrust = LANCER.sprite("thrust");
  const point = Math.max(
    ...thrust.rows.map((row) => row.search(/[^.k][.k]*$/)),
  );
  for (const facing of [1, -1] as const) {
    const { dx } = sprites({ anim: "thrust", facing })[0]!;
    const column = facing > 0 ? dx + point : dx + thrust.w - 1 - point;
    assert.equal(column, 150 + facing * Math.round(SPEAR.reach), `${facing}`);
  }
});

test("every anim of a hero and an enemy draws at any step, and one the art lacks stands idle", () => {
  const heroAnims = [...HERO_ANIMS] as HeroView["anim"][];
  // Every kind in every anim the view has, a ravager's `flee` and an imp's `windup` included.
  const enemyAnims = ENEMY_KINDS.flatMap((kind) =>
    ENEMY_STATES.map((anim) => ({ kind, anim })),
  );
  const steps = [0, 1, 7, 19, 33, 60, 100_000, 2.5, -4, Number.NaN];
  for (const animStep of [...steps, Number.POSITIVE_INFINITY]) {
    const { sprites } = draw(
      world({
        heroes: heroAnims.map((anim, i) =>
          hero(i + 1, i % 5, 30 + i * 12, 130, { anim, animStep }),
        ),
        enemies: enemyAnims.map(({ kind, anim }, i) =>
          enemy(40 + i, 20 + ((i * 10) % 280), 160, { kind, anim, animStep }),
        ),
      }),
    );
    // Whole, finite steps draw every figure but a defeated enemy that has blinked out.
    if (Number.isFinite(animStep) && animStep >= 0 && animStep < 20)
      assert.equal(sprites.length, heroAnims.length + enemyAnims.length);
  }
  // A kind of anim from a build with more of them: the hero and each enemy stand idle.
  const unknown = JSON.parse('"dance"') as HeroView["anim"] & EnemyView["anim"];
  const [odd, idle] = [unknown, "idle" as const].map((anim) =>
    draw(
      world({
        heroes: [hero(1, 0, 100, 130, { anim, animStep: 12 })],
        enemies: [
          enemy(2, 200, 150, { anim, animStep: 12 }),
          enemy(3, 250, 150, { kind: "imp", anim, animStep: 12 }),
        ],
      }),
    ).sprites.map((b) => b.image),
  );
  assert.equal(odd!.length, 3);
  assert.deepEqual(odd, idle);
});

test("a bonewalker draws its own figure in its tier's rags, the violet one the armoured knight, its pile and crumbling bones too", () => {
  const drawn = (more: Partial<EnemyView>) =>
    draw(
      world({
        enemies: [enemy(2, 150, 150, { kind: "bonewalker", ...more })],
      }),
    );
  const { tiers } = ENEMY_ART.bonewalker;
  // prettier-ignore
  const shows = [["idle", 0], ["rise", 25], ["attack", 0], ["pile", 3], ["pile", 149], ["reassemble", 12], ["dead", 3]] as const;
  for (const tier of [0, 1, 2] as const)
    for (const [anim, animStep] of shows) {
      const figure = tier === 2 ? BONE_KNIGHT : BONEWALKER;
      const frame = enemyFrame("bonewalker", anim, animStep) as BonewalkerFrame;
      const { sprites, shadows } = drawn({ tier, anim, animStep, facing: -1 });
      assert.deepEqual(
        sprites[0]!.image.fills,
        fillsOf(figure.sprite(frame), { swap: tiers[tier], flip: true }),
        `${tier} ${anim}`,
      );
      assert.equal(shadows[0]!.image.w, 2 * SHADOW_RX + 1);
    }
  const looks = ([0, 1, 2] as const).map(
    (tier) => drawn({ tier }).sprites[0]!.image.fills,
  );
  assert.equal(new Set(looks.map((each) => JSON.stringify(each))).size, 3);
  // No anim at any step throws, nor a tier from a build with more of them, which draws in the figure's own rags.
  const odd = JSON.parse("7") as Tier;
  for (const anim of ENEMY_STATES)
    for (const animStep of [0, 30, 1e9, Number.NaN])
      assert.equal(
        drawn({ anim, animStep }).sprites.length,
        anim === "dead" && !deadShows(animStep) ? 0 : 1,
      );
  assert.deepEqual(
    drawn({ tier: odd }).sprites[0]!.image.fills,
    fillsOf(BONEWALKER.sprite("idle")),
  );
});

test("no state of a bonewalker, in any tier at any step, draws a frame its own figure lacks, a ravager's stand-in least of all", () => {
  const { tiers } = ENEMY_ART.bonewalker;
  for (const tier of [0, 1, 2] as const)
    for (const anim of ENEMY_STATES)
      for (const animStep of [0, 1, 7, 29, 59, 149, 1e9, Number.NaN]) {
        const figure = tier === 2 ? BONE_KNIGHT : BONEWALKER;
        const frame = enemyFrame("bonewalker", anim, animStep);
        assert.ok(
          (figure.frames as readonly string[]).includes(frame),
          `${tier} ${anim} ${animStep}: ${frame}`,
        );
        const { sprites } = draw(
          world({
            enemies: [
              enemy(2, 150, 150, { kind: "bonewalker", tier, anim, animStep }),
            ],
          }),
        );
        if (anim === "dead" && !deadShows(animStep)) continue;
        assert.deepEqual(
          sprites[0]!.image.fills,
          fillsOf(figure.sprite(frame as BonewalkerFrame), {
            swap: tiers[tier],
          }),
          `${tier} ${anim} ${animStep}`,
        );
      }
});

test("a sack imp draws its own frames, a kind from a newer build draws as a ravager, and pots lie among the figures and blink before they vanish", () => {
  // Every anim the imp has, a few steps in, draws the frame `enemyFrame` picks from the imp's art, on its feet.
  const anims = ["walk", "flee", "stumble", "knockdown", "down", "getup"];
  for (const animStep of [0, IMP_WALK_STEPS, 13]) {
    const imps = anims.map((anim, i) =>
      enemy(i + 2, 30 + i * 40, 140, {
        kind: "imp",
        anim: anim as EnemyView["anim"],
        animStep,
      }),
    );
    const drawn = draw(world({ enemies: imps })).sprites;
    assert.equal(drawn.length, imps.length);
    imps.forEach(({ x, y, anim }, i) => {
      const sprite = FIGURES.imp!.sprite(enemyFrame("imp", anim, animStep));
      const { image, dx, dy } = drawn[i]!;
      assert.deepEqual(image.fills, fillsOf(sprite), `${anim} ${animStep}`);
      assert.deepEqual([dx, dy], [x - sprite.ax, y - sprite.ay]);
    });
  }
  const scurry = (animStep: number) =>
    draw(
      world({
        enemies: [enemy(2, 100, 140, { kind: "imp", anim: "walk", animStep })],
      }),
    ).sprites[0]!.image;
  assert.notDeepEqual(scurry(0).fills, scurry(IMP_WALK_STEPS).fills);
  // A kind from a build with more of them, or one that names a property every object has, stands as a ravager,
  // mirrored about its feet when it faces left.
  const ravager = RAVAGER.sprite("idle");
  for (const odd of ['"wizard"', '"constructor"', '"__proto__"']) {
    const kind = JSON.parse(odd) as EnemyView["kind"];
    const [unknown] = draw(
      world({ enemies: [enemy(2, 160, 140, { kind, facing: -1 })] }),
    ).sprites;
    assert.deepEqual(unknown!.image.fills, fillsOf(ravager, { flip: true }));
    assert.equal(unknown!.dx, 160 - (ravager.w - 1 - ravager.ax));
  }
  // A pot lies by the imp's feet with a small shadow, in depth order: in front of an imp further up the floor.
  const pot: ItemView = {
    id: 9,
    kind: "pot",
    x: 100,
    y: 150,
    z: 4,
    blink: false,
  };
  const { sprites, shadows } = draw(
    world({
      enemies: [enemy(2, 100, 140, { kind: "imp", anim: "walk" })],
      items: [pot],
    }),
  );
  const walk = IMP.sprite("walk1");
  assert.deepEqual(
    sprites.map((b) => [b.image.fills, b.dx, b.dy]),
    [
      [fillsOf(walk), 100 - walk.ax, 140 - walk.ay],
      [fillsOf(POT), 100 - POT.ax, 150 - 4 - POT.ay],
    ],
  );
  assert.equal(shadows[1]!.image.w, 2 * ITEM_SHADE + 1);
  const blinking = world({ items: [{ ...pot, blink: true }] });
  assert.equal(draw(blinking, 0).sprites.length, 1);
  assert.equal(draw(blinking, BLINK_FRAMES).sprites.length, 0);
  assert.equal(draw(blinking, BLINK_FRAMES).shadows.length, 1);
  // Camp's meat is a drumstick; an item of a kind from a newer build lies as a pot.
  const [meat] = draw(world({ items: [{ ...pot, kind: "meat" }] })).sprites;
  assert.deepEqual(
    [meat!.image.fills, meat!.dx, meat!.dy],
    [fillsOf(MEAT), 100 - MEAT.ax, 150 - 4 - MEAT.ay],
  );
  for (const odd of ['"bread"', '"constructor"']) {
    const kind = JSON.parse(odd) as ItemView["kind"];
    const [item] = draw(world({ items: [{ ...pot, kind }] })).sprites;
    assert.deepEqual(item!.image.fills, fillsOf(POT));
  }
});
