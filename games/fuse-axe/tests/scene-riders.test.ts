import test from "node:test";
import assert from "node:assert/strict";
import type { EnemyKind, MountAnim, MountView } from "../src/engine/view.js";
import {
  CLAWBEAK,
  CLAWBEAK_STEPS,
  DRAKE_STEPS,
  MOUNT_STATES,
} from "../src/engine/view-kit.js";
import {
  heroFrame,
  mountFrame,
  riderFrame,
} from "../src/render/art/animate.js";
import { BRAKKA } from "../src/render/art/brakka.js";
import { CAPTAIN, type CaptainFrame } from "../src/render/art/captain.js";
import {
  DRAKE_DIPS,
  DRAKE_FIGURE,
  type DrakeFrame,
} from "../src/render/art/drake.js";
import {
  CLAWBEAK_DIPS,
  CLAWBEAK_FIGURE,
  type ClawbeakFrame,
} from "../src/render/art/clawbeak.js";
import { RAVAGER, RAVAGER_TIERS } from "../src/render/art/ravager.js";
import { flipSprite, type Sprite } from "../src/render/pixel/sprite.js";
import {
  ENEMY_ART,
  TELEGRAPH,
  shadowRadius,
  SHADOW_RX,
} from "../src/render/scene.js";
import { fillsOf, hero, enemy, world, draw } from "./scene-fixture.js";

test("a beast draws its own art on its feet, its rider astride the saddle over it, sinking as the saddle dips, in the beast's one shadow", () => {
  const beast = (more: Partial<MountView> = {}): MountView => ({
    ...{ id: 9, kind: "clawbeak", x: 150, y: 140, z: 0, facing: 1 },
    ...{ anim: "idle", animStep: 0, rider: { kind: "enemy", id: 2 }, ...more },
  });
  const seated = { anim: "ride", mounted: true, z: CLAWBEAK.saddle } as const;
  const ride = RAVAGER.sprite("ride");
  const anchorX = (s: Sprite, flip: boolean) =>
    flip ? flipSprite(s).ax : s.ax;
  // Out of the wind-up's blink, every anim at steps through its strips, facing either way.
  for (const anim of MOUNT_STATES)
    for (const animStep of [21, 27, 40, 64, 100])
      for (const facing of [1, -1] as const) {
        const flip = facing < 0;
        const { sprites, shadows } = draw(
          world({
            enemies: [enemy(2, 150, 140, { ...seated, facing })],
            mounts: [beast({ anim, animStep, facing })],
          }),
        );
        const frame = mountFrame("clawbeak", anim, animStep) as ClawbeakFrame;
        const art = CLAWBEAK_FIGURE.sprite(frame);
        const label = `${anim} ${animStep} ${facing}`;
        // The beast first, its feet on its floor position; its rider after it, its feet on the saddle point.
        const [body, rider] = sprites;
        assert.deepEqual(body!.image.fills, fillsOf(art, { flash: false, flip }), label); // prettier-ignore
        assert.deepEqual([body!.dx + anchorX(art, flip), body!.dy + art.ay], [150, 140], label); // prettier-ignore
        assert.deepEqual(rider!.image.fills, fillsOf(ride, { flash: false, flip }), label); // prettier-ignore
        assert.equal(rider!.dx + anchorX(ride, flip), 150, label);
        const saddle = 140 - CLAWBEAK.saddle + CLAWBEAK_DIPS[frame];
        assert.equal(rider!.dy + ride.ay, saddle, label);
        // One shadow, the beast's, a third wider than a body's: the rider casts none of its own.
        assert.equal(shadows.length, 1, label);
        assert.equal(shadows[0]!.image.w, 2 * Math.round((SHADOW_RX * 4) / 3) + 1); // prettier-ignore
      }
  // The strut's dip lowers the rider with the saddle.
  const walking = (animStep: number) =>
    draw(world({ enemies: [enemy(2, 150, 140, seated)], mounts: [beast({ anim: "walk", animStep })] })).sprites[1]!.dy; // prettier-ignore
  assert.equal(walking(0), walking(5) + 1);
  // A rider whose beast is not in the view (or is another's) fails safe: it stays at the height the view gives it, in a
  // shadow of its own, not hanging in the air with none.
  const strays = [
    [],
    [beast({ rider: { kind: "enemy", id: 3 } })],
    [beast({ rider: { kind: "hero", id: 2 } })],
  ];
  for (const mounts of strays) {
    const { sprites, shadows } = draw(world({ enemies: [enemy(2, 150, 140, seated)], mounts })); // prettier-ignore
    assert.equal(sprites.at(-1)!.dy + ride.ay, 140 - CLAWBEAK.saddle);
    const own = shadows.filter((s) => s.image.w === 2 * shadowRadius(CLAWBEAK.saddle) + 1); // prettier-ignore
    assert.equal(own.length, 1, "the rider's own shadow");
  }
});

