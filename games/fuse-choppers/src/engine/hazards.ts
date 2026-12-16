import { SUB, div, px, toward, wave } from "./math.js";
import * as T from "./tuning.js";
import { ceilingAt, floorAt, progress, segmentsNear } from "./level.js";
import { FIRE } from "./input.js";
import {
  FX,
  rightEdge,
  type Bolt,
  type Drone,
  type Bullet,
  type Chopper,
  type World,
} from "./world.js";
import {
  flying,
  between,
  effect,
  circleBox,
  platformBox,
  hurt,
} from "./contacts.js";

export function fire(world: World): void {
  for (const chopper of world.choppers) {
    if (!flying(chopper) || !(chopper.input & FIRE) || chopper.cool > 0)
      continue;
    chopper.cool = chopper.triple > 0 ? T.TRIPLE_COOLDOWN : T.FIRE_COOLDOWN;
    const spread = chopper.triple > 0 ? [-px(1.2), 0, px(1.2)] : [0];
    for (const vy of spread) {
      if (world.bullets.length >= T.MAX_BULLETS) break;
      world.bullets.push({
        id: world.nextId++,
        owner: chopper.slot,
        x: chopper.x + chopper.face * px(26),
        y: chopper.y + px(5),
        vx: world.scroll + chopper.vx + chopper.face * T.BULLET_SPEED,
        vy,
        life: T.BULLET_LIFE,
      });
    }
  }
}

/** Whether a point falls inside the cave's rock or a floating platform. */
function solid(world: World, x: number, y: number, r = 0): boolean {
  if (y - r < ceilingAt(world.seed, x) || y + r > floorAt(world.seed, x))
    return true;
  for (const part of segmentsNear(
    world.seed,
    div(x - r, SUB),
    div(x + r, SUB) + 1,
  ))
    for (const platform of part.platforms) {
      const box = platformBox(platform);
      if (
        circleBox(
          x,
          y,
          Math.max(r, 1),
          (box.x0 + box.x1) >> 1,
          (box.y0 + box.y1) >> 1,
          (box.x1 - box.x0) >> 1,
          (box.y1 - box.y0) >> 1,
        )
      )
        return true;
    }
  return false;
}

const onScreen = (world: World, x: number, margin: number) =>
  x > world.camX - margin && x < rightEdge(world) + margin;

const SHOT_MARGIN = px(40);

/** Advance a gunshot and report whether it can still hit a target this step. */
function advanceShot(
  world: World,
  shot: Bolt | Bullet,
  owner?: number,
): boolean {
  shot.x += shot.vx;
  shot.y += shot.vy;
  if (--shot.life <= 0 || !onScreen(world, shot.x, SHOT_MARGIN)) return false;
  if (!solid(world, shot.x, shot.y)) return true;
  effect(world, FX.spark, shot.x, shot.y, owner);
  return false;
}

/** The first eligible pilot in simulation order gets the impact. */
function hitPilot(
  world: World,
  shot: { x: number; y: number },
  radius: number,
  owner?: number,
): Chopper | undefined {
  return world.choppers.find(
    (pilot) =>
      pilot.slot !== owner &&
      flying(pilot) &&
      circleBox(
        shot.x,
        shot.y,
        radius,
        pilot.x,
        pilot.y,
        T.CHOPPER_HW,
        T.CHOPPER_HH,
      ),
  );
}

function passesDrones(
  world: World,
  bullet: Bullet,
  owner: Chopper | undefined,
) {
  for (const drone of world.drones) {
    // A drone downed by an earlier bullet this step takes no more hits (and no more credit).
    if (drone.hp <= 0) continue;
    if (
      !circleBox(
        bullet.x,
        bullet.y,
        T.BULLET_R,
        drone.x,
        drone.y,
        T.DRONE_HW,
        T.DRONE_HH,
      )
    )
      continue;
    drone.hp--;
    if (drone.hp <= 0) {
      if (owner) owner.downed++;
      effect(world, FX.droneDown, drone.x, drone.y, bullet.owner);
    } else effect(world, FX.droneHit, bullet.x, bullet.y, bullet.owner);
    return false;
  }
  return true;
}
export function moveBullets(world: World): void {
  world.bullets = world.bullets.filter((bullet) => {
    if (!advanceShot(world, bullet, bullet.owner)) return false;
    const owner = world.choppers.find((c) => c.slot === bullet.owner);
    const target = hitPilot(world, bullet, T.BULLET_R, bullet.owner);
    if (target) {
      // A nudge, never a kill: the push and the wobble do the damage.
      target.vx += (bullet.vx - world.scroll >= 0 ? 1 : -1) * T.BULLET_PUSH;
      target.vy += (bullet.id % 2 ? -1 : 1) * T.BULLET_LIFT_PUSH;
      target.stun = Math.max(target.stun, T.BULLET_STUN);
      target.landed = false;
      if (owner) owner.hits++;
      effect(world, FX.hit, bullet.x, bullet.y, target.slot);
      return false;
    }

    return passesDrones(world, bullet, owner);
  });
  world.drones = world.drones.filter((drone) => drone.hp > 0);
}

