import { JUMP, LEFT, RIGHT, isInput } from "./input.js";
import { SINGLES, type Court } from "./court.js";
import { div, isqrt, round } from "./math.js";
import { carry, separateTeammates } from "./teammates.js";
export { carry, headTop, separate } from "./teammates.js";
import * as T from "./tuning.js";
import {
  benched,
  courtOf,
  otherSide,
  playing,
  rng,
  serve,
  setTouches,
  touchesOf,
  type Ball,
  type Blob,
  type Side,
  type World,
} from "./world.js";

/**
 * One step of the court (120 a second), a pure function of the world and the bits each blob holds. The order inside
 * a step is the exe's round loop (0x4443e8): blobs move, the ball meets blobs and the net on every second step, the
 * ball moves, and once every original frame (four steps) touches are counted.
 */

const count = (value: number): number => (value + 1) % T.COUNTER;

/** Walking starts the squash cycle on the ground. */
function startSquash(blob: Blob): void {
  if (!blob.air && blob.frame === 0 && blob.dir === 0) blob.dir = 1;
}

export function stepBlob(
  blob: Blob,
  bits: number,
  step: number,
  court: Court = SINGLES,
): void {
  const low = court.blobMin[blob.side],
    high = court.blobMax[blob.side];
  if (bits & RIGHT) {
    blob.x = Math.min(blob.x + T.RUN_SPEED, high);
    startSquash(blob);
  }
  if (bits & LEFT) {
    blob.x = Math.max(blob.x - T.RUN_SPEED, low);
    startSquash(blob);
  }
  const jump = (bits & JUMP) !== 0;
  if (jump && !blob.air) {
    blob.air = true;
    // Off a teammate's head the launch is stronger: a head is a springboard.
    blob.vy = blob.on === -1 ? T.JUMP_SPEED : T.STACK_JUMP_SPEED;
    blob.on = -1;
    if (blob.frame !== T.SQUASH_FRAMES) blob.dir = 1;
  }
  if (blob.air) advanceAirborneBlob(blob, jump);
  if (step % T.FRAME_STEPS === 0) advanceSquash(blob);
}

function advanceAirborneBlob(blob: Blob, jumpHeld: boolean): void {
  blob.y += blob.vy;
  // Holding jump halves gravity: the longer the hold, the higher the jump.
  blob.vy -= jumpHeld ? T.BLOB_GRAVITY : 2 * T.BLOB_GRAVITY;
  if (blob.y > T.BLOB_CEILING) blob.y = T.BLOB_CEILING;
  if (blob.y <= T.BLOB_FLOOR) {
    blob.y = T.BLOB_FLOOR;
    blob.vy = 0;
    blob.air = false;
    blob.frame = 0;
    blob.dir = 1;
  }
}

function advanceSquash(blob: Blob): void {
  if (blob.frame === 0 && blob.dir === -1) {
    blob.dir = 0;
    return;
  }
  blob.frame += blob.dir;
  if (blob.frame >= T.SQUASH_FRAMES) {
    blob.frame = T.SQUASH_FRAMES;
    blob.dir = -1;
  }
  if (blob.frame <= 0) blob.frame = 0;
}

/** The head's or body's centre in ball units. */
export function headCentre(blob: Blob): { x: number; y: number } {
  return {
    x: blob.x * T.BU,
    y: div(blob.y, T.HU / T.BU) + T.HEAD_UP[blob.frame]! * T.BU,
  };
}
export function bodyCentre(blob: Blob): { x: number; y: number } {
  return {
    x: blob.x * T.BU,
    y: div(blob.y, T.HU / T.BU) + T.BODY_UP[blob.frame]! * T.BU,
  };
}

/** Moves the ball out along its new speed until it is `out` from (cx, cy), in at most `PUSH_PASSES` passes. */
function pushOut(world: World, cx: number, cy: number, out: number): void {
  const ball = world.ball;
  for (let pass = 0; pass < T.PUSH_PASSES; pass++) {
    const dx = ball.x - cx,
      dy = ball.y - cy;
    if (dx * dx + dy * dy > out * out) return;
    ball.x += div(ball.vx, T.PUSH_DIV);
    ball.y += div(ball.vy, T.PUSH_DIV);
  }
}

