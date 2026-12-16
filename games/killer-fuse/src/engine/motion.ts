/**
 * One unit's own motion for one step: controls to velocity, then a move against the solid platforms with the
 * horizontal wrap. It touches nothing but the unit, so the bots' navigation can fly trial moves through the very
 * same function the round uses (nav.ts). The order within a step is fixed: the attack press, facing,
 * jump or take-off, flaps and gravity, the dash or horizontal steering, then the move.
 */
import { wrapDelta, wrapX, type Arena, type Rect } from "./maps.js";
import { COLLIDERS, colliderOf, type Collider } from "./shapes.js";
import {
  ATTACK_BUFFER,
  BOUNCE,
  CEILING_BOUNCE_MAX,
  COYOTE_STEPS,
  DASH_DROP,
  DIVE_NUDGE,
  DIVE_NUDGE_SPEED,
  QUEEN_DASH,
  QUEEN_LETHAL,
  QUEEN_PERIOD,
  S,
  WARRIOR_DASH,
  WARRIOR_LETHAL,
  WARRIOR_PERIOD,
} from "./tuning.js";
import type { Input, Unit } from "./types.js";
import { type Body, type Contact, fits, moveBody, dirOf } from "./body.js";
import { fly, steerWings } from "./flight.js";
import { moveWorker } from "./worker-motion.js";
import { drift, share, fold } from "./motion-controls.js";

export {
  NEUTRAL,
  halfOf,
  heightOf,
  approach,
  dirOf,
  type Body,
  type Contact,
  fits,
  moveBody,
} from "./body.js";
export { steer, share, fold } from "./motion-controls.js";

/** How far a unit whose box just grew back is moved to stand clear: up, then down, in art pixels. */
const REFIT_UP = 10,
  REFIT_DOWN = 6;

/** Puts a unit whose box just grew back in the clear: on its platform, or at the nearest free height. */
function refit(unit: Unit, arena: Arena): void {
  const box = colliderOf(unit, false);
  const free = (y: number): boolean => fits(arena, unit.x, y, box, unit.facing);
  if (free(unit.y)) return;
  const floor = arena.solids[unit.ground];
  if (floor && free(floor.y)) {
    unit.y = floor.y;
    return;
  }
  for (let up = 1; up <= REFIT_UP; up += 1)
    if (free(unit.y - up * S)) {
      unit.y -= up * S;
      return;
    }
  for (let down = 1; down <= REFIT_DOWN; down += 1)
    if (free(unit.y + down * S)) {
      unit.y += down * S;
      return;
    }
}

/**
 * Ends the dash of an attack. A Queen's attack goes straight to its cooldown; a Warrior's sword stays lethal until
 * its window is over.
 */
export function endDash(unit: Unit, arena: Arena): void {
  if (!unit.dashing) return;
  unit.dashing = false;
  if (unit.kind === "queen" && unit.attack <= QUEEN_LETHAL)
    unit.attack = QUEEN_LETHAL + 1;
  refit(unit, arena);
}

/** Ends an attack's lethal part at once, dash and all: what a glance does. A dive ends with it. */
export function sheathe(unit: Unit, arena: Arena): void {
  endDash(unit, arena);
  unit.diving = false;
  const window = unit.kind === "queen" ? QUEEN_LETHAL : WARRIOR_LETHAL;
  if (unit.attack >= 1 && unit.attack <= window) unit.attack = window + 1;
}

/** Counts a running attack one step on: the dash ends with the lethal window, the cooldown with the period. */
function tickAttack(unit: Unit, arena: Arena): void {
  if (unit.attack === 0) return;
  const queen = unit.kind === "queen";
  unit.attack += 1;
  if (unit.attack > (queen ? QUEEN_LETHAL : WARRIOR_LETHAL))
    endDash(unit, arena);
  if (unit.attack > (queen ? QUEEN_PERIOD : WARRIOR_PERIOD)) unit.attack = 0;
}