function chargeDrone(world: World, drone: Drone, depth: number) {
  const inView =
    drone.x < rightEdge(world) - px(30) && drone.x > world.camX + px(40);
  if (inView && world.phase === "play") {
    if (drone.charge > 0) {
      if (--drone.charge === 0) shootBolt(world, drone.x, drone.y);
    } else if (--drone.cool <= 0) {
      drone.charge = T.DRONE_CHARGE;
      drone.cool = between(world, 100, 150) - div(depth * 40, 1000);
    }
  }
}
function bumpDrone(world: World, drone: Drone) {
  for (const chopper of world.choppers) {
    if (
      !flying(chopper) ||
      chopper.stun >= 10 ||
      Math.abs(chopper.x - drone.x) >= T.CHOPPER_HW + T.DRONE_HW ||
      Math.abs(chopper.y - drone.y) >= T.CHOPPER_HH + T.DRONE_HH
    )
      continue;
    chopper.vx += (chopper.x >= drone.x ? 1 : -1) * px(3);
    chopper.vy += (chopper.y >= drone.y ? 1 : -1) * px(2);
    chopper.stun = 24;
    chopper.landed = false;
    effect(world, FX.bump, chopper.x, chopper.y, chopper.slot);
  }
}
export function moveDrones(world: World): void {
  const depth = progress(div(world.camX, SUB));
  world.drones = world.drones.filter((drone) => {
    drone.x -= T.DRONE_DRIFT;
    drone.y =
      drone.baseY + div(wave(world.step + drone.phase, 160) * px(22), 1000);
    if (drone.x - T.DRONE_HW < world.crushX) {
      effect(world, FX.droneDown, drone.x, drone.y);
      return false;
    }
    if (drone.x < world.camX - px(60)) return false;

    chargeDrone(world, drone, depth);
    bumpDrone(world, drone);
    return true;
  });
}

function shootBolt(world: World, x: number, y: number): void {
  let target: Chopper | undefined,
    best = Infinity;
  for (const chopper of world.choppers) {
    if (!flying(chopper)) continue;
    const dx = chopper.x - x,
      dy = chopper.y - y,
      d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      target = chopper;
    }
  }
  if (!target || world.bolts.length >= T.MAX_BOLTS) return;
  const aim = toward(target.x - x, target.y - y, T.BOLT_SPEED);
  world.bolts.push({
    id: world.nextId++,
    x: x - px(18),
    y: y + px(4),
    vx: world.scroll + aim.x,
    vy: aim.y,
    life: T.BOLT_LIFE,
  });
  effect(world, FX.bolt, x - px(18), y + px(4));
}

export function moveBolts(world: World): void {
  world.bolts = world.bolts.filter((bolt) => {
    if (!advanceShot(world, bolt)) return false;
    const chopper = hitPilot(world, bolt, T.BOLT_R);
    if (!chopper) return true;
    const push = toward(bolt.vx - world.scroll, bolt.vy, T.BOLT_PUSH);
    chopper.vx += push.x;
    chopper.vy += push.y;
    chopper.stun = Math.max(chopper.stun, T.BOLT_STUN);
    chopper.landed = false;
    effect(world, FX.hit, bolt.x, bolt.y, chopper.slot);
    return false;
  });
}

export function moveRocks(world: World): void {
  world.rocks = world.rocks.filter((rock) => {
    rock.vy += T.ROCK_GRAVITY;
    rock.x += rock.vx;
    rock.y += rock.vy;
    if (--rock.life <= 0 || rock.x > rightEdge(world) + px(60)) return false;
    if (solid(world, rock.x, rock.y, rock.r)) {
      effect(world, FX.shatter, rock.x, rock.y);
      return false;
    }
    const chopper = hitPilot(world, rock, rock.r);
    if (!chopper) return true;
    if (!hurt(world, chopper, "rock")) {
      const away = toward(chopper.x - rock.x, chopper.y - rock.y, px(4));
      chopper.vx += away.x;
      chopper.vy += away.y;
    }
    effect(world, FX.shatter, rock.x, rock.y);
    return false;
  });
}
