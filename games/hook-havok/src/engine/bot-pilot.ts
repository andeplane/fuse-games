import { MAPS, type Platform } from "./maps.js";
import {
  CHEST_OFFSET,
  SPEED_CAP,
  steeringAcceleration,
  perTick,
  perTickSquared,
  HOOK_SPEED,
  BODY,
  HALF,
  NEUTRAL,
  ROPE_MIN,
  S,
  type Input,
  type Tuning,
  type World,
} from "./world.js";
import { sweep } from "./collision.js";

/** Run and jump, walk off an edge, drop through the ledge, or hook and climb. */
export const JUMP = 1,
  FALL = 2,
  DROP = 3,
  HOOK = 4;
export type EdgeKind = typeof JUMP | typeof FALL | typeof DROP | typeof HOOK;
export interface Edge {
  from: number;
  to: number;
  kind: EdgeKind;
  /** Launch point on `from`, world units, and the run-up direction (0: from a standstill). */
  x: number;
  dir: -1 | 0 | 1;
  /** Where a HOOK edge aims, world units. */
  ax: number;
  ay: number;
  /** Measured ticks from a standing launch to landing on `to`. */
  cost: number;
}
export interface NavGraph {
  edges: readonly Edge[];
  /** Edge indices leaving each ledge. */
  out: readonly (readonly number[])[];
  /** Shortest ticks from ledge to ledge (Infinity when unreachable). */
  dist: readonly (readonly number[])[];
}
/** The pilot's own memory; a bot's mind holds it in checkpointed state. */
export interface Course {
  /** The edge being flown, or −1. */
  edge: number;
  /** The ledge a rescue aims for when no edge is being flown, or −1. */
  hop: number;
  /** What the hook is doing: nothing, climbing, or striking (the caller's). */
  task: number;
}
export const TASK_NONE = 0,
  TASK_HOOK = 1,
  TASK_STRIKE = 2;
/** Keeper motion constants in subunits per tick, as `step` derives them. */
export interface Physics {
  width: number;
  height: number;
  gravity: number;
  run: number;
  air: number;
  ground: number;
  cap: number;
  range: number;
}
export function physics(t: Tuning): Physics {
  return {
    width: MAPS[t.map].width,
    height: MAPS[t.map].height,
    gravity: Math.round(perTickSquared(t.gravity)),
    run: perTick(t.speed),
    air: steeringAcceleration(t.air / 100),
    ground: steeringAcceleration(1),
    cap: SPEED_CAP,
    range: t.range * S,
  };
}
export const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const sign = (v: number): -1 | 0 | 1 => (v > 0 ? 1 : v < 0 ? -1 : 0);
export const chestOf = (w: Pick<World, "feet">) => w.feet - CHEST_OFFSET;

/** The ledge a grounded keeper stands on (lowest index first), or −1. */
export function standingOn(
  w: Pick<World, "x" | "feet" | "grounded">,
  platforms: readonly Platform[],
): number {
  if (!w.grounded) return -1;
  for (let i = 0; i < platforms.length; i++) {
    const [px, py, width] = platforms[i]!;
    if (
      Math.abs(w.feet - py * S) <= 1 &&
      w.x + HALF > px * S &&
      w.x - HALF < (px + width) * S
    )
      return i;
  }
  return -1;
}

/**
 * Whether a keeper in the air can still land on `target` without another
 * jump, steering its hardest either way; with −1, the first ledge it could
 * land on. Returns the ledge, or −1 when the fall ends in the void.
 */
export function landing(
  w: Pick<World, "x" | "feet" | "vx" | "vy">,
  platforms: readonly Platform[],
  ph: Physics,
  target = -1,
): number {
  let feet = w.feet,
    vy = w.vy,
    lo = w.x,
    hi = w.x,
    lv = w.vx,
    hv = w.vx;
  function firstReachable(next: number) {
    let best = -1,
      first = Infinity;
    for (let i = 0; i < platforms.length; i++) {
      if (target >= 0 && i !== target) continue;
      const [px, py, width] = platforms[i]!,
        top = py * S;
      if (top < feet || top > next) continue;
      const time = (top - feet) / vy;
      if (
        time < first &&
        hi + hv * time + HALF > px * S &&
        lo + lv * time - HALF < (px + width) * S
      ) {
        best = i;
        first = time;
      }
    }

    return best;
  }
  for (let t = 0; t < 180 && feet - BODY <= ph.height * S; t++) {
    vy = Math.min(ph.cap, vy + ph.gravity);
    // Air steering never brakes a keeper already faster the held way.
    lv = lv > -ph.run ? Math.max(-ph.run, lv - ph.air) : lv;
    hv = hv < ph.run ? Math.min(ph.run, hv + ph.air) : hv;
    const next = feet + vy;
    if (vy > 0) {
      const best = firstReachable(next);
      if (best >= 0) return best;
    }
    lo = Math.max(HALF, lo + lv);
    hi = Math.min(ph.width * S - HALF, hi + hv);
    feet = next;
  }
  return -1;
}

