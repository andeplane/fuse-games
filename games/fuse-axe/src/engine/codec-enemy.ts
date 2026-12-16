import {
  BONEWALKER,
  BOSS,
  CAPTAIN,
  ENEMY_KINDS,
  HEAVY_HITSTOP,
  HITSTOP,
  OGRE,
  IMP_POTS,
  LANCER,
  LEAP_VX,
  RAVAGER,
  TIERS,
  VORHAL,
  enemyMaxHp,
  type EnemyKind,
} from "./tuning.js";
import { planOf } from "./stages.js";
import {
  BONEWALKER_STATES,
  BONE_ONLY,
  CAPTAIN_STATES,
  ENEMY_STATES,
  IMP_ONLY,
  IMP_STATES,
  LANCER_ONLY,
  LANCER_STATES,
  OGRE_ONLY,
  OGRE_STATES,
  VORHAL_ONLY,
  VORHAL_STATES,
  type Enemy,
  type World,
} from "./world.js";
import {
  int,
  record,
  oneOf,
  ID,
  COUNT,
  X,
  Y,
  Z,
  SPEED,
  FACING,
  GOAL_X,
  GOAL_Y,
} from "./codec-fields.js";

const THINK = Math.max(
  ...[
    ...TIERS.flatMap((tier) => [RAVAGER[tier], LANCER[tier], BONEWALKER[tier]]),
    OGRE.calm,
    OGRE.rage,
    VORHAL.calm,
    VORHAL.rage,
    CAPTAIN,
  ].map((each) => each.think + each.jitter),
);
export const enemy = record<Enemy>({
  id: ID,
  kind: oneOf(ENEMY_KINDS),
  x: X,
  y: Y,
  z: Z,
  vx: SPEED,
  vz: SPEED,
  facing: FACING,
  hp: COUNT,
  state: oneOf(ENEMY_STATES),
  timer: COUNT,
  stopUntil: COUNT,
  tier: oneOf(TIERS),
  goal: GOAL_X,
  goalY: GOAL_Y,
  target: COUNT,
  thinkAt: COUNT,
  holder: COUNT,
  pots: int(0, IMP_POTS),
  poise: COUNT,
  flashUntil: COUNT,
  enraged: oneOf([false, true]),
  remounted: oneOf([false, true]),
  reassembled: oneOf([false, true]),
});
/** The states a lancer is off the floor in: leaping, flying from a blow or from a throw. */
const ALOFT: readonly Enemy["state"][] = ["leap", "knockdown", "thrown"],
  LANCERS: readonly EnemyKind[] = ["lancer", "captain"];
/** Each kind's states: a ravager's are every state no other kind has alone, and it rides. */
const STATES: Readonly<Record<EnemyKind, readonly Enemy["state"][]>> = {
  ravager: ENEMY_STATES.filter(
    (state) =>
      ![
        ...[...IMP_ONLY, ...OGRE_ONLY, ...LANCER_ONLY, ...BONE_ONLY],
        ...VORHAL_ONLY,
      ].includes(state),
  ),
  imp: IMP_STATES,
  ogre: OGRE_STATES,
  lancer: LANCER_STATES,
  captain: CAPTAIN_STATES,
  bonewalker: BONEWALKER_STATES,
  vorhal: VORHAL_STATES,
};
function boneState(value: Enemy): boolean {
  if (value.kind !== "bonewalker" && value.reassembled) return false;
  if (value.state === "reassemble") return value.reassembled;
  if (value.state !== "pile" && value.state !== "rise") return true;
  return (
    !value.reassembled &&
    value.z === 0 &&
    value.vx === 0 &&
    value.vz === 0 &&
    (value.state === "pile" ? value.hp === 0 : value.target === 0)
  );
}
function validPosition(value: Enemy) {
  return (
    (value.kind !== "vorhal" ||
      ((value.z === 0 ||
        value.state === "leap" ||
        value.state === "knockdown") &&
        (value.state !== "roar" || value.enraged))) &&
    (!LANCERS.includes(value.kind) ||
      ((value.z === 0 || ALOFT.includes(value.state)) &&
        (value.state !== "leap" || Math.abs(value.vx) <= LEAP_VX)))
  );
}
/**
 * Every enemy is in one of its kind's states (`STATES`: only a ravager and the captain ride). A sack imp is of the
 * lowest tier and going for nobody; every other enemy has no sack. Only a boss has poise or a flash of its own, only an
 * ogre or Vorhal rage, only the captain a remount and only a bonewalker a reassembly. A lancer and the captain stand on
 * the floor unless aloft (the captain's drake carries him on it), and leap no faster than `LEAP_VX`; Vorhal stands on
 * it unless leaping or flying from a blow, and roars only enraged. A bonewalker's bone pile
 * lies still with no hit points, short of the reassembly it has not had; one clawing out of its grave stands still,
 * whole and going for nobody, and one pulling itself together has.
 */
const kindKept = (value: Enemy): boolean =>
  STATES[value.kind].includes(value.state) &&
  (value.kind === "imp"
    ? value.tier === 0 && !value.target
    : value.pots === 0) &&
  (BOSS[value.kind] || (value.poise === 0 && value.flashUntil === 0)) &&
  (value.kind === "ogre" || value.kind === "vorhal" || !value.enraged) &&
  (value.kind === "captain" || !value.remounted) &&
  boneState(value) &&
  validPosition(value);
/**
 * A bonewalker clawing out of its grave stands at one of its stage's graves with every hit point, and one that has
 * reassembled has no more than the half it came back with; Vorhal enraged has no more than half his.
 */
function boneKept(value: Enemy, world: World): boolean {
  const full = enemyMaxHp(value.kind, value.tier, world.heroes.length);
  return (
    (value.state !== "rise" ||
      (value.hp === full &&
        (planOf(world).graves ?? []).some(
          (grave) => grave.x === value.x && grave.y === value.y,
        ))) &&
    (!(value.reassembled || (value.enraged && value.kind === "vorhal")) ||
      2 * value.hp <= full)
  );
}

export function enemiesKept(
  value: World,
  heroIds: ReadonlySet<number>,
  enemyId: (id: number) => boolean,
) {
  return value.enemies.every(
    (each) =>
      enemyId(each.id) &&
      each.stopUntil <= value.step + HEAVY_HITSTOP &&
      // An ogre's poise counts hit points it has lost since it last fell.
      each.hp + each.poise <=
        enemyMaxHp(each.kind, each.tier, value.heroes.length) &&
      each.flashUntil <= value.step + HITSTOP &&
      (each.target === 0 || heroIds.has(each.target)) &&
      each.thinkAt <= value.step + THINK &&
      kindKept(each) &&
      boneKept(each, value),
  );
}
