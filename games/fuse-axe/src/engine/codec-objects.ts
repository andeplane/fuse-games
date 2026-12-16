import {
  FX_LIFE,
  ITEM_KINDS,
  ITEM_LIFE,
  SIGIL_LIFE,
  SPELLS,
} from "./tuning.js";
import {
  FX_KINDS,
  type Fx,
  type Item,
  type Sigil,
  type Spell,
  type World,
} from "./world.js";
import {
  int,
  record,
  oneOf,
  ascending,
  ID,
  COUNT,
  X,
  Y,
  Z,
  SPEED,
  GOAL_X,
  GOAL_Y,
  POTS,
} from "./codec-fields.js";

export const fx = record<Fx>({
  kind: oneOf(FX_KINDS),
  x: X,
  y: Y,
  z: Z,
  born: COUNT,
});

/** An item lies on the road and in the floor band, and one that has landed is still. */
export const item = record<Item>(
  {
    id: ID,
    kind: oneOf(ITEM_KINDS),
    x: GOAL_X,
    y: GOAL_Y,
    z: Z,
    vz: SPEED,
    born: COUNT,
  },
  (value) => value.z > 0 || value.vz === 0,
);

export const spell = record<Spell>({
  hero: ID,
  level: int(1, POTS),
  born: COUNT,
});

/** A sigil of Vorhal's lies on the road and in the floor band, its pillar not yet burned out. */
export const sigil = record<Sigil>({
  x: GOAL_X,
  y: GOAL_Y,
  timer: int(0, SIGIL_LIFE - 1),
});

/**
 * The spells: one for each hero casting (`cast`) and none for anyone else, in the order they were cast (a step's in
 * hero id order), each of a level its hero's kind has, cast no later than now and still playing.
 */
export function spellsKept(value: World): boolean {
  const heroes = new Map(value.heroes.map((each) => [each.id, each]));
  return (
    value.spells.every((each, index) => {
      const hero = heroes.get(each.hero),
        before = value.spells[index - 1],
        level = hero && SPELLS[hero.kind].levels[each.level - 1];
      return (
        hero?.state === "cast" &&
        level !== undefined &&
        each.born <= value.step &&
        value.step - each.born < level.steps &&
        (!before ||
          each.born > before.born ||
          (each.born === before.born && each.hero > before.hero))
      );
    }) &&
    new Set(value.spells.map((each) => each.hero)).size ===
      value.spells.length &&
    value.spells.length ===
      value.heroes.filter((each) => each.state === "cast").length
  );
}

export function worldObjectsKept(
  value: World,
  enemyId: (id: number) => boolean,
  enemyIds: ReadonlySet<number>,
) {
  return (
    value.fx.every(
      (each, index) =>
        each.born <= value.step &&
        value.step - each.born < FX_LIFE &&
        (index === 0 || each.born >= value.fx[index - 1]!.born),
    ) &&
    ascending(value.items, (each) => each.id) &&
    value.items.every(
      (each) =>
        enemyId(each.id) &&
        !enemyIds.has(each.id) &&
        each.born <= value.step &&
        value.step - each.born < ITEM_LIFE &&
        (each.kind === "pot" || value.camp),
    )
  );
}