test("a hero rides as an enemy does: astride the saddle, sinking with the beast's dip, doing what its beast does, in the beast's one shadow, facing either way, a hop and all", () => {
  const seated = { anim: "ride", mounted: true, z: CLAWBEAK.saddle } as const;
  const beast = (more: Partial<MountView> = {}): MountView => ({
    ...{ id: 9, kind: "clawbeak", x: 150, y: 140, z: 0, facing: 1 },
    ...{ anim: "idle", animStep: 0, rider: { kind: "hero", id: 1 }, ...more },
  });
  const anchorX = (s: Sprite, flip: boolean) =>
    flip ? flipSprite(s).ax : s.ax;
  for (const anim of MOUNT_STATES)
    // Out of the wind-up's blink, every anim at steps through its strips, facing either way.
    for (const animStep of [21, 27, 40, 64, 100])
      for (const facing of [1, -1] as const) {
        const flip = facing < 0;
        const rider = hero(1, 0, 150, 140, { ...seated, facing });
        const { sprites, shadows } = draw(
          world({ heroes: [rider], mounts: [beast({ anim, animStep, facing })] }), // prettier-ignore
        );
        const frame = mountFrame("clawbeak", anim, animStep) as ClawbeakFrame;
        const label = `${anim} ${animStep} ${facing}`;
        // The beast first, its rider after it, in the hero's own colours and in the frame its beast's anim calls for
        // (`riderFrame`), its feet on the saddle point.
        const [body, sat] = sprites;
        const art = CLAWBEAK_FIGURE.sprite(frame);
        const ride = BRAKKA.sprite(riderFrame(anim, animStep));
        assert.deepEqual(body!.image.fills, fillsOf(art, { flash: false, flip }), label); // prettier-ignore
        assert.deepEqual(sat!.image.fills, fillsOf(ride, { flip }), label);
        assert.equal(sat!.dx + anchorX(ride, flip), 150, label);
        const saddle = 140 - CLAWBEAK.saddle + CLAWBEAK_DIPS[frame];
        assert.equal(sat!.dy + ride.ay, saddle, label);
        // One shadow, the beast's: the rider casts none of its own.
        assert.equal(shadows.length, 1, label);
      }
  // A rider whose beast is not in the view (or is another's) fails safe: it sits (`heroFrame`) at the height the view
  // gives it, in a shadow of its own, not hanging in the air with none.
  const sitting = BRAKKA.sprite(heroFrame("brakka", "ride", 0));
  const strays = [[], [beast({ rider: { kind: "enemy", id: 1 } })], [beast({ rider: { kind: "hero", id: 2 } })]]; // prettier-ignore
  for (const mounts of strays) {
    const { sprites, shadows } = draw(world({ heroes: [hero(1, 0, 150, 140, seated)], mounts })); // prettier-ignore
    assert.deepEqual(sprites.at(-1)!.image.fills, fillsOf(sitting, {}));
    assert.equal(sprites.at(-1)!.dy + sitting.ay, 140 - CLAWBEAK.saddle);
    const own = shadows.filter((s) => s.image.w === 2 * shadowRadius(CLAWBEAK.saddle) + 1); // prettier-ignore
    assert.equal(own.length, 1, "the rider's own shadow");
  }
});

