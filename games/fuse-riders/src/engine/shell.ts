import { hypot2 } from "./deterministic-math.js";
import { TICK_HZ, TRAIL_WIDTH } from "./tuning.js";
/** `bounces` is counted only when the caller carries it: the simulation does, a render projection does not. */
export interface ShellMotion {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bounces?: number;
}
export interface ShellPoint {
  x: number;
  y: number;
  t: number;
}
export interface ShellTrail {
  /** Explicit solid-surface radius; absent means a trail with trailWidth / 2 thickness. */
  radius?: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export const SHELL_SPEED = 450;
export const SHELL_RADIUS = 14;

interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Contact {
  time: number;
  nx: number;
  ny: number;
}
interface Sweep {
  x: number;
  y: number;
  dx: number;
  dy: number;
  limit: number;
}
const MAX_PATH_STEPS = 8;
const CONTACT_TOLERANCE = 1e-9;
const SEPARATION = 1e-6;

function firstTrailHit(
  sweep: Sweep,
  trails: readonly ShellTrail[],
  trailWidth: number,
) {
  let hit: Contact | undefined;
  for (const trail of trails) {
    const candidate = trailContact(
      sweep,
      trail,
      SHELL_RADIUS + (trail.radius ?? trailWidth / 2),
    );
    if (candidate && (!hit || candidate.time < hit.time)) hit = candidate;
  }
  return hit;
}

function nextStep(
  shell: ShellMotion,
  bounds: Bounds,
  trails: readonly ShellTrail[],
  trailWidth: number,
  remaining: number,
) {
  const dx = shell.vx / TICK_HZ;
  const dy = shell.vy / TICK_HZ;
  const tx =
    dx > 0
      ? (bounds.right - shell.x) / dx
      : dx < 0
        ? (bounds.left - shell.x) / dx
        : Infinity;
  const ty =
    dy > 0
      ? (bounds.bottom - shell.y) / dy
      : dy < 0
        ? (bounds.top - shell.y) / dy
        : Infinity;
  const hit = firstTrailHit(
    { x: shell.x, y: shell.y, dx, dy, limit: Math.min(remaining, tx, ty) },
    trails,
    trailWidth,
  );
  const dt = Math.max(0, Math.min(remaining, tx, ty, hit?.time ?? Infinity));
  shell.x += dx * dt;
  shell.y += dy * dt;
  return { dt, tx, ty, hit };
}

function reflect(
  shell: ShellMotion,
  { tx, ty, dt, hit }: ReturnType<typeof nextStep>,
) {
  const bounce = (): void => {
    if (shell.bounces !== undefined) shell.bounces += 1;
  };
  if (hit && hit.time <= dt + CONTACT_TOLERANCE) {
    const dot = shell.vx * hit.nx + shell.vy * hit.ny;
    shell.vx -= 2 * dot * hit.nx;
    shell.vy -= 2 * dot * hit.ny;
    shell.x += hit.nx * SEPARATION;
    shell.y += hit.ny * SEPARATION;
    bounce();
  }
  if (tx <= dt + CONTACT_TOLERANCE) {
    shell.vx *= -1;
    bounce();
  }
  if (ty <= dt + CONTACT_TOLERANCE) {
    shell.vy *= -1;
    bounce();
  }
}

/**
 * Piecewise path preserves wall contact rather than cutting diagonally across a bounce.
 * `startTime` and `endTime` bound the slice of the tick to integrate, so a caller that splits the
 * tick at a portal gate can run the approach and the continuation as separate, exact passes.
 */
export function advanceShell(
  shell: ShellMotion,
  bounds: Bounds,
  trails: readonly ShellTrail[] = [],
  trailWidth = TRAIL_WIDTH,
  startTime = 0,
  endTime = 1,
): ShellPoint[] {
  shell.x = Math.max(bounds.left, Math.min(bounds.right, shell.x));
  shell.y = Math.max(bounds.top, Math.min(bounds.bottom, shell.y));
  const path: ShellPoint[] = [{ x: shell.x, y: shell.y, t: startTime }];
  let t = startTime;
  for (
    let iteration = 0;
    t < endTime && iteration < MAX_PATH_STEPS;
    iteration++
  ) {
    const step = nextStep(shell, bounds, trails, trailWidth, endTime - t);
    t += step.dt;
    path.push({ x: shell.x, y: shell.y, t });
    // Whatever ends a shortened pass owns that instant: a contact landing exactly on a portal gate's
    // mouth is the gate's, and reflecting here as well would send the shell out of the partner backwards.
    if (t >= endTime && endTime < 1) break;
    reflect(shell, step);
  }
  return path;
}

type AcceptContact = (time: number, nx: number, ny: number) => void;
function checkEndpoints(
  { x, y, dx, dy }: Sweep,
  trail: ShellTrail,
  radius: number,
  accept: AcceptContact,
) {
  const a = dx * dx + dy * dy;
  if (a > 0)
    for (const [cx, cy] of [
      [trail.x1, trail.y1],
      [trail.x2, trail.y2],
    ]) {
      const px = x - cx!;
      const py = y - cy!;
      const b = 2 * (px * dx + py * dy);
      const c = px * px + py * py - radius * radius;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const time = (-b - Math.sqrt(disc)) / (2 * a);
      const nx = px + dx * time;
      const ny = py + dy * time;
      const norm = hypot2(nx, ny);
      if (norm > 0) accept(time, nx / norm, ny / norm);
    }
}

/** Earliest swept circle contact against a trail capsule, including its endpoints. */
function trailContact(
  sweep: Sweep,
  trail: ShellTrail,
  radius: number,
): Contact | undefined {
  const { x, y, dx, dy, limit } = sweep;
  if (
    Math.max(x, x + dx * limit) < Math.min(trail.x1, trail.x2) - radius ||
    Math.min(x, x + dx * limit) > Math.max(trail.x1, trail.x2) + radius ||
    Math.max(y, y + dy * limit) < Math.min(trail.y1, trail.y2) - radius ||
    Math.min(y, y + dy * limit) > Math.max(trail.y1, trail.y2) + radius
  )
    return;
  let hit: Contact | undefined;
  const accept = (time: number, nx: number, ny: number) => {
    if (
      time >= -CONTACT_TOLERANCE &&
      time <= limit + CONTACT_TOLERANCE &&
      dx * nx + dy * ny < -CONTACT_TOLERANCE &&
      (!hit || time < hit.time)
    )
      hit = { time: Math.max(0, time), nx, ny };
  };
  const sx = trail.x2 - trail.x1;
  const sy = trail.y2 - trail.y1;
  const length = hypot2(sx, sy);
  const alongStart =
    length > 0
      ? Math.max(
          0,
          Math.min(
            1,
            ((x - trail.x1) * sx + (y - trail.y1) * sy) / (length * length),
          ),
        )
      : 0;
  const ox = x - trail.x1 - alongStart * sx;
  const oy = y - trail.y1 - alongStart * sy;
  const separation = hypot2(ox, oy);
  if (separation > 0 && separation <= radius)
    accept(0, ox / separation, oy / separation);
  if (length > 0) {
    const ux = sx / length;
    const uy = sy / length;
    const nx = -uy;
    const ny = ux;
    const distance = (x - trail.x1) * nx + (y - trail.y1) * ny;
    const speed = dx * nx + dy * ny;
    for (const sign of [-1, 1]) {
      const time = (sign * radius - distance) / speed;
      const along =
        (x + dx * time - trail.x1) * ux + (y + dy * time - trail.y1) * uy;
      if (along >= 0 && along <= length) accept(time, sign * nx, sign * ny);
    }
  }
  checkEndpoints(sweep, trail, radius, accept);
  return hit;
}
