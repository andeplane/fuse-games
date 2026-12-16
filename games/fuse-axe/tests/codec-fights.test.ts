import test from "node:test";
import assert from "node:assert/strict";
import {
  LEFT,
  RIGHT,
  UP,
  decodeWorld,
  encodeWorld,
  step,
} from "../src/engine/index.js";
import {
  BUFFER_STEPS,
  ENEMY_MAX,
  FLOOR_BOTTOM,
  FLOOR_TOP,
  FX_LIFE,
  FX_MAX,
  HEAVY_HITSTOP,
  HERO_HP,
  JUGGLE_HITS,
  JUGGLE_WINDOW,
  LIVES,
  RESPAWN_INVULN,
  RUN_GAP,
  RUN_TAP,
  STAGE_LENGTH,
  VIEW_H,
  px,
} from "../src/engine/tuning.js";
import { RUST, ASH, thinkingLimit, fight, mash } from "./fight-fixture.js";

test("a world mid-fight survives the checkpoint whole, and fights on from it identically", () => {
  const world = fight();
  const back = decodeWorld(structuredClone(encodeWorld(world)));
  assert.deepEqual(back, world);
  let restored = back!,
    straight = world;
  for (let index = 0; index < 240; index++) {
    restored = step(restored, mash(restored));
    straight = step(straight, mash(straight));
  }
  assert.deepEqual(restored, straight);
  // Rhea's finisher knocked her ravager down too, and the fight went on.
  assert.ok(straight.heroes.every((hero) => hero.knockdowns > 0));
  assert.ok(straight.heroes.some((h, i) => h.damage > world.heroes[i]!.damage));
});

