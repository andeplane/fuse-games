import { SUB, div, isqrt, px, toward } from "./math.js";
import * as T from "./tuning.js";
import {
  CAMERA_END,
  EXIT_X,
  PICKUP_KINDS,
  SEG,
  ceilingAt,
  floorAt,
  progress,
  segment,
} from "./level.js";
import { scrambled } from "./input.js";
import { bumping, shooting } from "./settings.js";
import { FX, type Chopper, type World } from "./world.js";
import {
  flying,
  played,
  random,
  between,
  effect,
  circleBox,
} from "./contacts.js";
import { fly } from "./flight.js";
import {
  fire,
  moveBullets,
  moveDrones,
  moveBolts,
  moveRocks,
} from "./hazards.js";

/**
 * One simulation step. The order is part of the rules: the camera and the crush zone move first, then every
 * chopper flies and meets the cave, then choppers bump, guns fire, projectiles and enemies move, pickups are
 * taken, timers run down and the round is decided. `inputs` holds each chopper's held bits by id; a missing id
 * holds nothing (so a disconnected chopper falls).
 */
export function stepWorld(
  world: World,
  inputs: ReadonlyMap<string, number>,
): void {
  world.step++;
  for (const chopper of world.choppers) {
    const raw = inputs.get(chopper.id) ?? 0;
    chopper.input = chopper.scramble > 0 ? scrambled(raw) : raw;
  }
  if (world.phase === "countdown") {
    if (world.step >= T.COUNTDOWN_STEPS) {
      world.phase = "play";
      world.phaseAt = world.step;
      world.rockAt = world.step + 480;
    }
    return;
  }
  advanceCamera(world);
  spawnSegments(world);
  crushZone(world);
  for (const chopper of world.choppers)
    if (flying(chopper)) fly(world, chopper);
  if (bumping(world.combat)) bump(world);
  if (shooting(world.combat)) fire(world);
  moveBullets(world);
  moveDrones(world);
  moveBolts(world);
  moveRocks(world);
  collectPickups(world);
  for (const chopper of world.choppers) countDown(chopper);
  world.fx = world.fx.filter((fx) => world.step - fx.at < T.FX_LIFE);
  decide(world);
}

export { flying, played } from "./contacts.js";
function advanceCamera(world: World): void {
  const end = CAMERA_END * SUB;
  if (world.camX < end) {
    const speed = Math.min(
      T.SCROLL_MAX,
      T.SCROLL_START +
        div(
          (T.SCROLL_MAX - T.SCROLL_START) * played(world),
          T.SCROLL_RAMP_STEPS,
        ),
    );
    world.scroll = Math.min(speed, end - world.camX);
    world.camX += world.scroll;
    world.crushX += world.scroll + T.CRUSH_GROW;
  } else {
    world.scroll = 0;
    world.crushX += T.CRUSH_FINALE;
  }
}

const LAST_SEGMENT = Math.ceil(EXIT_X / SEG);
function spawnSegments(world: World): void {
  while (
    world.segment <= LAST_SEGMENT &&
    world.segment * SEG * SUB < world.camX + (T.VIEW_W + 200) * SUB
  ) {
    for (const spawn of segment(world.seed, world.segment).spawns) {
      if (spawn.kind === "drone") {
        if (world.drones.length < T.MAX_DRONES)
          world.drones.push({
            id: world.nextId++,
            x: spawn.x * SUB,
            y: spawn.y * SUB,
            baseY: spawn.y * SUB,
            hp: T.DRONE_HP,
            cool: between(world, 40, 110),
            charge: 0,
            phase: between(world, 0, 159),
          });
      } else if (
        world.powerUps &&
        (spawn.kind !== "triple" || shooting(world.combat)) &&
        world.pickups.length < T.MAX_PICKUPS
      )
        world.pickups.push({
          id: world.nextId++,
          kind: PICKUP_KINDS.indexOf(spawn.kind),
          x: spawn.x * SUB,
          y: spawn.y * SUB,
        });
    }
    world.segment++;
  }
}

/** The crush zone warns, then throws a rock into the field; the throws come faster the deeper the cave. */
function crushZone(world: World): void {
  if (world.phase === "play" && world.step >= world.rockAt) {
    const x = world.crushX + px(10),
      top = ceilingAt(world.seed, x) + px(36),
      bottom = floorAt(world.seed, x) - px(36);
    if (bottom > top && world.warnings.length < T.MAX_ROCKS)
      world.warnings.push({
        id: world.nextId++,
        y: top + random(world, bottom - top),
        at: world.step + T.ROCK_WARNING_STEPS,
      });
    const depth = progress(div(world.camX, SUB));
    world.rockAt =
      world.step + 280 - div(depth * 120, 1000) + between(world, -40, 40);
  }
  for (const warning of world.warnings.filter((w) => w.at <= world.step)) {
    if (world.rocks.length < T.MAX_ROCKS)
      world.rocks.push({
        id: world.nextId++,
        x: world.crushX + px(6),
        y: warning.y,
        vx: world.scroll + between(world, px(2.4), px(3.6)),
        vy: between(world, -px(1.6), px(0.4)),
        r: between(world, px(10), px(14)),
        life: T.ROCK_LIFE,
      });
  }
  world.warnings = world.warnings.filter((w) => w.at > world.step);
}

