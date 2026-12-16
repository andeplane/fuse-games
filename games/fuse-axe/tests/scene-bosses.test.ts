import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import type { EnemyView } from "../src/engine/view.js";
import {
  ENEMY_STATES,
  OGRE_STEPS,
  SIGIL,
  QUAKE,
  VIEW_W,
} from "../src/engine/view-kit.js";
import { enemyFrame } from "../src/render/art/animate.js";
import { BRAKKA } from "../src/render/art/brakka.js";
import {
  OGRE,
  OGRE_CROWNS,
  OGRE_RAGE,
  OGRE_TIERS,
} from "../src/render/art/ogre.js";
import { VORHAL, VORHAL_RAGE } from "../src/render/art/vorhal.js";
import { type Sprite } from "../src/render/pixel/sprite.js";
import { SHADOW_RX } from "../src/render/scene.js";
import { pillarSprite, sigilSprite } from "../src/render/vorhal-fx.js";
import {
  type Fill,
  type FakeImage,
  type Blit,
  RecordingPen,
  shared,
  fillsOf,
  hero,
  enemy,
  world,
  draw,
} from "./scene-fixture.js";

test("an ogre draws its own figure in its twin's colours on its feet, burns and steams once enraged, casts a bigger shadow, cracks the floor and is cut to the screen", () => {
  const ogre = (x: number, more: Partial<EnemyView> = {}) =>
    draw(
      world({
        enemies: [
          enemy(2, x, 150, { kind: "ogre", tier: 1, boss: true, ...more }),
        ],
      }),
      7,
    );
  const windup = { anim: "windup", animStep: 30 } as const;
  const { sprites, shadows, pen } = ogre(160, windup);
  assert.equal(sprites.length, 1);
  const [b] = sprites;
  assert.equal(enemyFrame("ogre", "windup", 30), "windup");
  const pose = OGRE.sprite("windup");
  const options = { flash: false, flip: false };
  assert.deepEqual(
    b!.image.fills,
    fillsOf(pose, { swap: OGRE_TIERS[1], ...options }),
  );
  // Drawn at its own size, its feet on its floor position.
  assert.deepEqual([b!.dw, b!.dh], [b!.sw, b!.sh]);
  assert.deepEqual([b!.dx + pose.ax, b!.dy + pose.ay], [160, 150]);
  assert.equal(shadows[0]!.image.w, 2 * Math.round(SHADOW_RX * 1.5) + 1);
  // Enraged, the same frame in the rage palette, steam rising from its crown over it; fallen, no steam.
  const rage = ogre(160, { ...windup, enraged: true });
  assert.deepEqual(
    rage.sprites[0]!.image.fills,
    fillsOf(pose, { swap: OGRE_RAGE[1], ...options }),
  );
  const calm = new Set(pen.fills.map((f) => JSON.stringify(f)));
  const steam = rage.pen.fills.filter((f) => !calm.has(JSON.stringify(f)));
  assert.ok(steam.length > 0, "it steams");
  const [cx, cy] = OGRE_CROWNS.windup;
  for (const f of steam) {
    assert.ok(Math.abs(f.x - (160 + cx)) <= 8, `${f.x} far from the crown`);
    assert.ok(f.y <= 150 + cy && f.y > 130 + cy, `${f.y} off the crown`);
  }
  const dead = { anim: "dead", animStep: 1 } as const;
  assert.equal(
    ogre(160, { ...dead, enraged: true }).pen.fills.length,
    ogre(160, dead).pen.fills.length,
  );
  // Its shockwave cracks the floor and breaks it into shards while it runs, not as the hammer lands, the shards
  // crumbling on after the wave's end until the hammer rises.
  const fills = (more: Partial<EnemyView>) => ogre(160, more).pen.fills.length;
  const landed = fills({ anim: "slam", animStep: 0 });
  assert.ok(fills({ anim: "slam", animStep: 5 }) > landed);
  assert.ok(fills({ anim: "slam", animStep: QUAKE.steps + 1 }) > landed);
  assert.ok(fills({ anim: "slam", animStep: OGRE_STEPS.slam - 1 }) > landed);
  assert.equal(fills({ anim: "slam", animStep: OGRE_STEPS.slam }), landed);
  // At the screen's edge only what is on screen is drawn.
  const [edge] = ogre(4, { anim: "idle" }).sprites;
  assert.ok(edge!.dx === 0 && edge!.sx > 0 && edge!.dx + edge!.dw <= VIEW_W);
  assert.equal(edge!.sw, edge!.dw);
  // A ravager's rage, which nothing gives it, changes nothing.
  const ravager = (enraged: boolean) =>
    draw(world({ enemies: [enemy(2, 160, 150, { enraged })] })).pen.fills;
  assert.equal(ravager(true).length, ravager(false).length);
});

