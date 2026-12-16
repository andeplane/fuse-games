import {
  CAPACITY,
  ENEMY_MAX,
  FX_MAX,
  GO_STEPS,
  ITEM_MAX,
  MOUNT_MAX,
  SIGIL_MAX,
} from "./tuning.js";
import { STAGES, planOf, waveSpawns, type ImpCue } from "./stages.js";
import { type World } from "./world.js";
import {
  int,
  record,
  oneOf,
  list,
  ascending,
  most,
  BEYOND,
  ID,
  COUNT,
} from "./codec-fields.js";
import { hero, heroesKept } from "./codec-hero.js";
import { enemy, enemiesKept } from "./codec-enemy.js";
import { mount, mountsKept } from "./codec-mounts.js";
import {
  item,
  fx,
  sigil,
  spell,
  spellsKept,
  worldObjectsKept,
} from "./codec-objects.js";

/**
 * The waves. Before the first nothing has begun and the camera is short of its trigger. Once one has, it began no
 * later than now, the camera stands at or past its trigger and short of the next one's (which would have begun it),
 * and no more of its spawns have entered than the party's wave holds: a locked wave holds the camera at its trigger,
 * an unlocked one has all its spawns in. No GO runs longer than one starting now.
 */
function wavesKept(value: World): boolean {
  const { waves } = planOf(value),
    latest = waves[value.wave - 1],
    next = waves[value.wave];
  if (value.goUntil > value.step + GO_STEPS) return false;
  // Camp has no wave, so nothing begins there.
  if (!latest)
    return (
      !value.locked &&
      value.waveStep === 0 &&
      value.spawned === 0 &&
      value.goUntil === 0 &&
      (!next || value.camX < next.at)
    );
  const count = waveSpawns(latest, value.heroes.length).length;
  return (
    value.waveStep <= value.step &&
    value.camX >= latest.at &&
    (value.locked
      ? value.camX === latest.at && value.spawned <= count
      : value.spawned === count && (!next || value.camX < next.at))
  );
}

/**
 * The grabs and throws: every enemy `held` is in the hands of a hero mid-grab, and every hero mid-grab holds exactly
 * one; a `thrown` one was thrown by a hero in the world; no other enemy has a holder.
 */
function holdsKept(value: World): boolean {
  const heroes = new Map(value.heroes.map((each) => [each.id, each.state])),
    held = value.enemies.filter((each) => each.state === "held");
  return (
    value.enemies.every((each) =>
      each.state === "held"
        ? heroes.get(each.holder) === "grab"
        : each.state === "thrown"
          ? heroes.has(each.holder)
          : each.holder === 0,
    ) &&
    new Set(held.map((each) => each.holder)).size === held.length &&
    held.length === value.heroes.filter((each) => each.state === "grab").length
  );
}

/**
 * Everything along the road is within the world's own stage: the camera short of its end, no more waves begun or imps
 * sent than it has, every figure and spark no further outside the road than `BEYOND`, and every goal, item and sigil
 * on it.
 */
function onRoad(value: World): boolean {
  const { length, cameraEnd, waves, imps } = planOf(value),
    x = (each: { x: number }) => each.x <= length + BEYOND;
  return (
    value.camX <= cameraEnd &&
    value.wave <= waves.length &&
    value.impsSent <= imps.length &&
    value.heroes.every(x) &&
    value.enemies.every((each) => x(each) && each.goal <= length) &&
    value.mounts.every((each) => x(each) && each.goal <= length) &&
    value.fx.every(x) &&
    value.items.every((each) => each.x <= length) &&
    value.sigils.every((each) => each.x <= length)
  );
}

function validCamp(value: World) {
  return (
    !value.camp ||
    (value.spells.length === 0 &&
      value.mounts.length === 0 &&
      value.sigils.length === 0 &&
      value.enemies.every((each) => each.kind === "imp"))
  );
}
function validMountIds(
  value: World,
  enemyId: (id: number) => boolean,
  enemyIds: ReadonlySet<number>,
) {
  const itemIds = new Set(value.items.map((each) => each.id));
  return (
    ascending(value.mounts, (each) => each.id) &&
    value.mounts.every(
      (each) =>
        enemyId(each.id) && !enemyIds.has(each.id) && !itemIds.has(each.id),
    )
  );
}

function worldKept(value: World) {
  if (!onRoad(value)) return false;
  const heroIds = new Set(value.heroes.map((each) => each.id)),
    enemyIds = new Set(value.enemies.map((each) => each.id)),
    issued = (id: number) => id < value.nextId,
    enemyId = (id: number) => issued(id) && !heroIds.has(id),
    sent = (cue: ImpCue) =>
      cue.at <= value.camX && (cue.step ?? 0) <= value.step;
  return (
    ascending(value.heroes, (each) => each.id) &&
    ascending(value.heroes, (each) => each.seat) &&
    ascending(value.enemies, (each) => each.id) &&
    heroesKept(value, enemyId) &&
    enemiesKept(value, heroIds, enemyId) &&
    worldObjectsKept(value, enemyId, enemyIds) &&
    (value.impsSent === 0 || sent(planOf(value).imps[value.impsSent - 1]!)) &&
    validCamp(value) &&
    validMountIds(value, enemyId, enemyIds) &&
    wavesKept(value) &&
    holdsKept(value) &&
    spellsKept(value) &&
    mountsKept(value)
  );
}
/**
 * Heroes in id order, which is seat order, and enemies in id order, every id below `nextId` and none both a hero's
 * and an enemy's; the ids a swing has hit are enemy ids too, though the enemy may since be gone, and an enemy goes
 * for a hero in the world or nobody. No enemy has more hit points than its tier's for this party, no hit-stop,
 * invulnerability, run of hits, double tap or idle pause runs past the longest one starting now, the sparks run
 * oldest first, each born no later than now and not yet past its life, the items run in id order, each id issued and
 * no hero's or enemy's, each born no later than now and not yet past its life and meat only at camp, no imp is sent
 * before the camera reached its cue and its step came, no spell plays at camp, and nothing but sack imps is there
 * (no other enemy, no beast, no sigil), the beasts run in id order, each id issued and no hero's, enemy's or item's,
 * and the road, the sacks, the waves, the grabs, the spells and the riders are as `onRoad`, `sackKept`, `wavesKept`,
 * `holdsKept`, `spellsKept` and `mountsKept` say.
 */
const world = record<World>(
  {
    seed: COUNT,
    step: COUNT,
    rng: COUNT,
    nextId: ID,
    camX: int(
      0,
      most((plan) => plan.cameraEnd),
    ),
    heroes: list(hero, CAPACITY),
    enemies: list(enemy, ENEMY_MAX),
    fx: list(fx, FX_MAX),
    wave: int(
      0,
      most((plan) => plan.waves.length),
    ),
    locked: oneOf([false, true]),
    waveStep: COUNT,
    spawned: COUNT,
    goUntil: COUNT,
    items: list(item, ITEM_MAX),
    impsSent: int(
      0,
      most((plan) => plan.imps.length),
    ),
    spells: list(spell, CAPACITY),
    stage: int(1, STAGES.length),
    mounts: list(mount, MOUNT_MAX),
    camp: oneOf([false, true]),
    sigils: list(sigil, SIGIL_MAX),
  },
  worldKept,
);

export const encodeWorld = (value: World): unknown => world.encode(value);
/** Decodes and validates a world, or returns undefined without touching anything. */
export const decodeWorld = (raw: unknown): World | undefined =>
  world.decode(raw);