test("a beast blinks as its tail winds up, coiling, and lashes with the ring in its own frame; any anim or kind draws one beast", () => {
  const beast = (more: Partial<MountView> = {}): MountView => ({
    ...{ id: 9, kind: "clawbeak", x: 150, y: 140, z: 0, facing: 1 },
    ...{ anim: "sweep", animStep: 0, rider: null, ...more },
  });
  const fills = (more: Partial<MountView>) =>
    draw(world({ mounts: [beast(more)] })).sprites[0]!.image.fills;
  const { windup } = CLAWBEAK_STEPS;
  const art = (frame: ClawbeakFrame, flash: boolean) =>
    fillsOf(CLAWBEAK_FIGURE.sprite(frame), { flash, flip: false });
  // Blinking every `TELEGRAPH` steps through the wind-up, from its first step to its last, then lashing unlit.
  assert.deepEqual(fills({ animStep: 0 }), art("coil1", true));
  assert.deepEqual(fills({ animStep: TELEGRAPH }), art("coil1", false));
  assert.deepEqual(fills({ animStep: windup - 1 }), art("coil2", true));
  assert.deepEqual(fills({ animStep: windup }), art("lash", false));
  // The ring is the sprite's own: nothing else is drawn for it.
  const { sprites, pen } = draw(
    world({ mounts: [beast({ animStep: windup })] }),
  );
  assert.equal(sprites.length, 1);
  assert.deepEqual(
    pen.fills.filter((f) => f.style === "#f4f8ff"),
    [],
  );
  // Every anim at any step, facing either way, and a kind from a build with more of them, draws one beast.
  const odd = JSON.parse('"wyvern"') as MountView["kind"];
  for (const anim of MOUNT_STATES)
    for (const animStep of [0, 7, 21, 1e9, -3, 2.5, Number.NaN])
      for (const kind of ["clawbeak", "drake", odd] as const) {
        const more = { anim, animStep, kind, facing: -1 as const };
        const { sprites } = draw(world({ mounts: [beast(more)] }));
        assert.equal(sprites.length, 1);
      }
  assert.deepEqual(fills({ kind: odd, anim: "idle" }), fills({ anim: "idle" }));
});

test("an ember drake draws from its own art, blinking as it inhales; its flame is one jet from its jaws to the front, drawn at its depth", () => {
  const drake = (more: Partial<MountView> = {}): MountView => ({
    ...{ id: 9, kind: "drake", x: 150, y: 140, z: 0, facing: 1 },
    ...{ anim: "breathe", animStep: 0, rider: null, ...more },
  });
  const look = (more: Partial<MountView>) =>
    draw(world({ mounts: [drake(more)] })).sprites[0]!.image.fills;
  const art = (frame: DrakeFrame, flash: boolean) =>
    fillsOf(DRAKE_FIGURE.sprite(frame), { flash, flip: false });
  assert.deepEqual(look({}), art("inhale1", true));
  assert.deepEqual(look({ animStep: TELEGRAPH }), art("inhale1", false));
  assert.deepEqual(look({ animStep: DRAKE_STEPS.inhale }), art("blast0", false)); // prettier-ignore
  // The jet (`drake-fx.ts`) is drawn once the flame is out, nothing while it inhales; at the drake's depth, over a
  // hero further up the floor in its lane, under one in front of it.
  const jets = (animStep: number) =>
    draw(world({ mounts: [drake({ animStep })] })).sprites.length - 1;
  assert.deepEqual([jets(DRAKE_STEPS.inhale - 1), jets(DRAKE_STEPS.inhale + 20)], [0, 1]); // prettier-ignore
  const flaming = drake({ animStep: DRAKE_STEPS.inhale + 20 });
  const [behind, before] = [hero(1, 0, 200, 136), hero(2, 1, 210, 144)];
  const { sprites } = draw(world({ heroes: [behind, before], mounts: [flaming] })); // prettier-ignore
  // In order: the hero behind, the drake, its jet, the hero in front.
  assert.equal(sprites.length, 4);
  assert.deepEqual(sprites[0]!.image.fills, fillsOf(BRAKKA.sprite("idle0"), {})); // prettier-ignore
  assert.deepEqual(sprites[1]!.image.fills, look(flaming));
  assert.notDeepEqual(sprites[3]!.image.fills, sprites[2]!.image.fills);
  assert.equal(sprites[3]!.dy + BRAKKA.sprite("idle0").ay, 144);
  // Any step of any anim, odd ones too, draws the drake and never throws.
  for (const anim of MOUNT_STATES)
    for (const step of [0, 40, 79, 1e9, -3, 2.5, Number.NaN, Infinity])
      assert.ok(draw(world({ mounts: [drake({ anim, animStep: step })] })).sprites.length >= 1); // prettier-ignore
});

