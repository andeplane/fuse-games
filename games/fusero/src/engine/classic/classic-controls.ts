/*
 * OpenLieroX LX56 worm/input physics — altered TypeScript port for Fusero.
 * Code under LGPL, based on Jason Boettcher's work, enhanced by Dark Charlie
 * and Albert Zeyer. Original PhysicsLX56.cpp created 9/2/2008.
 * Pinned source: 0a20c6d0a10ed63b28a15f05c771913c294efbf6,
 * src/common/PhysicsLX56.cpp:88–447; CWorm.cpp:1363;
 * CWormHuman.cpp:222–265,384–578. See distributed upstream COPYING.LIB.
 */
import {
  CLASSIC_PHYSICS,
  LEFT,
  RIGHT,
  JUMP,
  FIRE,
  ROPE,
  NEXT,
  PREV,
  CARVE,
  SLOT_KEYS,
  SELECT_MOD,
  STRAFE,
  INPUT_MASK,
  faceDirection,
  type PhysicsWorm,
  type ClassicControls,
  type ClassicPhysicsConfig,
} from "./physics-types.js";
import { stepClassicAim } from "./classic-aim.js";
export { stepClassicAim } from "./classic-aim.js";
import { shootRope } from "./rope.js";

type KeySample = { bits: number; pressed: number; selecting: boolean };
function selectSlot(
  controls: ClassicControls,
  { bits, pressed, selecting }: KeySample,
) {
  if (selecting)
    controls.weaponDelta = (pressed & RIGHT ? 1 : 0) - (pressed & LEFT ? 1 : 0);
  for (const [slot, bit] of SLOT_KEYS.entries())
    if (bits & bit) controls.weaponSlot = slot;
  // Direct slot keys overwrite a preceding modifier/direction change; dedicated
  // previous/next is processed afterwards by the native input handler.
  if (controls.weaponSlot !== null) controls.weaponDelta = 0;
  controls.weaponDelta += (pressed & NEXT ? 1 : 0) - (pressed & PREV ? 1 : 0);
}

function walk(
  worm: PhysicsWorm,
  controls: ClassicControls,
  { bits, pressed }: KeySample,
) {
  if (bits & LEFT) {
    controls.move = true;
    if (!(bits & RIGHT)) {
      worm.moveFacing = -1;
      if (!(bits & STRAFE)) worm.facing = -1;
    }
    if (pressed & RIGHT) controls.carve = true;
  }
  if (bits & RIGHT) {
    controls.move = true;
    if (!(bits & LEFT)) {
      worm.moveFacing = 1;
      if (!(bits & STRAFE)) worm.facing = 1;
    }
    if (pressed & LEFT) controls.carve = true;
  }
}

/** Human keyboard input: direction chords carve, jump clears rope, rope press rethrows. */
export function stepClassicControls(
  worm: PhysicsWorm,
  input: number,
  dtMs = 11,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
): ClassicControls {
  const bits = input & INPUT_MASK,
    pressed = bits & ~worm.input;
  const controls: ClassicControls = {
    move: false,
    jump: false,
    carve: false,
    shoot: false,
    weaponDelta: 0,
    weaponSlot: null,
  };
  if (!worm.alive) {
    worm.input = bits;
    return controls;
  }
  stepClassicAim(worm, bits, dtMs, config);
  // Upstream captures this before keyboard walking changes facing for this frame.
  const ropeDirection = faceDirection(worm);
  const selecting = !!(bits & SELECT_MOD);
  controls.shoot = !!(bits & FIRE);
  const keys = { bits, pressed, selecting };
  selectSlot(controls, keys);
  if (!selecting) walk(worm, controls, keys);
  controls.carve ||= !!(pressed & CARVE);
  controls.jump = !!(pressed & JUMP);
  if (controls.jump) worm.rope = null;
  if (pressed & ROPE) shootRope(worm, ropeDirection, config);
  worm.input = bits;
  return controls;
}
