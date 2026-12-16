import {
  BUFFER_STEPS,
  GETUP_GRACE,
  GETUP_STEPS,
  HERO_DOWN_STEPS,
  HERO_HP,
  HERO_HURT_STEPS,
  LAND_STEPS,
  LIVES,
  RESPAWN_DELAY,
  RESPAWN_INVULN,
  THROW_STEPS,
} from "./tuning.js";
import {
  FLOOR_BOTTOM,
  FLOOR_TOP,
  GRAVITY,
  HERO_MARGIN,
  SUB,
  VIEW_W,
  px,
} from "./coordinates.js";
import { clamp } from "./math.js";
import { ATTACK, JUMP, MAGIC, pressed, released } from "./input.js";
import { charge } from "./magic.js";
import { ride } from "./mount.js";
import {
  SPAWNS,
  setState,
  type Hero,
  type HeroState,
  type World,
} from "./world.js";
import {
  advanceMove,
  moveOnFoot,
  run,
  SWINGS,
  swing,
  dash,
  doubleTap,
  SIDES,
} from "./hero-moves.js";
import { lash, strike, moveStrike, slow } from "./impacts.js";

/** How long each timed hero state lasts, and what follows it. */
const HERO_AFTER: Partial<Record<HeroState, readonly [number, HeroState]>> = {
  land: [LAND_STEPS, "idle"],
  hurt: [HERO_HURT_STEPS, "idle"],
  down: [HERO_DOWN_STEPS, "getup"],
  getup: [GETUP_STEPS, "idle"],
  dead: [RESPAWN_DELAY, "respawn"],
  throw: [THROW_STEPS, "idle"],
};
/** The states a hero flies, falls or drops in under gravity, and what each lands in. */
const AIRBORNE: readonly HeroState[] = [
  "jump",
  "jumpattack",
  "knockdown",
  "respawn",
];
/** The states a hero lies fallen in, where it fell. */
const FALLEN: readonly HeroState[] = ["dead", "out"];

/**
 * A fallen hero with a life left drops back in from the top of the screen at its seat's place, at full health, its
 * magic pots kept. The
 * screen row of a figure is its depth less its height, so a height equal to the depth is a drop from row 0.
 */
function respawn(world: World, hero: Hero): void {
  const [x, y] = SPAWNS[hero.seat]!;
  hero.x = world.camX + px(x);
  hero.y = hero.z = px(y);
  hero.facing = 1;
  hero.hp = HERO_HP[hero.kind];
  setState(hero, "respawn");
}

/**
 * The party continues: every hero drops back in at its seat's place on the screen with full health and every life
 * (`LIVES`), as after a lost life, with nothing buffered and its magic pots kept. The stage goes on where it stood: the
 * camera, the waves, the enemies and the items on the floor are left as they are. Pure, like `step`: the world passed
 * in is left untouched. The room calls it once per stage, on the first CONTINUE folded after every hero is out
 * (`defeated`); a beast a hero still rode would be left on the floor riderless, wandering.
 */
export function revive(world: World): World {
  const heroIds = new Set(world.heroes.map((hero) => hero.id)),
    loose = { rider: 0, z: 0, vx: 0, vy: 0, vz: 0, timer: 0 } as const;
  const next: World = {
    ...world,
    heroes: world.heroes.map((hero) => ({ ...hero })),
    mounts: world.mounts.map((mount) =>
      heroIds.has(mount.rider)
        ? { ...mount, ...loose, state: "wander" }
        : mount,
    ),
  };
  for (const hero of next.heroes) {
    hero.lives = LIVES;
    hero.vx = hero.vy = hero.vz = 0;
    hero.attackBuf = hero.jumpBuf = hero.runBuf = hero.magicBuf = 0;
    hero.stagger = 0;
    hero.tap = hero.tapUntil = 0;
    hero.struck = [];
    respawn(next, hero);
  }
  return next;
}

/**
 * A hero's timed state runs out: landing, reeling and getting up end in idle, lying in getting up (invulnerable,
 * and for `GETUP_GRACE` after), and a fallen hero drops back in, or with no life left is out.
 */
