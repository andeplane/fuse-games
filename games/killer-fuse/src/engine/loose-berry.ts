import { wrapDelta, type Arena } from "./maps.js";
import { halfOf, heightOf, moveBody, share } from "./motion.js";
import type { Collider } from "./shapes.js";
import {
  BERRY_AIR_DRAG,
  BERRY_BOUNCE,
  BERRY_GRAVITY,
  BERRY_GROUND_DRAG,
  BERRY_HALF,
  BERRY_HEIGHT,
  BERRY_MAX,
  BERRY_REST_SPEED,
  KICK_LIFT,
  KICK_WAIT,
} from "./tuning.js";
import type { LooseBerry, Round, Unit } from "./types.js";
import { freeWorker } from "./units.js";

const BERRY_BOX: Collider = {
  half: BERRY_HALF,
  height: BERRY_HEIGHT,
  lift: 0,
  shift: 0,
};

const limit = (value: number): number =>
  Math.max(-BERRY_MAX, Math.min(BERRY_MAX, value));

export function moveLoose(berry: LooseBerry, arena: Arena): void {
  if (berry.wait > 0) berry.wait -= 1;
  if (berry.resting) return;
  berry.vy = limit(berry.vy + BERRY_GRAVITY);
  berry.vx = limit(berry.vx - share(berry.vx, BERRY_AIR_DRAG));
  const before = { vx: berry.vx, vy: berry.vy };
  const contact = moveBody(berry, BERRY_BOX, 1, arena);
  if (contact.wall >= 0) berry.vx = -share(before.vx, BERRY_BOUNCE);
  if (contact.ceiling) berry.vy = -share(before.vy, BERRY_BOUNCE);
  if (contact.ground >= 0) {
    berry.vy = -share(before.vy, BERRY_BOUNCE);
    berry.vx -= share(berry.vx, BERRY_GROUND_DRAG);
    if (
      Math.abs(berry.vy) < 4 * BERRY_GRAVITY &&
      Math.abs(berry.vx) < BERRY_REST_SPEED
    ) {
      berry.vx = 0;
      berry.vy = 0;
      berry.resting = true;
    }
  }
}

interface ContactBody {
  cx: number;
  cy: number;
  halfWidth: number;
  halfHeight: number;
  vx: number;
  vy: number;
}

/** A flying berry bounces along its axis of approach at a multiple of the closing speed. */
export function knock(
  berry: LooseBerry,
  { cx, cy, halfWidth, halfHeight, vx, vy }: ContactBody,
  bounce: number,
): void {
  const dx = wrapDelta(berry.x, cx),
    dy = berry.y - Math.trunc(BERRY_HEIGHT / 2) - cy;
  if (Math.abs(dx) * halfHeight > Math.abs(dy) * halfWidth) {
    const closing = berry.vx - vx;
    if (closing * dx < 0) berry.vx = limit(vx - bounce * closing);
  } else {
    const closing = berry.vy - vy;
    if (closing * dy < 0) berry.vy = limit(vy - bounce * closing);
  }
}

/** A unit touching a loose berry. True when the berry was taken. */
export function touchLoose(
  state: Round,
  berry: LooseBerry,
  unit: Unit,
): boolean {
  if (freeWorker(unit) && !unit.carrying && unit.gate < 0) {
    unit.carrying = true;
    state.events.push({ type: "berryPickup", slot: unit.slot, pile: -1 });
    return true;
  }
  if (!berry.resting) {
    const half = halfOf(unit.kind),
      tall = Math.trunc(heightOf(unit.kind) / 2);
    knock(
      berry,
      {
        cx: unit.x,
        cy: unit.y - tall,
        halfWidth: half,
        halfHeight: tall,
        vx: unit.vx,
        vy: unit.vy,
      },
      1,
    );
    return false;
  }
  if (unit.ground < 0) return false;
  berry.vy = -KICK_LIFT;
  berry.resting = false;
  berry.wait = KICK_WAIT;
  berry.by = unit.slot;
  state.events.push({ type: "berryKick", slot: unit.slot });
  return false;
}
