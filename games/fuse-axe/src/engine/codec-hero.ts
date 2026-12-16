import { INPUT_MASK, LEFT, RIGHT } from "./input.js";
import {
  CAPACITY,
  ENEMY_MAX,
  GETUP_GRACE,
  GETUP_STEPS,
  HEAVY_HITSTOP,
  HERO_HP,
  HERO_KINDS,
  JUGGLE_HITS,
  JUGGLE_WINDOW,
  LIVES,
  MAX_POTS,
  RESPAWN_INVULN,
  RUN_GAP,
  RUN_TAP,
} from "./tuning.js";
import { HERO_STATES, type Hero, type HeroState, type World } from "./world.js";
import {
  int,
  record,
  oneOf,
  list,
  ascending,
  ID,
  COUNT,
  X,
  Y,
  Z,
  SPEED,
  FACING,
  BUFFER,
  POTS,
} from "./codec-fields.js";

/** The longest a hero is invulnerable, a double tap's step counts and an idle enemy waits to decide, from any step. */
const INVULN = Math.max(RESPAWN_INVULN, GETUP_STEPS + GETUP_GRACE),
  TAP = Math.max(RUN_TAP, RUN_GAP);
/**
 * A hero with no hit points is flying from the blow, fallen or out; one fallen or out has none. A hero with no life
 * left is fallen on its last (it goes out after `RESPAWN_DELAY`) or out; one fallen has lost a life, so has fewer
 * than it set out with, and one out has none. One dropping back in has hit points and a life.
 */
const FALLEN: readonly HeroState[] = ["dead", "out"];
const lifeKept = (value: Hero): boolean =>
  value.hp <= HERO_HP[value.kind] &&
  (value.hp > 0 ||
    value.state === "knockdown" ||
    FALLEN.includes(value.state)) &&
  (!FALLEN.includes(value.state) || value.hp === 0) &&
  (value.lives > 0 || FALLEN.includes(value.state)) &&
  (value.state !== "dead" || value.lives < LIVES) &&
  (value.state !== "out" || value.lives === 0);

// `ENEMY_MAX` bounds the enemy list, and the ones a swing has hit: a hit enemy is not gone within its swing.
export const hero = record<Hero>(
  {
    id: ID,
    seat: int(0, CAPACITY - 1),
    kind: oneOf(HERO_KINDS),
    x: X,
    y: Y,
    z: Z,
    vx: SPEED,
    vy: SPEED,
    vz: SPEED,
    facing: FACING,
    state: oneOf(HERO_STATES),
    timer: COUNT,
    held: int(0, INPUT_MASK),
    attackBuf: BUFFER,
    jumpBuf: BUFFER,
    stopUntil: COUNT,
    struck: list(ID, ENEMY_MAX),
    damage: COUNT,
    knockdowns: COUNT,
    hp: COUNT,
    lives: int(0, LIVES),
    invulnUntil: COUNT,
    stagger: int(0, JUGGLE_HITS - 1),
    staggerUntil: COUNT,
    tap: oneOf([0, LEFT, RIGHT]),
    tapUntil: COUNT,
    runBuf: BUFFER,
    throws: COUNT,
    pots: int(0, POTS),
    magicBuf: BUFFER,
    casts: COUNT,
    magicDamage: COUNT,
  },
  // A double tap waiting as a run knows its direction, and with no tap no step counts for one. No hero holds more
  // pots than its kind's most, and one charging magic has a pot to cast. Magic's damage is part of the damage.
  (value) =>
    ascending(value.struck, (id) => id) &&
    lifeKept(value) &&
    value.pots <= MAX_POTS[value.kind] &&
    (value.state !== "charge" || value.pots > 0) &&
    value.magicDamage <= value.damage &&
    (value.runBuf === 0 || value.tap !== 0) &&
    (value.tap !== 0 || value.tapUntil === 0),
);

export function heroesKept(value: World, enemyId: (id: number) => boolean) {
  return value.heroes.every(
    (each) =>
      each.id < value.nextId &&
      each.stopUntil <= value.step + HEAVY_HITSTOP &&
      each.struck.every(enemyId) &&
      each.invulnUntil <= value.step + INVULN &&
      each.staggerUntil <= value.step + JUGGLE_WINDOW &&
      each.tapUntil <= value.step + TAP,
  );
}
