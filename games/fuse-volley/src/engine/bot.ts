import { JUMP, LEFT, RIGHT } from "./input.js";
import { div, mix } from "./math.js";
import { stepBall, stepWorld } from "./step.js";
import * as T from "./tuning.js";
import {
  benched,
  cloneWorld,
  courtOf,
  otherSide,
  playing,
  team,
  touchesOf,
  type Blob,
  type Side,
  type World,
} from "./world.js";

/**
 * The bot: ordinary held bits read off the world like a player reads the screen, asked once per log tick inside the
 * fold, so every device computes the same answer (it is covered by `RULES` and the golden recording). It gets no
 * privileged physics: it plays out a few ways of meeting the ball on a copy of the world, with the other blobs standing
 * still, and does whatever sends the ball over the net best. It never moves the world: its aim error comes from the
 * match seed and the touch count, not from the world's generator.
 *
 * Two a side, the teammate nearer where the ball comes down takes it and the other gets out of the way; between
 * rallies the one nearer the net covers the front and the other the back. A human teammate is read the same way, so a
 * bot leaves a ball its human partner is closer to.
 *
 * Three a side, the nearest of the three takes the ball and the other two step to the front, middle or back spots the
 * ball is not coming down on. Three teams of two, a team on court plays as two a side and a waiting one stands still.
 *
 * It thinks in its own frame, as if it played the left side: x runs from its own wall (0) to the net.
 */
export const BOT_LEVELS = [0, 1, 2] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export const isBotLevel = (value: unknown): value is BotLevel =>
  value === 0 || value === 1 || value === 2;

interface Skill {
  /** Steps it waits after the other side's touch before it reacts. */
  delay: number;
  /** Largest aim error either way, px. */
  error: number;
  /** It jumps to meet high balls instead of waiting for them to drop. */
  attacks: boolean;
}
const SKILL: Readonly<Record<BotLevel, Skill>> = {
  0: { delay: 60, error: 22, attacks: false },
  1: { delay: 24, error: 10, attacks: true },
  2: { delay: 0, error: 0, attacks: true },
};

/** Looks this many steps ahead for a landing, and this many for its own touch. */
const LOOKAHEAD = 480;
const REACH = 96;
/** The ball centre's height, px, where it meets a standing blob's head. */
const CONTACT_Y = 230;
/** Where it waits for the other side's ball, px from the net: one a side, then the front and back of two. */
const HOME = 210,
  FRONT_HOME = 220,
  BACK_HOME = 490;
/** Three a side, where the three wait, px from the net: front, middle and back. */
const TRIPLE_HOMES = [190, 430, 690] as const;
/** How far behind the ball (towards its own wall) it tries standing, px. */
const OFFSETS = [4, 16, 28] as const;
/** Two a side it may stand further behind the ball too: a flatter hit carries a deep ball over the net. */
const WIDE_OFFSETS = [4, 16, 28, 40, 50] as const;
/** Close enough: it moves 18 px a tick, so nearer than this it stands still. */
const SLACK = 9;

/** x in px seen from `side`'s own wall. */
const own = (world: World, side: Side, px: number): number =>
  side === 0 ? px : courtOf(world).w - px;
/** A ball x (in ball units) in px seen from `side`'s own wall, rounded the same way on both sides. */
const ownBall = (world: World, side: Side, units: number): number =>
  div(side === 0 ? units : courtOf(world).w * T.BU - units, T.BU);

/** A copy of the world the bot can play forward without touching the real one. */
const copy = cloneWorld;

/** Where the ball, untouched, first comes down through `height` px: its own-frame x, or undefined if not soon. */
export function landing(
  world: World,
  side: Side,
  height: number,
): number | undefined {
  if (!world.ball.live) return;
  const ghost: World = { ...world, phase: "dead", ball: { ...world.ball } };
  const line = height * T.BU;
  for (let i = 0; i < LOOKAHEAD; i++) {
    stepBall(ghost);
    ghost.step++;
    if (ghost.ball.vy < 0 && ghost.ball.y <= line)
      return ownBall(world, side, ghost.ball.x);
  }
  return;
}