/** The art pixels a Queen may shift, forward first, to make room for her flat dash box. */
const DASH_ROOM = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, -1, -2, -3, -4] as const;

/** Starts an attack if the dash has room. The dash goes the held way unless that opposes the unit's motion. */
function launch(unit: Unit, dir: -1 | 0 | 1, arena: Arena): boolean {
  const face = dir !== 0 && dir * unit.vx >= 0 ? dir : unit.facing;
  if (unit.kind === "queen") {
    // Out of a dive she drops a little first, if there is room below.
    const drops = unit.diving ? [DASH_DROP, 0] : [0];
    let found = false;
    for (const drop of drops)
      for (const k of DASH_ROOM) {
        const x = wrapX(unit.x + face * k * S);
        if (found || !fits(arena, x, unit.y + drop, COLLIDERS.queenDash, face))
          continue;
        unit.x = x;
        unit.y += drop;
        found = true;
      }
    if (!found) return false;
  }
  unit.facing = face;
  unit.attack = 1;
  unit.dashing = true;
  unit.diving = false;
  unit.stun = 0;
  unit.regular = false;
  return true;
}

/** The attack press: an attack starts when none is running or cooling down and no glance stun is on. */
function strike(unit: Unit, input: Input, arena: Arena): void {
  const can = unit.attack === 0 && !(unit.stun > 0 && unit.regular);
  const wants = input.attack || unit.attackBuffer > 0;
  if (wants && can && launch(unit, dirOf(input), arena)) unit.attackBuffer = 0;
  else
    unit.attackBuffer = input.attack
      ? ATTACK_BUFFER
      : Math.max(0, unit.attackBuffer - 1);
}

/**
 * A dash met a wall. It ends when the body is within the wall's height. A body that sticks out below slips under
 * (a Warrior only when its lower quarter is below the wall's middle), and a Queen that sticks out above is lifted
 * onto the ledge; both then keep dashing. Returns whether the dash goes on.
 */
function dashWall(
  unit: Unit,
  box: Collider,
  wall: Rect,
  x: number,
  arena: Arena,
): boolean {
  const bottom = unit.y - box.lift,
    top = bottom - box.height;
  const wallBottom = wall.y + wall.h;
  if (top >= wall.y && bottom <= wallBottom) return false;
  let y: number;
  if (bottom > wallBottom) {
    const low = bottom - Math.trunc(box.height / 4);
    if (unit.kind !== "queen" && low < wall.y + Math.trunc(wall.h / 2))
      return false;
    y = wallBottom + box.height + box.lift;
  } else {
    if (unit.kind !== "queen") return false;
    y = wall.y + box.lift;
  }
  if (!fits(arena, x, y, box, unit.facing)) return false;
  unit.x = x;
  unit.y = y;
  unit.vy = 0;
  return true;
}

/**
 * A dive that clips the corner of the platform it would land on slides past it instead, when the Queen is barely
 * moving sideways. True when it did.
 */
function nudged(
  unit: Unit,
  from: Body,
  box: Collider,
  platform: Rect,
  arena: Arena,
): boolean {
  if (Math.abs(from.vx) >= DIVE_NUDGE_SPEED) return false;
  const half = Math.trunc(platform.w / 2);
  const off = wrapDelta(unit.x, platform.x + half);
  const overlap = half + box.half - Math.abs(off);
  if (overlap <= 0 || overlap > DIVE_NUDGE) return false;
  const x = wrapX(unit.x + (off >= 0 ? overlap : -overlap));
  const y = from.y + from.vy;
  if (!fits(arena, x, y, box, unit.facing)) return false;
  unit.x = x;
  unit.y = y;
  unit.vy = from.vy;
  return true;
}

