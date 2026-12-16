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
  UP,
  DOWN,
  f,
  add,
  sub,
  mul,
  seconds,
  type ClassicPhysicsConfig,
  type PhysicsWorm,
} from "./physics-types.js";
const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n));
export function stepClassicAim(
  worm: PhysicsWorm,
  input: number,
  dtMs = 11,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
): void {
  const dt = seconds(dtMs),
    speed = Math.max(Math.abs(f(config.aimMaxSpeed)), 20),
    accel = Math.max(Math.abs(f(config.aimAcceleration)), 100);
  if (input & UP) {
    worm.aimSpeed = sub(worm.aimSpeed, mul(accel, dt));
    if (!config.aimLikeLX56)
      worm.aimSpeed = clamp(worm.aimSpeed, -speed, speed);
  } else if (input & DOWN) {
    worm.aimSpeed = add(worm.aimSpeed, mul(accel, dt));
    if (!config.aimLikeLX56)
      worm.aimSpeed = clamp(worm.aimSpeed, -speed, speed);
  } else {
    worm.aimSpeed = clamp(worm.aimSpeed, -speed, speed);
    if (config.aimLikeLX56) {
      const reduction = mul(200, dt);
      worm.aimSpeed =
        worm.aimSpeed > 0
          ? Math.max(0, sub(worm.aimSpeed, reduction))
          : Math.min(0, add(worm.aimSpeed, reduction));
    } else
      worm.aimSpeed = mul(
        worm.aimSpeed,
        f(Math.pow(f(config.aimFriction), mul(dt, 100))),
      );
    if (Math.abs(worm.aimSpeed) < 5) worm.aimSpeed = 0;
  }
  const angle = add(worm.aim, mul(worm.aimSpeed, dt));
  worm.aim = clamp(angle, -90, config.fullAimAngle ? 90 : 60);
  if (worm.aim !== angle) worm.aimSpeed = 0;
}