/** Move in the chosen side's frame, allowing the bot to hold position within one half-tick. */
function walk(side: Side, x: number, target: number): number {
  if (target > x + SLACK) return side === 0 ? RIGHT : LEFT;
  if (target < x - SLACK) return side === 0 ? LEFT : RIGHT;
  return 0;
}

function approach(
  world: World,
  me: Blob,
  target: number,
  jump: boolean,
  step: number,
): number {
  const bits = walk(me.side, own(world, me.side, me.x), target);
  return jump && (step === 0 || (me.air && me.vy > 0)) ? bits | JUMP : bits;
}

/** A direct shot is best far from the other side's players. */
function shotScore(world: World, side: Side, land: number): number {
  const court = courtOf(world);
  if (court.team === 1) {
    // Deep or tight to the net are both hard to return; the middle of their half is easiest for them.
    return 800 + abs(land - court.net - 200);
  }
  let gap = 300;
  for (const other of playing(world)) {
    if (other.side === side) continue;
    const away = abs(land - own(world, side, other.x));
    if (away < gap) gap = away;
  }
  return 800 + gap;
}

function touchScore(world: World, side: Side): number {
  const land = landing(world, side, T.BALL_FLOOR / T.BU);
  if (land === undefined) return 0;
  const court = courtOf(world);
  if (land > court.net) return shotScore(world, side, land);
  const used = touchesOf(world, side);
  if (used >= T.MAX_TOUCHES) return -800;
  if (court.team === 1) return 200 - used * 50;
  // A set is as good as how easily the next touch goes over: near the net, but not on it.
  const short = court.net - 140 - land;
  return 300 - used * 100 - (short < 0 ? -short * 2 : short) / 4;
}

/**
 * How good it is to walk towards `target` (and jump at once, if `jump`): the touch is played out on a copy and scored
 * by where the ball then comes down. Over the net is best; a set on its own side with touches to spare is next; a
 * miss or a fourth touch is worst.
 */
function plan(
  world: World,
  slot: number,
  target: number,
  jump: boolean,
): number {
  const ghost = copy(world);
  const me = ghost.blobs[slot]!,
    side = me.side;
  const hits = ghost.hitCounter,
    points = ghost.pointCounter;
  const inputs = world.blobs.map(() => 0);
  for (let i = 0; i < REACH; i++) {
    if (i % T.STEPS_PER_TICK === 0)
      inputs[slot] = approach(world, me, target, jump, i);
    stepWorld(ghost, inputs);
    if (ghost.pointCounter !== points)
      return ghost.lastFault === side ? -1000 : 1000;
    if (ghost.hitCounter !== hits && ghost.lastTouch === side)
      return touchScore(ghost, side);
  }
  return -100;
}

const abs = (value: number): number => (value < 0 ? -value : value);

/**
 * Of two teammates, whether `me` is the one for a ball coming down at `spot` (own frame): the nearer, and level, the
 * first of the side (slots 0 and 1), which reads the same from either side, so the court stays fair.
 */
function takes(world: World, me: Blob, mate: Blob, spot: number): boolean {
  const mine = abs(spot - own(world, me.side, me.x)),
    theirs = abs(spot - own(world, mate.side, mate.x));
  return (
    mine < theirs ||
    (mine === theirs && world.blobs.indexOf(me) < world.blobs.indexOf(mate))
  );
}

interface Position {
  world: World;
  slot: number;
  me: Blob;
  mates: Blob[];
  net: number;
  move: (target: number) => number;
}

/** Nearer the net, or the lower slot when level. */
function ahead({ world, me }: Position, other: Blob): boolean {
  const at = own(world, me.side, other.x),
    mine = own(world, me.side, me.x);
  return (
    at > mine ||
    (at === mine && world.blobs.indexOf(other) < world.blobs.indexOf(me))
  );
}

function home(position: Position): number {
  const { net, mates } = position;
  if (mates.length === 0) return net - HOME;
  const rank = mates.filter((other) => ahead(position, other)).length;
  if (mates.length === 2) return net - TRIPLE_HOMES[rank]!;
  return net - (rank === 0 ? FRONT_HOME : BACK_HOME);
}