function steerFlyer(
  unit: Unit,
  input: Input,
  {
    dir,
    grounded,
    stunned,
  }: { dir: -1 | 0 | 1; grounded: boolean; stunned: boolean },
) {
  fly(unit, input, grounded);
  if (unit.dashing)
    unit.vx =
      unit.facing *
      (unit.kind === "queen"
        ? QUEEN_DASH
        : (WARRIOR_DASH[unit.attack - 1] ?? 0));
  else if (stunned) unit.vx = drift(unit.vx);
  else steerWings(unit, dir, grounded);
}

interface Motion {
  unit: Unit;
  arena: Arena;
  box: Collider;
  from: Body;
  contact: Contact;
  grounded: boolean;
}

function sideContact({ unit, box, from, arena, grounded, contact }: Motion) {
  if (contact.wall >= 0) {
    const wall = arena.solids[contact.wall]!;
    if (
      unit.dashing &&
      dashWall(unit, box, wall, wrapX(from.x + from.vx), arena)
    ) {
      contact.ground = -1;
      contact.ceiling = false;
    } else {
      endDash(unit, arena);
      // A Warrior in the air bounces off a wall; everyone else just stops.
      unit.vx =
        unit.kind === "warrior" && !grounded ? -share(from.vx, BOUNCE) : 0;
    }
  }
}

function verticalContact({ unit, box, from, arena, contact }: Motion) {
  // A dash ends on a floor or ceiling only when it flew more into it than along it.
  if (
    (contact.ground >= 0 || contact.ceiling) &&
    Math.abs(from.vy) >= Math.abs(from.vx)
  )
    endDash(unit, arena);
  if (contact.ceiling) {
    unit.vy =
      unit.kind === "queen"
        ? 0
        : Math.min(CEILING_BOUNCE_MAX, share(-from.vy, BOUNCE));
    unit.jumping = false;
    unit.jumpStep = 0;
  }
  if (
    contact.ground >= 0 &&
    unit.diving &&
    nudged(unit, from, box, arena.solids[contact.ground]!, arena)
  )
    contact.ground = -1;
}

function land({ unit, contact, grounded }: Motion, worker: boolean) {
  if (contact.ground >= 0) {
    unit.vy = 0;
    unit.jumping = false;
    unit.jumpStep = 0;
    unit.light = false;
    unit.diving = false;
    fold(unit);
  } else if (grounded && !unit.flapped && worker) {
    // Walked off a ledge: a moment in which it can still jump, and a softer fall.
    unit.coyote = COYOTE_STEPS;
    unit.light = true;
  }
  unit.ground = contact.ground;
}

/** One step of a Worker's, Warrior's or Queen's own motion under `input`. */
export function moveUnit(unit: Unit, input: Input, arena: Arena): void {
  unit.flapped = false;
  tickAttack(unit, arena);
  const worker = unit.kind === "worker";
  if (!worker) strike(unit, input, arena);
  const stunned = unit.stun > 0;
  const dir = stunned ? 0 : dirOf(input);
  // Facing is locked through a dash and a stun.
  if (dir !== 0 && !unit.dashing) unit.facing = dir;
  const grounded = unit.ground >= 0;

  if (worker) moveWorker(unit, input, { dir, grounded, stunned });
  else steerFlyer(unit, input, { dir, grounded, stunned });
  if (unit.stun > 0) {
    unit.stun -= 1;
    if (unit.stun === 0) unit.regular = false;
  }
  unit.downHeld = input.down;

  // A standing Queen is taller than a flying one; under a low ceiling she keeps the box she flew in with.
  const tall =
    unit.kind === "queen" &&
    grounded &&
    !unit.dashing &&
    fits(arena, unit.x, unit.y, COLLIDERS.queen, unit.facing);
  const box = colliderOf(unit, tall);
  const from: Body = { x: unit.x, y: unit.y, vx: unit.vx, vy: unit.vy };
  const contact = moveBody(unit, box, unit.facing, arena);

  const frame = { unit, box, from, arena, contact, grounded };
  sideContact(frame);
  verticalContact(frame);
  land(frame, worker);
}