test("an enraged ogre's steam is drawn with it by depth: a hero in front of it hides the puffs, one behind it does not", () => {
  /** Every fill and blit of a frame in the order they were drawn. */
  class OrderedPen extends RecordingPen {
    readonly order: (Fill | Blit)[] = [];
    override fillRect(x: number, y: number, w: number, h: number) {
      super.fillRect(x, y, w, h);
      this.order.push(this.fills.at(-1)!);
    }
    override drawImage(image: FakeImage, ...r: number[]) {
      super.drawImage(image, ...r);
      this.order.push(this.blits.at(-1)!);
    }
  }
  const frame = (enraged: boolean, heroY: number) => {
    const pen = new OrderedPen();
    shared.scene.draw(
      pen,
      world({
        heroes: [hero(1, 0, 160, heroY)],
        enemies: [enemy(2, 160, 150, { kind: "ogre", boss: true, enraged })],
      }),
      7,
    );
    return pen.order;
  };
  const key = (f: Fill) => JSON.stringify(f);
  const [heroSize, ogreSize] = [BRAKKA.sprite("idle0"), OGRE.sprite("idle")];
  assert.notEqual(heroSize.w, ogreSize.w);
  const sized = (sprite: Sprite) => (b: Fill | Blit) =>
    "image" in b && b.image.w === sprite.w && b.image.h === sprite.h;
  for (const [heroY, hides] of [
    [160, true],
    [140, false],
  ] as const) {
    const calm = new Set(
      frame(false, heroY)
        .filter((c) => "style" in c)
        .map(key),
    );
    const order = frame(true, heroY);
    // The puffs are the fills the calm frame lacks.
    const steam = order.flatMap((c, i) =>
      "style" in c && !calm.has(key(c)) ? [i] : [],
    );
    const mine = order.findIndex(sized(heroSize));
    const ogre = order.findIndex(sized(ogreSize));
    assert.ok(steam.length > 0 && mine >= 0 && ogre >= 0);
    // The steam follows the ogre it blows off, and the hero in front of it is drawn over the steam.
    assert.ok(steam.every((i) => i > ogre));
    assert.equal(
      steam.every((i) => i < mine),
      hides,
      `hero at ${heroY}`,
    );
    assert.equal(
      steam.every((i) => i > mine),
      !hides,
      `hero at ${heroY}`,
    );
  }
});

