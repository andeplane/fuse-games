import {
  DOWN_STEPS,
  ENTER_WALK,
  GETUP_STEPS,
  HURT_STEPS,
  PILE_STEPS,
  REASSEMBLE_STEPS,
  RETURN_INSET,
  RISE_STEPS,
} from "./tuning.js";
import {
  FLOOR_BOTTOM,
  FLOOR_TOP,
  GRAVITY,
  SUB,
  VIEW_W,
} from "./coordinates.js";
import { clamp } from "./math.js";
import { planOf } from "./stages.js";
import { act, rest, thinks } from "./ai.js";
import { isOgre, ogreAct } from "./ogre.js";
import { isLancer, lancerAct, soar } from "./lancer.js";
import { fallen, reassemble } from "./bonewalker.js";
import { isVorhal, vaultStep, vorhalAct } from "./vorhal.js";
import { isImp, scurry } from "./imps.js";
import {
  inView,
  setState,
  type Enemy,
  type EnemyState,
  type World,
} from "./world.js";
import { walkIn } from "./stage-step.js";
import { fly } from "./throws.js";
import { slow } from "./impacts.js";

/** How long each timed enemy state lasts, and what follows it. */
const AFTER: Partial<Record<EnemyState, readonly [number, EnemyState]>> = {
  hurt: [HURT_STEPS, "idle"],
  down: [DOWN_STEPS, "getup"],
  getup: [GETUP_STEPS, "idle"],
  rise: [RISE_STEPS, "idle"],
  pile: [PILE_STEPS, "reassemble"],
  reassemble: [REASSEMBLE_STEPS, "idle"],
};

function advancePosition(world: World, enemy: Enemy) {
  enemy.x += enemy.vx;
  if (enemy.state === "enter") {
    enemy.x += clamp(enemy.goal - enemy.x, -ENTER_WALK, ENTER_WALK);
    if (enemy.x === enemy.goal) rest(world, enemy);
  } else if (enemy.state === "leap")
    (isVorhal(enemy) ? vaultStep : soar)(world, enemy);
  else if (enemy.state === "knockdown") {
    enemy.z += enemy.vz;
    enemy.vz -= GRAVITY;
    if (enemy.z <= 0) {
      enemy.z = enemy.vx = enemy.vz = 0;
      setState(enemy, fallen(enemy));
    }
  } else if (enemy.state === "thrown") fly(world, enemy);
  else enemy.vx = slow(enemy.vx);
}
function recoverEnemy(world: World, enemy: Enemy) {
  const after = AFTER[enemy.state];
  if (after && enemy.timer >= after[0])
    if (after[1] === "idle") rest(world, enemy);
    else if (after[1] === "reassemble") reassemble(world, enemy);
    else setState(enemy, after[1]);
  if (enemy.state === "idle" && world.locked && !inView(world, enemy))
    walkIn(
      world,
      enemy,
      2 * (enemy.x - world.camX) < VIEW_W * SUB ? "left" : "right",
      RETURN_INSET,
    );
}
/**
 * An enemy's step, unless it is in hit-stop. One walking in steps toward its goal and stands idle there; a nudge
 * slows to a stop; a knockdown flies under gravity and lands `down`, or at no hp left `dead` (a bonewalker's first
 * time, a bone pile: `fallen`), and a thrown body (`fly`) too; reeling, lying, getting up, a bonewalker's rise out of
 * its grave, its pile and its reassembly each last their time, and a held one waits in its holder's hands until
 * the throw; a lancer's leap flies (`soar`). An idle enemy outside a locked screen walks back in at the nearer edge;
 * one on its feet otherwise thinks (`ai.ts`, an ogre `ogre.ts`, a lancer `lancer.ts`). Every enemy but one walking or
 * leaping in stays on the road (a wave at the stage's end enters from beyond it) and in the floor band. A sack imp
 * goes its own way (`scurry`) once it has moved and flown, and a rider goes where its beast takes it (`mount.ts`).
 */
export function moveEnemy(world: World, enemy: Enemy): void {
  if (world.step <= enemy.stopUntil) return;
  enemy.timer++;
  if (enemy.state === "ride") return;
  advancePosition(world, enemy);
  if (isImp(enemy)) return scurry(enemy);
  recoverEnemy(world, enemy);
  if (thinks(enemy))
    (isOgre(enemy)
      ? ogreAct
      : isVorhal(enemy)
        ? vorhalAct
        : isLancer(enemy)
          ? lancerAct
          : act)(world, enemy);
  if (enemy.state !== "enter" && enemy.state !== "leap")
    enemy.x = clamp(enemy.x, 0, planOf(world).length);
  enemy.y = clamp(enemy.y, FLOOR_TOP, FLOOR_BOTTOM);
}
