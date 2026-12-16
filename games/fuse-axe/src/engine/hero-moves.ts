import {
  BACK_ATTACK,
  BACK_WINDOW,
  BUFFER_STEPS,
  COMBO,
  DASH,
  DIAGONAL,
  type Dash,
  GRAB_HOLD,
  GRAB_REACH,
  GRAB_STEPS,
  LANE,
  RUN,
  RUN_GAP,
  RUN_TAP,
  type Swing,
  THROWABLE,
  WALK,
} from "./tuning.js";
import { JUMP_VZ } from "./coordinates.js";
import { div } from "./math.js";
import { DOWN, JUMP, LEFT, RIGHT, UP } from "./input.js";
import { conjure, conjures } from "./magic.js";
import { board } from "./mount.js";
import { setState, type Hero, type HeroState, type World } from "./world.js";
import { throwHeld } from "./throws.js";

/** The walk the held directions ask for; opposite directions cancel and a diagonal is no faster than straight. */
function walk(hero: Hero, bits: number): void {
  const dx = (bits & RIGHT ? 1 : 0) - (bits & LEFT ? 1 : 0),
    dy = (bits & DOWN ? 1 : 0) - (bits & UP ? 1 : 0),
    speed = WALK[hero.kind],
    scale = dx !== 0 && dy !== 0 ? DIAGONAL : 256;
  hero.vx = dx * div(speed.x * scale, 256);
  hero.vy = dy * div(speed.y * scale, 256);
  if (dx !== 0) hero.facing = dx > 0 ? 1 : -1;
}

export const SWINGS: readonly HeroState[] = ["attack1", "attack2", "attack3"];

/** A swing starts from a standstill and with a clean slate of enemies struck. */
function startSwing(hero: Hero, index: number): void {
  hero.state = SWINGS[index]!;
  hero.timer = hero.vx = hero.vy = hero.attackBuf = 0;
  hero.struck = [];
}

/**
 * A swing's step. Presses in the wind-up are dropped; once the blade's window has passed, a press waiting from the
 * window or the recovery chains the next swing (the finisher ends the combo, and a press then waits for idle); at
 * the recovery's end the hero is idle again. Returns the swing while its blade is out.
 */
export function swing(hero: Hero, index: number): Swing | undefined {
  const frames = COMBO[hero.kind][index]!,
    hits = frames.startup + frames.active;
  if (hero.timer < frames.startup) hero.attackBuf = 0;
  else if (hero.timer < hits) return frames;
  else if (hero.attackBuf > 0 && index < SWINGS.length - 1)
    startSwing(hero, index + 1);
  else if (hero.timer >= hits + frames.recovery) setState(hero, "idle");
  return undefined;
}

export const SIDES = LEFT | RIGHT;

/**
 * Follows Left and Right for the run's double tap, from presses and releases alone, so a rollback replays it. A press
 * of one direction starts a tap of it, and any other press of either cancels whatever was waiting; letting go of it
 * by `RUN_TAP` steps makes it a tap, and a second press of it within `RUN_GAP` steps of that waits `BUFFER_STEPS`
 * as the run's. Letting go of a direction held too long, or of the second press, leaves nothing.
 */
export function doubleTap(
  world: World,
  hero: Hero,
  down: number,
  up: number,
): void {
  if (up & hero.tap)
    if (world.step <= hero.tapUntil) hero.tapUntil = world.step + RUN_GAP;
    else hero.tap = hero.tapUntil = hero.runBuf = 0;
  if (!down) return;
  if (down === hero.tap && world.step <= hero.tapUntil) {
    hero.runBuf = BUFFER_STEPS;
    hero.tapUntil = 0;
  } else {
    hero.tap = down === SIDES ? 0 : down;
    hero.tapUntil = hero.tap ? world.step + RUN_TAP : 0;
    hero.runBuf = 0;
  }
}

/** A run's step: its speed along the road the way the hero faces, steered in depth at the walk's pace. */
function stride(hero: Hero, bits: number): void {
  hero.vx = hero.facing * RUN[hero.kind];
  hero.vy = ((bits & DOWN ? 1 : 0) - (bits & UP ? 1 : 0)) * WALK[hero.kind].y;
}

/** A jump leaves the floor with the hero's velocity this step, which it keeps until it lands. */
function leap(hero: Hero): void {
  setState(hero, "jump");
  hero.vz = JUMP_VZ;
  hero.jumpBuf = 0;
}

/**
 * A run's step. It ends, leaving the hero free to walk on this step, once its direction is let go or the other one
 * held; Magic from it stops to charge or cast (`magic.ts`), Attack dashes and Jump leaps, carrying the run's speed.
 */
export function run(world: World, hero: Hero, bits: number): void {
  if ((bits & SIDES) !== (hero.facing > 0 ? RIGHT : LEFT))
    setState(hero, "idle");
  else if (conjures(world, hero)) conjure(world, hero, bits);
  else if (hero.attackBuf > 0) {
    setState(hero, "dash");
    hero.vx = hero.facing * DASH[hero.kind].speed;
    hero.vy = hero.attackBuf = 0;
    hero.struck = [];
  } else {
    stride(hero, bits);
    if (hero.jumpBuf > 0) leap(hero);
  }
}