function recover(world: World, hero: Hero): void {
  const after = HERO_AFTER[hero.state];
  if (!after || hero.timer < after[0]) return;
  if (after[1] === "getup")
    hero.invulnUntil = world.step + GETUP_STEPS + GETUP_GRACE;
  if (after[1] !== "respawn") setState(hero, after[1]);
  else if (hero.lives > 0) respawn(world, hero);
  else setState(hero, "out");
}

/**
 * Where a figure in the air comes down: a jump (with or without its stab) lands, a knockdown lies down or falls for
 * good, a drop-in stands.
 */
function land(world: World, hero: Hero): void {
  if (hero.state === "jump" || hero.state === "jumpattack")
    setState(hero, "land");
  else if (hero.state === "respawn") {
    setState(hero, "idle");
    hero.invulnUntil = world.step + RESPAWN_INVULN;
  } else if (hero.hp > 0) setState(hero, "down");
  else {
    setState(hero, "dead");
    hero.lives--;
  }
}

function advanceHero(world: World, hero: Hero) {
  // A jump keeps the momentum it launched with: no steering in the air, as in the original.
  hero.x += hero.vx;
  hero.y += hero.vy;
  if (AIRBORNE.includes(hero.state)) {
    hero.z += hero.vz;
    hero.vz -= GRAVITY;
    if (hero.z <= 0) {
      hero.z = hero.vx = hero.vy = hero.vz = 0;
      land(world, hero);
    }
  } else if (hero.state === "hurt") hero.vx = slow(hero.vx);
  // A fallen hero lies where it fell, and the camera leaves it behind rather than drag it along the screen's edge: one
  // that has just gone out too, or it would be pulled onto the screen on the step it does.
  if (!FALLEN.includes(hero.state))
    hero.x = clamp(
      hero.x,
      world.camX + HERO_MARGIN,
      world.camX + VIEW_W * SUB - HERO_MARGIN,
    );
  hero.y = clamp(hero.y, FLOOR_TOP, FLOOR_BOTTOM);
}

function activeBlade(hero: Hero) {
  const index = SWINGS.indexOf(hero.state);
  return index >= 0
    ? swing(hero, index)
    : hero.state === "dash"
      ? dash(hero)
      : undefined;
}

function bufferInput(
  world: World,
  hero: Hero,
  presses: number,
  releases: number,
) {
  if (presses & ATTACK) hero.attackBuf = BUFFER_STEPS;
  if (presses & JUMP) hero.jumpBuf = BUFFER_STEPS;
  if (presses & MAGIC) hero.magicBuf = BUFFER_STEPS;
  doubleTap(world, hero, presses & SIDES, releases & SIDES);
}

export function moveHero(world: World, hero: Hero, bits: number): void {
  const presses = pressed(bits, hero.held),
    releases = released(bits, hero.held);
  hero.held = bits;
  if (hero.state === "out") return;
  bufferInput(world, hero, presses, releases);
  // Hit-stop holds the hero, and the presses it buffers, in place.
  if (world.step <= hero.stopUntil) return;
  hero.timer++;
  if (hero.state === "ride") {
    const lashing = ride(world, hero, bits);
    if (lashing) lash(world, hero, lashing);
    return countDown(hero);
  }
  recover(world, hero);
  if (hero.state === "run") run(world, hero, bits);
  else if (hero.state === "charge") charge(world, hero, bits);
  advanceMove(world, hero, presses);
  const blade = activeBlade(hero);
  if (hero.state === "idle" || hero.state === "walk")
    moveOnFoot(world, hero, bits);
  advanceHero(world, hero);
  if (blade) strike(world, hero, blade);
  moveStrike(world, hero);
  countDown(hero);
}

/** A step of the buffered presses' lives. */
function countDown(hero: Hero): void {
  if (hero.attackBuf > 0) hero.attackBuf--;
  if (hero.jumpBuf > 0) hero.jumpBuf--;
  if (hero.runBuf > 0) hero.runBuf--;
  if (hero.magicBuf > 0) hero.magicBuf--;
}