test("Vorhal draws as his own figure in every anim, his sigils glow under the figures and their pillars stand among them by depth, and nothing throws", () => {
  const vorhal = (more: Partial<EnemyView> = {}) =>
    enemy(3, 200, 150, { kind: "vorhal", boss: true, ...more });
  for (const anim of ENEMY_STATES)
    for (const animStep of [0, 30, 1e9, -3, 2.5, Number.NaN])
      assert.doesNotThrow(
        () => draw(world({ enemies: [vorhal({ anim, animStep })] })),
        `${anim} ${animStep}`,
      );
  // Enraged he burns but does not steam as an ogre does (nothing rises from his helm), and fallen he stands as before.
  for (const anim of ["idle", "windup", "cut1", "dead"] as const) {
    const drawn = (enraged: boolean) =>
      draw(world({ enemies: [vorhal({ enraged, anim, animStep: 5 })] }), 7).pen.fills; // prettier-ignore
    assert.deepEqual(drawn(true), drawn(false), anim);
  }
  // His own figure, burning red enraged.
  for (const enraged of [false, true])
    assert.deepEqual(
      draw(world({ enemies: [vorhal({ enraged, anim: "cast", animStep: 30 })] })).sprites[0]!.image.fills, // prettier-ignore
      fillsOf(VORHAL.sprite("cast"), { swap: enraged ? VORHAL_RAGE : undefined, flash: false, flip: false }), // prettier-ignore
    );
  // Brakka at `y`, `z` up, by a sigil at (160, 140) `age` steps old: where its sigil's and its pillar's blits fall
  // among the blits, and his.
  const scene = (
    age: number,
    y = 140,
    sigil = { x: 160, y: 140, age },
    z = 0,
  ) => {
    const { blits } = draw(world({ heroes: [hero(1, 0, 160, y, { z })], sigils: [sigil] })).pen; // prettier-ignore
    const of = (sprite: Sprite | undefined) =>
      sprite ? blits.findIndex((b) => isDeepStrictEqual(b.image.fills, fillsOf(sprite))) : -1; // prettier-ignore
    const idle = BRAKKA.sprite("idle0");
    return {
      blits,
      sigil: of(sigilSprite(age, 0)),
      pillar: of(pillarSprite(age, 0)),
      brakka: blits.findIndex((b) => b.image.w === idle.w && b.image.h === idle.h), // prettier-ignore
    };
  };
  // The sigil lies on the floor under him, on its place, through its glow.
  for (const age of [0, 20, SIGIL.delay - 1]) {
    const { blits, sigil, pillar, brakka } = scene(age);
    const s = sigilSprite(age, 0)!;
    assert.ok(sigil >= 0 && sigil < brakka, `${age}`);
    assert.deepEqual([blits[sigil]!.dx, blits[sigil]!.dy], [160 - s.ax, 140 - s.ay]); // prettier-ignore
    assert.equal(pillar, -1);
  }
  // Its pillar stands on it among the figures: drawn after one behind it or on its very row (engulfing him), before
  // one in front.
  const burning = SIGIL.delay + 10;
  for (const [y, after] of [
    [132, true],
    [140, true],
    [146, false],
  ] as const) {
    const { blits, sigil, pillar, brakka } = scene(burning, y);
    const p = pillarSprite(burning, 0)!;
    assert.ok(pillar >= 0 && sigil === -1, `${y}`);
    assert.equal(pillar > brakka, after, `${y}`);
    assert.deepEqual([blits[pillar]!.dx, blits[pillar]!.dy], [160 - p.ax, 140 - p.ay]); // prettier-ignore
  }
  // It burns whatever is over its row too: Brakka in the air above it is engulfed, not drawn in front of it.
  for (const z of [1, 20, 36]) {
    const { pillar, brakka } = scene(burning, 140, { x: 160, y: 140, age: burning }, z); // prettier-ignore
    assert.ok(pillar > brakka && brakka >= 0, `${z}`);
  }
  // Burnt out, nothing is left; an odd age or place draws nothing amiss.
  const bare = draw(world({ heroes: [hero(1, 0, 160, 140)] })).pen.blits.length;
  assert.equal(scene(SIGIL.delay + SIGIL.burn).blits.length, bare);
  for (const age of [-3, 1.5, Number.NaN, 1e9, Infinity])
    assert.doesNotThrow(() => scene(age));
  for (const odd of [Number.NaN, -50, 1e9])
    assert.doesNotThrow(() => scene(burning, 140, { x: odd, y: odd, age: burning })); // prettier-ignore
});