/**
 * A dash's step: it slides on with its blow out for its active steps (the first is the step it began), then stands
 * through the recovery and is idle again. Returns the blow while it is out.
 */
export function dash(hero: Hero): Dash | undefined {
  const frames = DASH[hero.kind];
  if (hero.timer < frames.active) return frames;
  hero.vx = 0;
  if (hero.timer >= frames.active + frames.recovery) setState(hero, "idle");
  return undefined;
}

// ---- the back attack, the jump attack and the throw ----

/**
 * Attack and Jump pressed on the floor within `BACK_WINDOW` steps of each other are the back attack, and neither press
 * waits for the other: the first acts at once, and the second, within the window of it, turns the slash still
 * winding up or the jump still leaving the floor into the back attack (`advanceMove`). Both waiting as the hero comes
 * free make it when they were pressed within the window of each other (their buffers count down together); further
 * apart, Attack goes first as before and the Jump waits out its buffer. A run never makes it (`runningJump`).
 */
const paired = (hero: Hero): boolean =>
  hero.attackBuf > 0 &&
  hero.jumpBuf > 0 &&
  Math.abs(hero.attackBuf - hero.jumpBuf) <= BACK_WINDOW;

/** The back attack starts on the floor, from a standstill, keeping the hero's facing, with no enemy yet struck. */
function backAttack(hero: Hero): void {
  hero.state = "backattack";
  hero.timer = hero.z = hero.vx = hero.vy = hero.vz = 0;
  hero.attackBuf = hero.jumpBuf = 0;
  hero.struck = [];
}

/**
 * A jump from a run carries the run's speed along the road, faster than any walk. The back attack never comes from a
 * run: Attack in one dashes, and Attack in its jump is the jump attack however soon it follows the take-off.
 */
const runningJump = (hero: Hero): boolean =>
  Math.abs(hero.vx) > WALK[hero.kind].x;

function jumpAttack(hero: Hero, pairs: boolean) {
  if (pairs && !runningJump(hero)) return backAttack(hero);
  setState(hero, "jumpattack");
  hero.attackBuf = 0;
  hero.struck = [];
}

/**
 * The moves beyond the combo, on the steps they run (before the swings and the free hero's choice): a Jump pressed
 * within `BACK_WINDOW` steps of a slash beginning, or an Attack within it of a standing or walking jump leaving the
 * floor, is the back attack; any other Attack in the air is the jump attack, once a jump; the back attack ends in
 * idle once its recovery is over, and the grab in the throw once `GRAB_STEPS` have passed.
 */
export function advanceMove(world: World, hero: Hero, presses: number): void {
  const pairs = hero.timer <= BACK_WINDOW;
  if (hero.state === "attack1" && pairs && (presses & JUMP) !== 0)
    backAttack(hero);
  else if (hero.state === "jump" && hero.attackBuf > 0) {
    jumpAttack(hero, pairs);
  } else if (hero.state === "backattack") {
    const { startup, active, recovery } = BACK_ATTACK[hero.kind];
    if (hero.timer >= startup + active + recovery) setState(hero, "idle");
  } else if (hero.state === "grab" && hero.timer >= GRAB_STEPS)
    throwHeld(world, hero);
}

/**
 * A free hero's Attack: holding toward a dazed (`hurt`) enemy of a throwable kind within `GRAB_REACH` in front, in
 * its lane, it grabs the first such in id order, which waits `held` in its hands; otherwise it begins the combo.
 */
function attack(world: World, hero: Hero, bits: number): void {
  const toward = (bits & RIGHT ? 1 : 0) - (bits & LEFT ? 1 : 0);
  const enemy = world.enemies.find((each) => {
    const ahead = (each.x - hero.x) * toward;
    return (
      toward === hero.facing &&
      each.state === "hurt" &&
      THROWABLE[each.kind] &&
      ahead >= 0 &&
      ahead <= GRAB_REACH &&
      Math.abs(each.y - hero.y) <= LANE
    );
  });
  if (!enemy) return startSwing(hero, 0);
  setState(hero, "grab");
  hero.vx = hero.vy = hero.attackBuf = 0;
  setState(enemy, "held");
  enemy.holder = hero.id;
  enemy.vx = enemy.target = 0;
  enemy.facing = hero.facing > 0 ? -1 : 1;
  enemy.x = hero.x + hero.facing * GRAB_HOLD;
  enemy.y = hero.y;
}

export function moveOnFoot(world: World, hero: Hero, bits: number) {
  walk(hero, bits);
  // Magic comes first, as from a run: it spends a pot on purpose, so no Attack or Jump pressed with it takes it over.
  // (`conjures` is false at camp, where the pots are kept for the road.)
  if (conjures(world, hero)) return conjure(world, hero, bits);
  if (paired(hero)) return backAttack(hero);
  if (hero.attackBuf > 0) return attack(world, hero, bits);
  if (hero.jumpBuf > 0) {
    if (!board(world, hero)) leap(hero);
  } else if (hero.runBuf > 0 && (bits & SIDES) === hero.tap) {
    setState(hero, "run");
    hero.facing = hero.tap === RIGHT ? 1 : -1;
    hero.runBuf = 0;
    stride(hero, bits);
  } else setState(hero, hero.vx !== 0 || hero.vy !== 0 ? "walk" : "idle");
}
