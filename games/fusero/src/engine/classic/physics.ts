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
  f,
  add,
  sub,
  mul,
  seconds,
  length2,
  wrap,
  faceDirection,
  type PhysicsWorm,
  type PhysicsTerrainPort,
  type ClassicControls,
  type ClassicPhysicsConfig,
} from "./physics-types.js";
import { stepClassicControls } from "./classic-controls.js";
export { stepClassicAim, stepClassicControls } from "./classic-controls.js";
import { stepClassicRope, ropeForce } from "./rope.js";
export * from "./physics-types.js";
export { shootRope, stepClassicRope, ropeForce } from "./rope.js";

function pixelSolid(
  terrain: PhysicsTerrainPort,
  x: number,
  y: number,
  infinite: boolean,
): boolean {
  if (infinite) {
    x = wrap(x, terrain.width);
    y = wrap(y, terrain.height);
  }
  return !terrain.material(Math.trunc(x), Math.trunc(y)).wormPass;
}
export function checkOnGround(
  worm: PhysicsWorm,
  terrain: PhysicsTerrainPort,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
): boolean {
  const x = Math.trunc(worm.x),
    y = Math.trunc(worm.y);
  for (let dy = 6; dy > 0; dy--)
    if (
      pixelSolid(terrain, x - 2, y + dy, config.infiniteMap) ||
      pixelSolid(terrain, x + 2, y + dy, config.infiniteMap)
    )
      return true;
  return false;
}
const LEFT_EDGE = 1,
  RIGHT_EDGE = 2,
  TOP_EDGE = 4,
  BOTTOM_EDGE = 8;
const REBOUND_SPEED = 40,
  RESTITUTION = -0.4;
function rebound(speed: number) {
  return Math.abs(speed) > REBOUND_SPEED ? mul(speed, RESTITUTION) : 0;
}
interface Sweep {
  worm: PhysicsWorm;
  terrain: PhysicsTerrainPort;
  config: Readonly<ClassicPhysicsConfig>;
  px: number;
  py: number;
}
function horizontalContacts({ worm, terrain, config, px, py }: Sweep) {
  let clip = 0;
  const y = Math.trunc(py);
  if (y >= 0 && y < terrain.height)
    for (let x = -3; x < 4; x++) {
      if (!config.infiniteMap && add(px, x) <= 2) {
        clip |= LEFT_EDGE;
        worm.x = 5;
        worm.vx = rebound(worm.vx);
        continue;
      }
      if (!config.infiniteMap && add(px, x) >= terrain.width) {
        clip |= RIGHT_EDGE;
        worm.x = f(terrain.width - 5);
        worm.vx = rebound(worm.vx);
        continue;
      }
      if (pixelSolid(terrain, Math.trunc(px) + x, y, config.infiniteMap)) {
        if (x < 0) {
          clip |= LEFT_EDGE;
          worm.x = add(add(px, x), 4);
        } else {
          clip |= RIGHT_EDGE;
          worm.x = sub(add(px, x), 4);
        }
        worm.vx = rebound(worm.vx);
      }
    }
  return clip;
}
function verticalContacts(
  { worm, terrain, config, px, py }: Sweep,
  jump: boolean,
) {
  let clip = 0;
  worm.onGround = false;
  let hit = false;
  const x = Math.trunc(px);
  if (x >= 0 && x < terrain.width)
    for (let y = 5; y > -5; y--) {
      if (!config.infiniteMap && add(py, y) <= 1) {
        worm.y = 6;
        clip |= TOP_EDGE;
        worm.vy = rebound(worm.vy);
        break;
      }
      if (!config.infiniteMap && add(py, y) >= terrain.height) {
        worm.y = f(terrain.height - 5);
        clip |= BOTTOM_EDGE;
        worm.onGround = true;
        worm.vy = rebound(worm.vy);
        continue;
      }
      if (pixelSolid(terrain, x, Math.trunc(py) + y, config.infiniteMap)) {
        if (!hit && !jump) worm.vy = verticalRebound(worm.vy, y);
        hit = true;
        worm.onGround = true;
        if (y < 0) {
          clip |= TOP_EDGE;
          worm.y = add(add(py, y), 5);
        } else {
          clip |= BOTTOM_EDGE;
          worm.y = sub(add(py, y), 5);
        }
      }
    }
  return clip;
}
function verticalRebound(vy: number, offset: number) {
  if ((vy > 0 && offset > 0) || (vy < 0 && offset < 0)) return rebound(vy);
  return 0;
}