const BLOB_CONTACTS = [
  { centreOf: headCentre, hit: T.HEAD_HIT, out: T.HEAD_OUT },
  { centreOf: bodyCentre, hit: T.BODY_HIT, out: T.BODY_OUT },
] as const;

/** The ball against every blob's head, then every body, and the net's top (0x443bf0). */
export function collide(world: World): void {
  const ball = world.ball;
  const speed = isqrt(ball.vx * ball.vx + ball.vy * ball.vy);
  const blobs = playing(world);
  for (const contact of BLOB_CONTACTS)
    for (const blob of blobs) collideBlob(world, blob, contact, speed);
  collideNetTop(world, courtOf(world));
}

function collideBlob(
  world: World,
  blob: Blob,
  { centreOf, hit, out }: (typeof BLOB_CONTACTS)[number],
  speed: number,
): void {
  const ball = world.ball;
  const centre = centreOf(blob);
  let dx = ball.x - centre.x,
    dy = ball.y - centre.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= hit * hit) return;
  let d = isqrt(d2);
  if (d === 0) {
    dx = 0;
    dy = 1;
    d = 1;
  }
  ball.live = true;
  // A contact where the ball is already leaving along the normal is a graze: it bounces but is not a touch.
  if (T.GRAZE_DEN * (ball.vx * dx + ball.vy * dy) <= T.GRAZE_NUM * d * speed) {
    blob.contact = true;
    setTouches(world, otherSide(blob.side), 0);
  }
  ball.vx = round(dx * T.HIT_SPEED, d);
  ball.vy = round(dy * T.HIT_SPEED, d);
  pushOut(world, centre.x, centre.y, out);
}

function collideNetTop(world: World, court: Court): void {
  const ball = world.ball;
  let dx = ball.x - court.netTopX,
    dy = ball.y - T.NET_TOP_Y;
  if (dy > 0 && dx * dx + dy * dy < T.NET_HIT * T.NET_HIT) {
    let d = isqrt(dx * dx + dy * dy);
    if (d === 0) {
      dx = 0;
      dy = 1;
      d = 1;
    }
    ball.live = true;
    ball.vx = round(dx * T.NET_SPEED, d);
    ball.vy = round(dy * T.NET_SPEED, d);
    // Straight down on the top: a nudge either way so it never balances there.
    if (ball.vx === 0) ball.vx = rng(world, 5) - 2;
    world.netCounter = count(world.netCounter);
    pushOut(world, court.netTopX, T.NET_TOP_Y, T.NET_OUT);
  }
}

/** The ball moves, falls, and bounces off the sand, the walls and the net's pole (0x4441d0, 0x444100). */
export function stepBall(world: World): void {
  const ball = world.ball,
    court = courtOf(world);
  ball.x += ball.vx;
  ball.y += ball.vy;
  let gravity = T.BALL_GRAVITY + (world.step & 1);
  if (ball.vy < 0) gravity -= div(div(-ball.vy, T.DRAG_DIV), T.DRAG_SHIFT_DIV);
  if (ball.live) ball.vy -= gravity;
  bounceOffSand(world, court);
  bounceOffWalls(ball, court);
  bounceOffPole(world, court);
  guardNetPole(ball, court);
  ball.prevX = ball.x;
  ball.prevY = ball.y;
  ball.spin = (((ball.spin + ball.vx) % T.COUNTER) + T.COUNTER) % T.COUNTER;
}

function bounceOffSand(world: World, court: Court): void {
  const ball = world.ball;
  if (ball.y < T.BALL_FLOOR) {
    const impact = -ball.vy;
    ball.vy = div(-ball.vy * T.FLOOR_KEEP_NUM, T.FLOOR_KEEP_DEN);
    ball.vx = div(ball.vx * T.FLOOR_KEEP_NUM, T.FLOOR_KEEP_DEN);
    ball.y = T.BALL_FLOOR;
    if (impact > T.BU) world.floorCounter = count(world.floorCounter);
    if (rallyActive(world))
      pointAgainst(world, ball.x >= court.netTopX ? 1 : 0, false);
  }
}