test("the captain draws from his own art in his own colours, and in the saddle does what his drake's anim says: sits, or draws back and thrusts", () => {
  const boss = enemy(3, 150, 140, { kind: "captain", tier: 2, boss: true });
  const captain = (frame: CaptainFrame) =>
    fillsOf(CAPTAIN.sprite(frame), { flash: false, flip: false });
  // On foot: his own figure whatever his palette, staggering in his own frame.
  for (const tier of [0, 1, 2] as const)
    assert.deepEqual(draw(world({ enemies: [{ ...boss, tier }] })).sprites[0]!.image.fills, captain("idle")); // prettier-ignore
  assert.deepEqual(draw(world({ enemies: [{ ...boss, anim: "stagger" }] })).sprites[0]!.image.fills, captain("stagger")); // prettier-ignore
  // On his drake: the frame his beast's anim and step say, on its saddle as it dips, over it.
  const ridden = (
    anim: MountAnim,
    animStep: number,
    kind: EnemyKind = "captain",
  ) =>
    // prettier-ignore
    draw(
      world({
        enemies: [{ ...boss, kind, anim: "ride", animStep: 90, mounted: true, z: CLAWBEAK.saddle }], // prettier-ignore
        mounts: [{ id: 9, kind: "drake", x: 150, y: 140, z: 0, facing: 1, anim, animStep, rider: { kind: "enemy", id: 3 } }], // prettier-ignore
      }),
    ).sprites;
  const { lanceWindup, lance } = DRAKE_STEPS;
  for (const [anim, animStep, frame, under] of [
    ["walk", 0, "ride", "walk0"],
    ["breathe", 30, "ride", mountFrame("drake", "breathe", 30)],
    ["lance", 0, "ridewindup", "crouch"],
    ["lance", lanceWindup - 1, "ridewindup", "crouch"],
    ["lance", lanceWindup, "ridethrust", "brace"],
    ["lance", lance - 1, "ridethrust", "brace"],
  ] as const) {
    // The drake first (its flame after it, if it breathes one), then its rider over it.
    const rider = ridden(anim, animStep).at(-1)!;
    assert.deepEqual(rider.image.fills, captain(frame), `${anim} ${animStep}`);
    const seat = CAPTAIN.sprite(frame).ay;
    assert.equal(rider.dy + seat, 140 - CLAWBEAK.saddle + DRAKE_DIPS[under as DrakeFrame], `${anim} ${animStep}`); // prettier-ignore
  }
  assert.deepEqual([0, 1, 2].map((tier) => ENEMY_ART.captain.tiers[tier as 0]), [undefined, undefined, undefined]); // prettier-ignore
  // Another rider of the drake's lance (none the rules make) sits; any anim at any step draws, never throwing.
  const sat = ridden("lance", lance - 1, "ravager").at(-1)!;
  assert.deepEqual(sat.image.fills, fillsOf(RAVAGER.sprite("ride"), { swap: RAVAGER_TIERS.violet, flash: false, flip: false })); // prettier-ignore
  for (const anim of MOUNT_STATES)
    for (const animStep of [0, 23, 24, 1e9, -3, 2.5, Number.NaN, Infinity])
      assert.ok(ridden(anim, animStep).length >= 2, `${anim} ${animStep}`);
});