test("a mid-fight world with a corrupt hero, enemy, spark or id is refused whole", () => {
  const good = encodeWorld(fight()) as unknown[];
  const now = good[1] as number,
    nextId = good[3] as number;
  const broken = (change: (fields: unknown[]) => void) => {
    const copy = structuredClone(good);
    change(copy);
    return decodeWorld(copy);
  };
  const hero = (f: unknown[], index = 0) => (f[5] as unknown[][])[index]!;
  const enemies = (f: unknown[]) => f[6] as unknown[][];
  const enemy = (f: unknown[], index = 0) => enemies(f)[index]!;
  const sparks = (f: unknown[]) => f[7] as unknown[][];
  /** `count` enemies, every one a copy of the first with ids from 3 up and `nextId` past them. */
  const crowd = (f: unknown[], count: number) => {
    f[6] = Array.from({ length: count }, (_, index) => {
      const copy = [...enemy(f)];
      copy[0] = 3 + index;
      return copy;
    });
    f[3] = 3 + count;
    for (const each of f[5] as unknown[][]) each[16] = [];
  };
  const firstEnemy = enemy(good)[0] as number,
    lastEnemy = enemies(good).at(-1)![0] as number,
    brakka = HERO_HP.brakka,
    thinking = thinkingLimit;
  /** The first hero's double tap: its side, the last step it counts and the run waiting. */
  const tapped = (
    f: unknown[],
    { tap, until, buf }: { tap: number; until: number; buf: number },
  ) => Object.assign(hero(f), { 24: tap, 25: until, 26: buf });
  const TAP = Math.max(RUN_TAP, RUN_GAP);
  /** The first hero in `state` with `hp` and `lives`. */
  const life = (
    f: unknown[],
    state: string,
    { hp, lives }: { hp: number; lives: number },
  ) => Object.assign(hero(f), { 10: state, 19: hp, 20: lives });
  assert.ok(lastEnemy > firstEnemy && sparks(good).length > 1);

  // The edges the rules reach are kept.
  for (const [what, change] of [
    ["an Attack just buffered", (f) => (hero(f)[13] = BUFFER_STEPS)],
    ["a knockdown's hit-stop", (f) => (hero(f)[15] = now + HEAVY_HITSTOP)],
    ["an enemy at full health", (f) => (enemy(f)[8] = ASH)],
    [
      "a rust enemy at its full health",
      (f) => ((enemy(f)[8] = RUST), (enemy(f)[12] = 1)),
    ],
    ["the most enemies", (f) => crowd(f, ENEMY_MAX)],
    ["the most sparks", (f) => (f[7] = Array(FX_MAX).fill(sparks(f)[0]))],
    ["a spark on its last step", (f) => (sparks(f)[0]![4] = now - FX_LIFE + 1)],
    ["a hero at full health", (f) => (hero(f)[19] = brakka)],
    ["a goal at the road's start", (f) => (enemy(f)[13] = 0)],
    ["a goal at the road's end", (f) => (enemy(f)[13] = STAGE_LENGTH)],
    ["a depth goal at the floor's far edge", (f) => (enemy(f)[14] = FLOOR_TOP)],
    [
      "a depth goal at the floor's near edge",
      (f) => (enemy(f)[14] = FLOOR_BOTTOM),
    ],
    [
      "a hero flying from the last blow",
      (f) => life(f, "knockdown", { hp: 0, lives: 1 }),
    ],
    [
      "a hero fallen with a life left",
      (f) => life(f, "dead", { hp: 0, lives: 1 }),
    ],
    [
      "a hero fallen on the first life",
      (f) => life(f, "dead", { hp: 0, lives: LIVES - 1 }),
    ],
    // Fallen on its last life, it lies `RESPAWN_DELAY` steps before it is out.
    [
      "a hero fallen on its last life",
      (f) => life(f, "dead", { hp: 0, lives: 0 }),
    ],
    ["a hero out", (f) => life(f, "out", { hp: 0, lives: 0 })],
    [
      "a hero dropping back in",
      (f) => life(f, "respawn", { hp: brakka, lives: 2 }),
    ],
    [
      "a hero dropping in on its last life",
      (f) => life(f, "respawn", { hp: 1, lives: 1 }),
    ],
    [
      "a hero flying from its last life's blow",
      (f) => life(f, "knockdown", { hp: 0, lives: 1 }),
    ],
    ["the longest blink", (f) => (hero(f)[21] = now + RESPAWN_INVULN)],
    [
      "a run of hits short of a knockdown",
      (f) => (
        (hero(f)[22] = JUGGLE_HITS - 1),
        (hero(f)[23] = now + JUGGLE_WINDOW)
      ),
    ],
    [
      "a tap just pressed",
      (f) => tapped(f, { tap: LEFT, until: now + RUN_TAP, buf: 0 }),
    ],
    [
      "a tap waiting for its second",
      (f) => tapped(f, { tap: RIGHT, until: now + RUN_GAP, buf: 0 }),
    ],
    [
      "a double tap waiting to run",
      (f) => tapped(f, { tap: RIGHT, until: 0, buf: BUFFER_STEPS }),
    ],
    ["an enemy going for a hero", (f) => (enemy(f)[15] = hero(f, 1)[0])],
    ["an enemy's longest pause", (f) => (enemy(f)[16] = now + thinking)],
  ] as [string, (fields: unknown[]) => void][])
    assert.ok(broken(change), what);

  for (const [what, change] of [
    ["a fourth swing", (f) => (hero(f)[10] = "attack4")],
    ["an Attack buffered too long", (f) => (hero(f)[13] = BUFFER_STEPS + 1)],
    ["a negative Jump buffer", (f) => (hero(f)[14] = -1)],
    ["a fractional Jump buffer", (f) => (hero(f)[14] = 0.5)],
    [
      "a hero's hit-stop past the longest",
      (f) => (hero(f)[15] = now + HEAVY_HITSTOP + 1),
    ],
    ["a negative hit-stop", (f) => (hero(f)[15] = -1)],
    ["struck not a list", (f) => (hero(f)[16] = firstEnemy)],
    ["struck out of order", (f) => (hero(f)[16] = [lastEnemy, firstEnemy])],
    ["an enemy struck twice", (f) => (hero(f)[16] = [firstEnemy, firstEnemy])],
    ["a hero struck", (f) => (hero(f)[16] = [hero(f, 1)[0]])],
    ["struck an id not yet issued", (f) => (hero(f)[16] = [nextId])],
    ["struck id 0", (f) => (hero(f)[16] = [0])],
    [
      "more struck than the most enemies",
      (f) => {
        crowd(f, ENEMY_MAX);
        f[3] = 100;
        hero(f)[16] = Array.from(
          { length: ENEMY_MAX + 1 },
          (_, index) => 3 + index,
        );
      },
    ],
    ["negative damage", (f) => (hero(f)[17] = -1)],
    ["a hero past full health", (f) => (hero(f)[19] = brakka + 1)],
    ["negative hero hp", (f) => (hero(f)[19] = -1)],
    ["a hero swinging with no hp", (f) => (hero(f)[19] = 0)],
    ["a fallen hero with hp", (f) => life(f, "dead", { hp: 1, lives: 1 })],
    ["a fourth life", (f) => (hero(f)[20] = LIVES + 1)],
    ["a hero swinging with no life", (f) => (hero(f)[20] = 0)],
    ["a hero out with a life left", (f) => life(f, "out", { hp: 0, lives: 1 })],
    [
      "a hero fallen with every life",
      (f) => life(f, "dead", { hp: 0, lives: LIVES }),
    ],
    [
      "a hero dropping in with no life",
      (f) => life(f, "respawn", { hp: brakka, lives: 0 }),
    ],
    [
      "a hero dropping in with no hp",
      (f) => life(f, "respawn", { hp: 0, lives: 2 }),
    ],
    [
      "a hero flying with no life",
      (f) => life(f, "knockdown", { hp: 0, lives: 0 }),
    ],
    ["a blink too long", (f) => (hero(f)[21] = now + RESPAWN_INVULN + 1)],
    ["a run of hits past a knockdown", (f) => (hero(f)[22] = JUGGLE_HITS)],
    ["a run of hits too long", (f) => (hero(f)[23] = now + JUGGLE_WINDOW + 1)],
    ["a tap of Up", (f) => tapped(f, { tap: UP, until: now, buf: 0 })],
    [
      "a tap of both sides",
      (f) => tapped(f, { tap: LEFT | RIGHT, until: now, buf: 0 }),
    ],
    [
      "a tap counting too long",
      (f) => tapped(f, { tap: LEFT, until: now + TAP + 1, buf: 0 }),
    ],
    ["a negative tap step", (f) => tapped(f, { tap: LEFT, until: -1, buf: 0 })],
    [
      "a run buffered too long",
      (f) => tapped(f, { tap: LEFT, until: 0, buf: BUFFER_STEPS + 1 }),
    ],
    ["a run with no side", (f) => tapped(f, { tap: 0, until: 0, buf: 1 })],
    [
      "a tap step with no tap",
      (f) => tapped(f, { tap: 0, until: now, buf: 0 }),
    ],
    ["a fractional knockdown tally", (f) => (hero(f)[18] = 1.5)],
    ["knockdowns as text", (f) => (hero(f)[18] = "1")],
    ["enemies not a list", (f) => (f[6] = {})],
    ["more than the most enemies", (f) => crowd(f, ENEMY_MAX + 1)],
    ["an enemy not a tuple", (f) => (enemies(f)[0] = 7 as never)],
    ["an enemy field short", (f) => enemy(f).pop()],
    ["an enemy field over", (f) => enemy(f).push(0)],
    ["an unknown enemy", (f) => (enemy(f)[1] = "wyvern")],
    ["an enemy off the road", (f) => (enemy(f)[2] = STAGE_LENGTH + px(400))],
    ["an enemy between sub-units", (f) => (enemy(f)[3] = px(140) + 0.5)],
    ["an enemy under the floor", (f) => (enemy(f)[4] = -1)],
    ["an enemy too fast", (f) => (enemy(f)[5] = px(17))],
    ["an enemy rising too fast", (f) => (enemy(f)[6] = -px(17))],
    ["an enemy facing nowhere", (f) => (enemy(f)[7] = 0)],
    ["an enemy past full health", (f) => (enemy(f)[8] = ASH + 1)],
    ["an ash enemy at rust health", (f) => (enemy(f)[8] = RUST)],
    ["an unknown tier", (f) => (enemy(f)[12] = 3)],
    ["a tier as text", (f) => (enemy(f)[12] = "0")],
    ["an enemy's goal off the road", (f) => (enemy(f)[13] = -px(400))],
    ["an enemy's goal between sub-units", (f) => (enemy(f)[13] = 0.5)],
    ["negative hp", (f) => (enemy(f)[8] = -1)],
    [
      "an enemy's depth goal off the screen",
      (f) => (enemy(f)[14] = px(VIEW_H) + 1),
    ],
    // A walk toward a goal the rules never set would never end.
    ["a goal behind the road", (f) => (enemy(f)[13] = -1)],
    ["a goal past the road's end", (f) => (enemy(f)[13] = STAGE_LENGTH + 1)],
    ["a depth goal above the floor", (f) => (enemy(f)[14] = FLOOR_TOP - 1)],
    ["a depth goal below the floor", (f) => (enemy(f)[14] = FLOOR_BOTTOM + 1)],
    ["a depth goal at the top of the screen", (f) => (enemy(f)[14] = 0)],
    ["an enemy going for an enemy", (f) => (enemy(f)[15] = lastEnemy)],
    ["an enemy going for an id not issued", (f) => (enemy(f)[15] = nextId)],
    ["an enemy going for half a hero", (f) => (enemy(f)[15] = 1.5)],
    ["an enemy's pause too long", (f) => (enemy(f)[16] = now + thinking + 1)],
    ["an unknown enemy state", (f) => (enemy(f)[9] = "sleep")],
    ["a negative enemy timer", (f) => (enemy(f)[10] = -1)],
    [
      "an enemy's hit-stop past the longest",
      (f) => (enemy(f)[11] = now + HEAVY_HITSTOP + 1),
    ],
    ["enemies out of order", (f) => enemies(f).reverse()],
    ["a repeated enemy id", (f) => (enemy(f, 1)[0] = enemy(f)[0])],
    ["an enemy with a hero's id", (f) => (enemy(f)[0] = hero(f, 1)[0])],
    ["an enemy id not yet issued", (f) => (f[3] = lastEnemy)],
    ["sparks not a list", (f) => (f[7] = 1)],
    [
      "more than the most sparks",
      (f) => (f[7] = Array(FX_MAX + 1).fill(sparks(f)[0])),
    ],
    ["a spark not a tuple", (f) => (sparks(f)[0] = "hit" as never)],
    ["an unknown spark", (f) => (sparks(f)[0]![0] = "boom")],
    ["a spark between sub-units", (f) => (sparks(f)[0]![3] = px(28) + 0.5)],
    ["a spark from the future", (f) => (sparks(f).at(-1)![4] = now + 1)],
    ["a spark past its life", (f) => (sparks(f)[0]![4] = now - FX_LIFE)],
    [
      "sparks newest first",
      (f) =>
        (f[7] = [
          [...sparks(f)[0]!.slice(0, 4), now],
          [...sparks(f)[0]!.slice(0, 4), now - 1],
        ]),
    ],
  ] as [string, (fields: unknown[]) => void][])
    assert.equal(broken(change), undefined, what);
});
