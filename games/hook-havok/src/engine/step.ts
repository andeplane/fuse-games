import { FALL_RESPAWN } from "./bomb-rules.js";
import {
  CHEST_OFFSET,
  SPEED_CAP,
  steeringAcceleration,
  perTick,
  perTickSquared,
  BODY,
  S,
  createWorld,
  endDash,
  readyHook,
  resetWorld,
  type World,
} from "./world.js";
import { movePlayer, supported } from "./collision.js";
import { stepCombat, type CombatContext } from "./combat.js";
import { MAPS, blocks, ledges } from "./maps.js";
import { PAD_VY, field, onPad, pull } from "./zones.js";
import { DASH_SPEED, DASH_TICKS } from "./power-rules.js";
import { grapple, retract, approach, settleRope } from "./grapple.js";

/** What a keeper's power changes in the movement kernel (11D). */
export interface Boost {
  /** Extra air actions restored on landing or a rope jump. */
  refill: number;
  /** Dash bump: an air action dashes along the aim instead of jumping. */
  dash: boolean;
}
/** Toward the aim from the chest at a fixed speed; an aim on the chest dashes forward. */
function startDash(world: World): void {
  const sx = world.x,
    sy = world.feet - CHEST_OFFSET;
  let dx = world.input.aimX * S - sx,
    dy = world.input.aimY * S - sy,
    d = Math.sqrt(dx * dx + dy * dy);
  if (d < S) {
    dx = world.facing;
    dy = 0;
    d = 1;
  }
  const speed = perTick(DASH_SPEED);
  world.vx = Math.round((dx / d) * speed);
  world.vy = Math.round((dy / d) * speed);
  world.dash = DASH_TICKS;
  if (world.vx) world.facing = world.vx < 0 ? -1 : 1;
}
function prepareMovement(world: World) {
  const map = world.tuning.map;
  // Only a one-way ledge drops a keeper through; a solid block never does.
  const dropping =
    world.input.drop &&
    !world.previous.drop &&
    world.grounded &&
    supported(world.x, world.feet, ledges(map)) &&
    !supported(world.x, world.feet, blocks(map));
  if (dropping) {
    world.feet += 2;
    world.vy = Math.max(world.vy, 2 * S);
    world.grounded = false;
    world.coyote = world.buffer = 0;
    world.hook = readyHook();
  }
  world.coyote = world.grounded ? 6 : Math.max(0, world.coyote - 1);
  world.buffer =
    !dropping && world.input.jump && !world.previous.jump
      ? 6
      : Math.max(0, world.buffer - 1);

  return dropping;
}

function steer(world: World, hooked: boolean) {
  const target = perTick(world.input.move * world.tuning.speed);
  const acceleration = steeringAcceleration(
    world.grounded ? 1 : world.tuning.air / 100,
  );
  // Swing and knockback momentum is not replaced with ordinary running speed:
  // air steering never brakes a keeper already moving faster the held way.
  const coasting =
    !world.grounded &&
    world.input.move * world.vx > 0 &&
    Math.abs(world.vx) > Math.abs(target);
  if (
    (world.input.move || world.grounded) &&
    (world.grounded || !hooked) &&
    !coasting
  )
    world.vx = approach(world.vx, target, acceleration);
  if (world.input.move) world.facing = world.input.move;
  world.vy = pull(
    world.vy,
    field(world.tuning, world.x, world.feet - BODY / 2),
    Math.round(perTickSquared(world.tuning.gravity)),
  );
}

function jump(world: World, dropping: boolean, hooked: boolean, boost?: Boost) {
  const launch = -perTick(world.tuning.jump),
    fresh = !dropping && world.input.jump && !world.previous.jump;
  if (world.buffer && world.coyote) {
    world.vy = launch;
    world.buffer = world.coyote = 0;
    world.grounded = false;
    if (hooked) retract(world.hook);
  } else if (fresh && hooked) {
    // Rope jump: let go with a launch that keeps a stronger upward swing, and
    // restore the air-jump reserve.
    world.vy = Math.min(world.vy, launch);
    world.buffer = world.coyote = 0;
    world.airJump = world.tuning.jumpMode === "double";
    world.bonusJumps = boost?.refill ?? 0;
    retract(world.hook);
  } else if (fresh && (world.airJump || world.bonusJumps > 0)) {
    // The ordinary air jump goes first, then any a power added.
    if (world.airJump) world.airJump = false;
    else world.bonusJumps--;
    world.buffer = world.coyote = 0;
    if (boost?.dash) startDash(world);
    else world.vy = launch;
  }
  applyJumpCut(world);
}
function applyJumpCut(world: World) {
  // A held rope's upward swing is not a jump to cut short, nor is a dash.
  if (
    !world.input.jump &&
    world.previous.jump &&
    world.vy < 0 &&
    !world.dash &&
    world.hook.phase !== "attached"
  )
    world.vy = Math.round(world.vy * 0.48);
}

function finishMovement(world: World, boost?: Boost) {
  settleRope(world);
  if (world.grounded) {
    world.airJump = world.tuning.jumpMode === "double";
    world.bonusJumps = boost?.refill ?? 0;
    endDash(world);
  }
  if (world.grounded && onPad(world.tuning, world.x, world.feet)) {
    // Touching a pad's top launches at a fixed speed and refills the air jump.
    world.vy = PAD_VY;
    world.grounded = false;
    world.coyote = world.buffer = 0;
    world.airJump = world.tuning.jumpMode === "double";
    world.bonusJumps = boost?.refill ?? 0;
    if (world.hook.phase === "attached") retract(world.hook);
  }
}

export function step(
  world: World,
  context?: CombatContext,
  boost?: Boost,
): void {
  world.tick++;
  if (world.input.reset && !world.previous.reset) {
    resetWorld(world);
    return;
  }
  if (world.respawn > 0) {
    if (--world.respawn === 0) {
      const combat = world.combat;
      resetWorld(world);
      world.combat = combat;
    }
    world.previous = { ...world.input };
    return;
  }
  const map = world.tuning.map,
    entryVy = world.vy;
  const dropping = prepareMovement(world);
  const hooked = world.hook.phase === "attached";
  if (world.dash > 0) {
    // A dash holds its velocity: no steering, gravity, jumps or jump cut.
    if (world.dash === 1) endDash(world);
    else world.dash--;
  } else {
    steer(world, hooked);
    jump(world, dropping, hooked, boost);
  }
  if (!dropping) grapple(world, context);
  // A rope that catches ends the dash; the swing takes over.
  if (world.hook.phase === "attached") endDash(world);
  const cap = SPEED_CAP;
  world.vx = Math.max(-cap, Math.min(cap, world.vx));
  // A pad launch is the only rise past the cap at a tick boundary; it may
  // decay under gravity but never grow, so the upward bound follows it down.
  world.vy = Math.max(Math.min(-cap, entryVy), Math.min(cap, world.vy));
  movePlayer(world, ledges(map), blocks(map), MAPS[map].width);
  finishMovement(world, boost);
  if (world.feet - BODY > MAPS[map].height * S) {
    world.respawn = FALL_RESPAWN;
    world.deaths++;
    world.hook = readyHook();
    world.vx = world.vy = 0;
    world.buffer = world.coyote = 0;
    world.airJump = false;
    world.bonusJumps = world.dash = 0;
    world.charge = 0;
  }
  if (!context) stepCombat(world);
  world.previous = { ...world.input };
}
export function retune(world: World, tuning: World["tuning"]): World {
  return { ...createWorld(tuning), tick: world.tick };
}