/** Three a side, the two non-takers cover the free spots in their current order. */
function room(position: Position, spot: number): number {
  const { world, me, net, mates } = position;
  const free = TRIPLE_HOMES.map((out) => net - out)
    .sort((a, b) => abs(spot - b) - abs(spot - a) || b - a)
    .slice(0, 2)
    .sort((a, b) => b - a);
  const taker = (blob: Blob) =>
    team(world, me.side).every(
      (other) => other === blob || takes(world, blob, other, spot),
    );
  const nearer = mates.filter(
    (other) => !taker(other) && ahead(position, other),
  ).length;
  return free[nearer] ?? free[0]!;
}

function takesBall({ world, me, mates }: Position, spot: number): boolean {
  return mates.every((other) => takes(world, me, other, spot));
}

function chooseShot(position: Position, skill: Skill, centre: number): number {
  const { world, slot, me, mates, move } = position;
  const side = me.side;
  // Its own aim error for this touch of the rally, the same on every device.
  const spread = skill.error * 2 + 1;
  const aim =
    skill.error === 0
      ? 0
      : (mix(world.seed, world.hitCounter, world.pointCounter, side) % spread) -
        skill.error;
  const serving = world.phase === "serve" && !world.ball.live;
  let best = -Infinity,
    bits = move(centre - OFFSETS[1] + aim);
  for (const offset of mates.length > 0 ? WIDE_OFFSETS : OFFSETS) {
    const target = centre - offset + aim;
    for (const jump of serving || skill.attacks ? [false, true] : [false]) {
      // A serve needs a jump: the ball hovers above a standing head.
      if (serving && !jump) continue;
      const score = plan(world, slot, target, jump);
      if (score > best) {
        best = score;
        bits = move(target) | (jump ? JUMP : 0);
      }
    }
  }
  // Waiting is better than a jump that misses: only jump on a plan that touches the ball.
  if (bits & JUMP && best < 0) bits &= ~JUMP;
  return bits;
}

function serveInput(position: Position, skill: Skill, bx: number): number {
  const { world, me, move } = position;
  if (world.server !== me.side || !takesBall(position, bx))
    return move(home(position));
  // A moment's pause before serving, so the other side sees it coming.
  if (world.phaseSteps < 60) return move(bx - OFFSETS[1]);
  return chooseShot(position, skill, bx);
}

function rallyInput(position: Position, skill: Skill): number {
  const { world, me, mates, net, move } = position;
  if (
    world.lastTouch === otherSide(me.side) &&
    world.step - world.touchStep < skill.delay
  )
    return 0;
  const land = landing(world, me.side, CONTACT_Y);
  if (land === undefined || land > net - 8) return move(home(position));
  if (takesBall(position, land)) return chooseShot(position, skill, land);
  if (mates.length === 2) return move(room(position, land));
  // Two a side: the teammate nearer the ball plays it; the other makes room, front or back.
  return move(
    land > net - (net - T.NET_GAP) / 2 ? net - BACK_HOME : net - FRONT_HOME,
  );
}

export function botInput(
  world: World,
  slot: number,
  level: BotLevel = 2,
): number {
  const me = world.blobs[slot];
  if (!me || benched(world, slot)) return 0;
  const x = own(world, me.side, me.x);
  const move = (target: number) => walk(me.side, x, target);
  const position: Position = {
    world,
    slot,
    me,
    move,
    net: courtOf(world).net,
    mates: team(world, me.side).filter((blob) => blob !== me),
  };
  if (world.phase === "over" || world.phase === "dead")
    return move(home(position));
  const bx = ownBall(world, me.side, world.ball.x);
  // Hold jump while rising, then release before landing so the next jump is deliberate.
  if (me.air) return (me.vy > 0 ? JUMP : 0) | move(bx - OFFSETS[1]);
  if (world.phase === "serve" && !world.ball.live)
    return serveInput(position, SKILL[level], bx);
  return rallyInput(position, SKILL[level]);
}