function bounceOffWalls(ball: Ball, court: Court): void {
  if (ball.x < court.ballLeft) {
    ball.vx = -ball.vx;
    ball.x = court.ballLeft;
  }
  if (ball.x > court.ballRight) {
    ball.vx = -ball.vx;
    ball.x = court.ballRight;
  }
}

function bounceOffPole(world: World, court: Court): void {
  const ball = world.ball;
  // The pole, read the same way from either side: a ball's back edge (from the right) or its front edge seen in a
  // mirror (from the left) inside the band turns it back. The exe floors both edges in screen space, which makes the
  // left side's band a pixel narrower; mirroring keeps the court fair.
  if (!(div(ball.y, T.BU) - T.BALL_RADIUS <= T.POLE_TOP)) return;
  const towardLeft = ball.vx < 0;
  if (!towardLeft && !(ball.vx > 0)) return;
  const edge =
    div(towardLeft ? ball.x : 2 * court.netTopX - ball.x, T.BU) - T.BALL_RADIUS;
  if (court.poleLow <= edge && edge < court.poleHigh) {
    ball.x = towardLeft ? court.polePutRight : court.polePutLeft;
    ball.vx = -ball.vx;
    world.netCounter = count(world.netCounter);
  }
}

function guardNetPole(ball: Ball, court: Court): void {
  // The tunnelling guard, on the last step's position: a low ball never ends up inside or across the pole. The exe
  // watches one line left of the net; its mirror on the right is watched too.
  const across = (line: number) => ball.prevX >= line !== ball.x >= line;
  const crossed =
    ball.live && (across(court.guardLine) || across(court.guardMirror));
  if (
    ((court.guardLow <= ball.x && ball.x <= court.guardHigh) || crossed) &&
    ball.y <= T.GUARD_Y &&
    ball.prevY < T.GUARD_PREV_Y
  ) {
    ball.x =
      ball.prevX > court.netTopX
        ? court.guardPutRight
        : ball.prevX < court.netTopX
          ? court.guardPutLeft
          : ball.x;
    ball.y = ball.prevY;
    ball.vx = -ball.vx;
  }
}

/**
 * The rally is over and went against `loser`: score it, change the serve, maybe end the match. Three teams of two
 * (king of the court), the winning side stays on and the losing side walks off at the next serve, the waiting team
 * coming on in its place to serve; under rally scoring the winners score every rally, under classic only a side that
 * was receiving (the king side) scores, and a serving side that wins takes the king side without a point.
 */
export function pointAgainst(world: World, loser: Side, fault: boolean): void {
  const won = otherSide(loser);
  if (world.format === "2v2v2") {
    const team = world.onCourt[won];
    if (world.scoring === "rally" || world.server !== won)
      world.points[team] = Math.min(world.points[team]! + 1, T.SCORE_CAP);
    world.server = loser;
  } else {
    if (world.scoring === "rally" || world.server === won)
      world.score[won] = Math.min(world.score[won] + 1, T.SCORE_CAP);
    world.server = won;
  }
  world.lastFault = loser;
  world.pointCounter = count(world.pointCounter);
  for (const blob of world.blobs) blob.touches = 0;
  if (fault) {
    world.ball.vx = div(world.ball.vx, 2);
    world.ball.vy = div(world.ball.vy, 2);
  }
  if (
    world.format === "2v2v2"
      ? kingsDecided(world.points, world.onCourt[won], world.target)
      : decided(world.score, won, world.target)
  )
    world.winner = won;
  world.phase = "dead";
  world.phaseSteps = T.DEAD_STEPS;
}

/** Three teams of two, `team` has won: first to the target, no lead needed. */
export const kingsDecided = (
  points: readonly number[],
  team: number,
  target: number,
): boolean => points[team]! >= target;