/** The native cross-shaped pixel sweep, including its asymmetric ceiling/ground handling. */
export function moveAndCheckWormCollision(
  worm: PhysicsWorm,
  terrain: PhysicsTerrainPort,
  dt: number,
  jump: boolean,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
  oldX = worm.x,
  oldY = worm.y,
  jumpInput = jump,
): boolean {
  const dx = mul(mul(worm.vx, dt), config.speedFactor),
    dy = mul(mul(worm.vy, dt), config.speedFactor);
  const movement = length2(dx, dy);
  if (movement > mul(terrain.width, terrain.height)) return true;
  if (movement > 10 && dt > f(0.001)) {
    dt = f(dt / 2);
    if (
      moveAndCheckWormCollision(
        worm,
        terrain,
        dt,
        jump,
        config,
        oldX,
        oldY,
        jumpInput,
      )
    )
      return true;
    return moveAndCheckWormCollision(
      worm,
      terrain,
      dt,
      jump,
      config,
      oldX,
      oldY,
      jumpInput,
    );
  }
  let px = add(worm.x, dx),
    py = add(worm.y, dy);
  if (config.infiniteMap) {
    px = wrap(px, terrain.width);
    py = wrap(py, terrain.height);
  }
  worm.x = px;
  worm.y = py;
  const sweep = { worm, terrain, config, px, py };
  const horizontal = horizontalContacts(sweep);
  // Use the pre-contact column for the vertical sweep, even after a side impact.
  if (config.infiniteMap) sweep.px = wrap(px, terrain.width);
  const vertical = verticalContacts(sweep, jump);
  if (config.infiniteMap) py = wrap(py, terrain.height);
  if (horizontal & LEFT_EDGE && horizontal & RIGHT_EDGE) worm.x = oldX;
  if (vertical & TOP_EDGE && vertical & BOTTOM_EDGE) {
    worm.y = oldY;
    if (!jumpInput) worm.x = oldX;
  }
  return horizontal !== 0 || vertical !== 0;
}
/** Called after input/carving/rope and before the selected weapon's timer updates. */
export function stepClassicMovement(
  worm: PhysicsWorm,
  terrain: PhysicsTerrainPort,
  controls: ClassicControls,
  dtMs = 11,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
): void {
  if (!worm.alive) return;
  const dt = seconds(dtMs);
  if (controls.move) {
    const speed = worm.onGround ? config.groundSpeed : config.airSpeed,
      max = worm.onGround ? config.maxGroundMoveSpeed : config.maxAirMoveSpeed;
    if (worm.moveFacing === 1) {
      if (worm.vx < f(max)) worm.vx = add(worm.vx, mul(mul(speed, dt), 90));
    } else if (worm.vx > -f(max))
      worm.vx = sub(worm.vx, mul(mul(speed, dt), 90));
  }
  let jumped = false;
  if (controls.jump && checkOnGround(worm, terrain, config)) {
    worm.vy = f(config.jumpForce);
    worm.onGround = false;
    jumped = true;
  }
  if (!worm.onGround) {
    const drag = f(config.airFriction);
    worm.vx = sub(
      worm.vx,
      mul(mul(mul(mul(worm.vx, worm.vx), Math.sign(worm.vx)), drag), dt),
    );
    worm.vy = add(
      worm.vy,
      -mul(mul(mul(mul(worm.vy, worm.vy), Math.sign(worm.vy)), drag), dt),
    );
  }
  worm.vy = add(worm.vy, mul(config.gravity, dt));
  moveAndCheckWormCollision(
    worm,
    terrain,
    dt,
    jumped,
    config,
    worm.x,
    worm.y,
    controls.jump,
  );
  if (worm.onGround) {
    worm.vx = mul(worm.vx, sub(1, config.groundFriction));
    if (Math.abs(worm.vx) < f(config.groundStopSpeed) && !controls.move)
      worm.vx = 0;
  }
}
/**
 * Native movement uses11ms while human aim uses elapsed outer input-clock time
 * (CWormHuman.cpp130–135). A catch-up call at the same outer time may pass0.
 */
export function stepWorm(
  worm: PhysicsWorm,
  worms: readonly PhysicsWorm[],
  terrain: PhysicsTerrainPort,
  input: number,
  dtMs = 11,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
  inputDtMs = dtMs,
  controlsEnabled = true,
): ClassicControls {
  const controls: ClassicControls = controlsEnabled
    ? stepClassicControls(worm, input, inputDtMs, config)
    : {
        move: false,
        jump: false,
        carve: false,
        shoot: false,
        weaponDelta: 0,
        weaponSlot: null,
      };
  // Native weapon selection clears controls without pausing existing momentum,
  // rope physics, gravity or friction. It also skips aim/input acceleration.
  if (!controlsEnabled) worm.input = 0;
  return stepWormWithControls(worm, worms, terrain, controls, dtMs, config);
}

/**
 * Common native simulation after either CWormHuman or CWormBot has produced
 * its input state. Input-side rope actions and absolute aim/facing updates have
 * already happened. Unlike human key handling, this does not detach on jump.
 */
export function stepWormWithControls(
  worm: PhysicsWorm,
  worms: readonly PhysicsWorm[],
  terrain: PhysicsTerrainPort,
  controls: ClassicControls,
  dtMs = 11,
  config: Readonly<ClassicPhysicsConfig> = CLASSIC_PHYSICS,
): ClassicControls {
  if (!worm.alive) return controls;
  if (controls.carve) {
    const d = faceDirection({ aim: worm.aim, facing: worm.moveFacing });
    terrain.carve(add(worm.x, mul(d.x, 4)), add(worm.y, mul(d.y, 4)), 4);
  }
  if (worm.rope) {
    stepClassicRope(worm, worms, terrain, seconds(dtMs), config);
    const force = ropeForce(worm, config);
    worm.vx = add(worm.vx, mul(force.x, seconds(dtMs)));
    worm.vy = add(worm.vy, mul(force.y, seconds(dtMs)));
  }
  stepClassicMovement(worm, terrain, controls, dtMs, config);
  return controls;
}