/** Air steering onto a ledge: toward a point 36 units inside it, then brake. */
function toward(w: World, p: Platform): -1 | 0 | 1 {
  const [px, , width] = p,
    tx = clamp(w.x, (px + 36) * S, (px + width - 36) * S),
    dx = tx - w.x;
  if (Math.abs(dx) > 12 * S) return sign(dx);
  return Math.abs(w.vx) > 2 * S ? (sign(-w.vx) as -1 | 1) : 0;
}
/** Ground walking to `tx` (subunits), coasting to a stop at the ground's braking. */
export function walk(w: World, tx: number, ph: Physics): -1 | 0 | 1 {
  const dx = tx - w.x;
  if (Math.abs(dx) <= 4 * S) return 0;
  const stopping = (w.vx * w.vx) / (2 * ph.ground);
  if (w.vx * dx > 0 && stopping >= Math.abs(dx) - 2 * S) return 0;
  return sign(dx);
}
/** A fresh press needs the button up on the step before it. */
const press = (held: boolean) => !held;

/**
 * A hook anchor above the keeper that a straight shot reaches first and whose
 * rope would still hold after the fall while the hook flies: the ledge, and the
 * aim point in subunits.
 */
export function anchor(
  w: Pick<World, "x" | "feet" | "vx" | "vy">,
  platforms: readonly Platform[],
  ph: Physics,
  prefer = -1,
): { p: number; x: number; y: number } | undefined {
  const sx = w.x,
    sy = chestOf(w);
  let best: { p: number; x: number; y: number } | undefined,
    score = Infinity;
  for (let i = 0; i < platforms.length; i++) {
    const [px, py, width, height] = platforms[i]!,
      ax = clamp(sx, (px + 14) * S, (px + width - 14) * S),
      ay = Math.round((py + height / 2) * S);
    if (ay > sy - 40 * S) continue;
    const dx = ax - sx,
      dy = ay - sy,
      d = Math.sqrt(dx * dx + dy * dy);
    if (d > ph.range - 24 * S) continue;
    // The keeper keeps falling while the hook flies at 32 units a tick.
    const t = d / (HOOK_SPEED * S),
      fx = ax - (sx + w.vx * t),
      fy = ay - (sy + w.vy * t + (ph.gravity * t * t) / 2);
    if (Math.sqrt(fx * fx + fy * fy) > ph.range - 16 * S) continue;
    const hit = sweep(sx, sy, dx, dy, false, platforms);
    if (!hit || hit.platform !== i) continue;
    const value = d - (i === prefer ? 200 * S : 0);
    if (value < score) {
      best = { p: i, x: ax, y: ay };
      score = value;
    }
  }
  return best;
}

function rideHook(
  w: World,
  input: Input,
  course: Course,
  here: number,
): boolean {
  const h = w.hook;
  if (h.phase === "flying") {
    input.fire = true;
    return true;
  }
  if (h.phase === "attached") {
    const dx = h.x - w.x,
      dy = h.y - chestOf(w),
      close = Math.sqrt(dx * dx + dy * dy) <= (ROPE_MIN + 20) * S;
    if (close && here >= 0) {
      // Reeled in on a ledge: let go.
      course.task = TASK_NONE;
      return true;
    }
    input.fire = true;
    // Reeled in: leave the rope with a jump, which also restores the air jump.
    if (close) input.jump = press(w.input.jump);
    return true;
  }
  course.task = TASK_NONE;

  return false;
}
function launchFrom(
  w: World,
  input: Input,
  course: Course,
  e: Edge,
  ph: Physics,
): Input {
  const h = w.hook;
  if (h.phase === "attached") return input; // let a stray rope go
  const launch = e.x * S,
    dx = launch - w.x;
  if (e.kind === FALL) {
    input.move = e.dir;
    return input;
  }
  if (e.kind === JUMP && e.dir) {
    const past = (w.x - launch) * e.dir;
    if (past < -10 * S || w.vx * e.dir < 0) input.move = e.dir;
    else if (past > 40 * S) input.move = -e.dir as -1 | 1;
    else {
      input.move = e.dir;
      input.jump = press(w.input.jump);
    }
    return input;
  }
  if (Math.abs(dx) > 10 * S) {
    input.move = walk(w, launch, ph);
    return input;
  }
  if (e.kind === JUMP) input.jump = press(w.input.jump);
  else if (e.kind === DROP) input.drop = press(w.input.drop);
  else if (h.phase === "ready" && !w.input.fire) {
    input.fire = true;
    input.aimX = e.ax;
    input.aimY = e.ay;
    course.task = TASK_HOOK;
  }
  return input;
}
function aimDash(
  w: World,
  input: Input,
  aim: number,
  platforms: readonly Platform[],
) {
  let lean = 0;
  if (aim >= 0) {
    const [px, , width] = platforms[aim]!,
      tx = clamp(w.x, (px + 36) * S, (px + width - 36) * S);
    lean = clamp(Math.round((tx - w.x) / S), -140, 140);
  }
  input.aimX = Math.round(w.x / S) + lean;
  input.aimY = Math.round(chestOf(w) / S) - 200;
}
function airJump(
  w: World,
  input: Input,
  target: number,
  platforms: readonly Platform[],
  ph: Physics,
  dash: boolean,
): Input {
  const aim = target >= 0 ? target : (anchor(w, platforms, ph)?.p ?? -1);
  if (aim >= 0) input.move = toward(w, platforms[aim]!);
  if (w.vy >= 0) {
    input.jump = press(w.input.jump);
    // A Dash bump's air jump dashes along the aim: up, leaning toward the ledge.
    if (dash && input.jump) {
      aimDash(w, input, aim, platforms);
    }
  }
  return input;
}