/** Choppers that touch bounce apart: the closing speed is returned with interest, so a ram is a weapon. */
function bump(world: World): void {
  const live = world.choppers.filter(flying),
    reach = 2 * T.BUMP_R;
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i]!,
        b = live[j]!,
        dx = b.x - a.x,
        dy = b.y - a.y,
        d2 = dx * dx + dy * dy;
      if (d2 >= reach * reach) continue;
      const n = toward(dx, dy, 1024),
        overlap = reach - isqrt(d2),
        sx = div(n.x * overlap, 2048),
        sy = div(n.y * overlap, 2048);
      a.x -= sx;
      a.y -= sy;
      b.x += sx;
      b.y += sy;
      const closing = div((a.vx - b.vx) * n.x + (a.vy - b.vy) * n.y, 1024);
      if (closing <= 0) continue;
      const impulse = div(closing * 9, 10) + T.BUMP_PUSH;
      a.vx -= div(n.x * impulse, 1024);
      a.vy -= div(n.y * impulse, 1024);
      b.vx += div(n.x * impulse, 1024);
      b.vy += div(n.y * impulse, 1024);
      for (const chopper of [a, b]) {
        chopper.stun = Math.max(chopper.stun, T.BUMP_STUN);
        chopper.landed = false;
        chopper.bumps++;
      }
      effect(world, FX.bump, (a.x + b.x) >> 1, (a.y + b.y) >> 1);
    }
}

function collectPickups(world: World): void {
  world.pickups = world.pickups.filter((pickup) => {
    if (pickup.x < world.crushX) return false;
    for (const chopper of world.choppers) {
      if (
        !flying(chopper) ||
        !circleBox(
          pickup.x,
          pickup.y,
          T.PICKUP_R,
          chopper.x,
          chopper.y,
          T.CHOPPER_HW,
          T.CHOPPER_HH,
        )
      )
        continue;
      chopper.pickups++;
      effect(world, FX.pickup, pickup.x, pickup.y, chopper.slot, pickup.kind);
      powerUp(world, chopper, PICKUP_KINDS[pickup.kind]!);
      return false;
    }
    return true;
  });
}

function powerUp(
  world: World,
  chopper: Chopper,
  kind: (typeof PICKUP_KINDS)[number],
): void {
  switch (kind) {
    case "shield":
      chopper.shield = 1;
      return;
    case "triple":
      chopper.triple = T.TRIPLE_STEPS;
      return;
    case "turbo":
      chopper.turbo = T.TURBO_STEPS;
      return;
    case "scramble":
      for (const other of world.choppers)
        if (other !== chopper && flying(other)) {
          other.scramble = T.SCRAMBLE_STEPS;
          effect(world, FX.scramble, other.x, other.y, other.slot);
        }
      return;
    case "shock": {
      effect(world, FX.shock, chopper.x, chopper.y, chopper.slot);
      const radius = T.SHOCK_RADIUS,
        inside = (x: number, y: number) => {
          const dx = x - chopper.x,
            dy = y - chopper.y;
          return dx * dx + dy * dy < radius * radius;
        };
      for (const other of world.choppers) {
        if (other === chopper || !flying(other) || !inside(other.x, other.y))
          continue;
        const dx = other.x - chopper.x,
          dy = other.y - chopper.y,
          distance = isqrt(dx * dx + dy * dy),
          strength = div(
            T.SHOCK_PUSH * (1000 - div(600 * distance, radius)),
            1000,
          ),
          push = toward(dx, dy, strength);
        other.vx += push.x;
        other.vy += push.y;
        other.stun = Math.max(other.stun, T.SHOCK_STUN);
        other.landed = false;
      }
      world.bolts = world.bolts.filter((bolt) => !inside(bolt.x, bolt.y));
      world.rocks = world.rocks.filter((rock) => {
        if (!inside(rock.x, rock.y)) return true;
        effect(world, FX.shatter, rock.x, rock.y);
        return false;
      });
      return;
    }
  }
}

function countDown(chopper: Chopper): void {
  if (chopper.stun > 0) chopper.stun--;
  if (chopper.grace > 0) chopper.grace--;
  if (chopper.cool > 0) chopper.cool--;
  if (chopper.triple > 0) chopper.triple--;
  if (chopper.turbo > 0) chopper.turbo--;
  if (chopper.scramble > 0) chopper.scramble--;
}

/**
 * The round ends when a chopper reaches the exit (the furthest one that step, then the lower seat), or when one
 * chopper is left flying (none: a draw). A chopper alone in the cave plays until it crashes or escapes.
 */
function decide(world: World): void {
  if (world.winner !== null || world.phase !== "play") return;
  const escaped = world.choppers
    .filter((c) => c.exited && c.endedAt === world.step)
    .sort((a, b) => b.x - a.x || a.slot - b.slot);
  const still = world.choppers.filter(flying);
  if (escaped[0]) finish(world, escaped[0].id);
  else if (world.choppers.length > 1 ? still.length <= 1 : still.length === 0)
    finish(world, still[0]?.id ?? "");
}
function finish(world: World, winner: string): void {
  world.winner = winner;
  world.phase = "outro";
  world.phaseAt = world.step;
}

/** The round is over and its outro has played. */
export const roundDone = (world: World): boolean =>
  world.phase === "outro" && world.step - world.phaseAt >= T.OUTRO_STEPS;