/** `side` has won: the target with a lead of two, or the score cap. */
export function decided(
  score: readonly [number, number],
  side: Side,
  target: number,
): boolean {
  const mine = score[side],
    theirs = score[otherSide(side)];
  return mine >= T.SCORE_CAP || (mine >= target && mine - theirs >= 2);
}

/** Once a frame: touches counted, carrying timed, and a side's count cleared once the ball is well over the net. */
export function countTouches(world: World): void {
  const ball = world.ball,
    court = courtOf(world);
  if (ball.x >= court.clearRight) setTouches(world, 0, 0);
  else if (ball.x <= court.clearLeft) setTouches(world, 1, 0);
  for (const blob of playing(world)) {
    const live = rallyActive(world);
    if (blob.contact && !blob.prevContact) {
      // Teammates share the count: three touches a side, however they split them.
      setTouches(world, blob.side, touchesOf(world, blob.side) + 1);
      blob.hold = 0;
      blob.hits = Math.min(blob.hits + 1, T.MOST_HITS);
      world.hitCounter = count(world.hitCounter);
      world.lastTouch = blob.side;
      world.touchStep = world.step;
      if (live && blob.touches > T.MAX_TOUCHES)
        pointAgainst(world, blob.side, true);
    } else if (blob.contact) {
      blob.hold++;
      if (live && blob.hold > T.MAX_HOLD) pointAgainst(world, blob.side, true);
    }
    blob.prevContact = blob.contact;
    blob.contact = false;
  }
}

/** Every blob's feet on the sand. */
const grounded = (world: World): boolean =>
  world.blobs.every((blob) => !blob.air);

const rallyActive = (world: World): boolean =>
  world.phase === "serve" || world.phase === "rally";

function advancePhase(world: World): void {
  if (world.phase === "serve") {
    // A server who never touches the ball loses it to gravity.
    if (++world.phaseSteps >= T.SERVE_TIMEOUT) {
      world.ball.live = true;
      world.phase = "rally";
      world.phaseSteps = 0;
    }
  } else if (world.phase === "dead") {
    if (world.phaseSteps > 0) world.phaseSteps--;
    else if (grounded(world)) {
      if (world.winner !== -1) world.phase = "over";
      else serve(world);
    }
  }
}

/** One step with `inputs[slot]` held by each blob; a missing or malformed input holds nothing. */
export function stepWorld(world: World, inputs: readonly number[]): void {
  if (world.phase === "over" || world.step >= T.MAX_STEP) return;
  // During the settle after a point nobody starts a jump, so both blobs come down and the next serve can start
  // even while two players hold jump.
  const settling = world.phase === "dead";
  const bits = (slot: number) => {
    const held = inputs[slot];
    return isInput(held) ? (settling ? held & ~JUMP : held) : 0;
  };
  const court = courtOf(world),
    blobs = world.blobs;
  const before = blobs.map((blob) => blob.x),
    rode = blobs.map((blob) => blob.on);
  for (const [slot, blob] of blobs.entries())
    if (!benched(world, slot)) stepBlob(blob, bits(slot), world.step, court);
  separateTeammates(world, court);
  carry(blobs, before, rode, court);
  const live = rallyActive(world);
  if (live && world.step % 2 === 0) collide(world);
  if (world.phase === "serve" && world.ball.live) {
    world.phase = "rally";
    world.phaseSteps = 0;
  }
  stepBall(world);
  if (world.step % T.FRAME_STEPS === T.FRAME_STEPS - 1 && rallyActive(world))
    countTouches(world);
  advancePhase(world);
  world.step++;
}

/**
 * The first slot of the team that has won the match, or −1 while nobody has: on two sides the winning side (slot 0 or
 * 1), three teams of two the winning team (slot 0, 1 or 2; its teammate is three slots on).
 */
export const winnerOf = (world: World): number =>
  world.phase !== "over" || world.winner === -1
    ? -1
    : world.format === "2v2v2"
      ? world.onCourt[world.winner]
      : world.winner;