/**
 * One log tick of flying a course: follow `edges[course.edge]` from its ledge,
 * steer onto its landing ledge in the air (double jumping when a fall comes up
 * short), climb a hooked rope with a rope jump, and hook an anchor above when
 * nothing below can be reached. Mutates `course`; the caller owns arrivals.
 * `dash`: the keeper holds Dash bump, so an air jump dashes along the aim.
 */
export function pilot(
  w: World,
  course: Course,
  edges: readonly Edge[],
  platforms: readonly Platform[],
  ph: Physics,
  dash = false,
): Input {
  const input: Input = { ...NEUTRAL, aimX: w.input.aimX, aimY: w.input.aimY },
    here = standingOn(w, platforms),
    e = course.edge >= 0 ? edges[course.edge] : undefined;
  if (course.task === TASK_HOOK && rideHook(w, input, course, here))
    return input;
  if (here >= 0) {
    if (!e || e.from !== here) return input;
    return launchFrom(w, input, course, e, ph);
  }
  // In the air: rise on a held jump, steer onto the target ledge.
  input.jump = w.vy < 0 && w.input.jump;
  const target = e ? e.to : course.hop;
  if (target >= 0 && landing(w, platforms, ph, target) >= 0) {
    input.move = toward(w, platforms[target]!);
    return input;
  }
  if (target < 0) {
    const below = landing(w, platforms, ph);
    if (below >= 0) {
      course.hop = below;
      input.move = toward(w, platforms[below]!);
      return input;
    }
  }
  // Short of the target, or over the void. With an air jump left (a power's
  // included): at the top of the rise, let go and jump again.
  if (w.airJump || w.bonusJumps > 0) {
    return airJump(w, input, target, platforms, ph, dash);
  }
  return recover(w, input, course, target, platforms, ph);
}
function recover(
  w: World,
  input: Input,
  course: Course,
  target: number,
  platforms: readonly Platform[],
  ph: Physics,
): Input {
  const h = w.hook;
  // No jump left: land anywhere that can still be reached.
  const other = landing(w, platforms, ph);
  if (other >= 0) {
    course.edge = -1;
    course.hop = other;
    input.move = toward(w, platforms[other]!);
    return input;
  }
  // Nothing below: hook an anchor above and climb.
  const a = anchor(w, platforms, ph, target);
  if (a) input.move = toward(w, platforms[a.p]!);
  if (a && h.phase === "ready" && !w.input.fire) {
    input.fire = true;
    input.aimX = Math.round(a.x / S);
    input.aimY = Math.round(a.y / S);
    course.task = TASK_HOOK;
    course.edge = -1;
    course.hop = a.p;
  }
  return input;
}

/** Arrival bookkeeping, then `pilot`: the one routine both the graph trials and the bots fly. */
export function drive(
  w: World,
  course: Course,
  edges: readonly Edge[],
  platforms: readonly Platform[],
  ph: Physics,
  dash = false,
): Input {
  const here = standingOn(w, platforms);
  if (here >= 0) {
    const e = course.edge >= 0 ? edges[course.edge] : undefined;
    if (!e || here !== e.from) course.edge = -1;
    course.hop = -1;
  }
  return pilot(w, course, edges, platforms, ph, dash);
}
