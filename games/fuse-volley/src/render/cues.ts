import type { WorldView } from "../engine/view.js";
import { SAND_Y } from "../engine/view-kit.js";

/**
 * Everything that happened between two views that the presentation shows or sounds, read off the wrapping counters
 * and flags changing, never stored in the simulation. A rollback that replays a step leaves a counter where it was,
 * so nothing fires twice; a counter that went backwards (a rollback past it, or a new match) says nothing.
 */
export type Cue =
  /** A blob touched the ball; `speed` is the ball's speed after it, px a step. */
  | {
      kind: "hit";
      side: 0 | 1;
      /** The blob nearest the ball on that side: the one that touched it. */
      slot: number;
      x: number;
      y: number;
      speed: number;
      touches: number;
    }
  /** The ball met the net's top or its pole. */
  | { kind: "net"; x: number; y: number }
  /** The ball hit the sand hard enough to hear. */
  | { kind: "floor"; x: number; speed: number }
  /** A blob (by slot) landed from a jump. */
  | { kind: "land"; side: 0 | 1; slot: number; x: number }
  /** A blob left the sand. */
  | { kind: "jump"; side: 0 | 1; slot: number; x: number }
  /** A rally ended against `loser`; `scored` is false for a classic side-out. */
  | { kind: "point"; loser: 0 | 1; scored: boolean; matchPoint: -1 | 0 | 1 }
  /** A new serve hovers over `side`'s half. */
  | { kind: "serve"; side: 0 | 1 }
  /** The match is over. */
  | { kind: "over"; winner: 0 | 1 };

/** How far a wrapping counter moved forward from `before` to `after`: 0 if it did not, or went backwards. */
export function advanced(before: number, after: number): number {
  const delta = (after - before + 0x10000) % 0x10000;
  return delta > 0 && delta < 0x8000 ? delta : 0;
}

function hitCue(after: WorldView, side: 0 | 1, speed: number): Cue {
  const ball = after.ball;
  let slot = -1,
    best = Infinity;
  for (const [index, blob] of after.blobs.entries()) {
    const away = Math.hypot(blob.x - ball.x, blob.y - ball.y);
    if (blob.side === side && !blob.benched && away < best) {
      best = away;
      slot = index;
    }
  }
  return {
    kind: "hit",
    side,
    slot: slot < 0 ? side : slot,
    x: ball.x,
    y: ball.y,
    speed,
    touches: after.blobs[slot < 0 ? side : slot]?.touches ?? 0,
  };
}

function addMovementCues(
  cues: Cue[],
  before: WorldView,
  after: WorldView,
): void {
  for (const [slot, now] of after.blobs.entries()) {
    const was = before.blobs[slot];
    if (!was || now.benched || was.benched) continue;
    const side = now.side;
    if (was.air && !now.air) cues.push({ kind: "land", side, slot, x: now.x });
    if (!was.air && now.air) cues.push({ kind: "jump", side, slot, x: now.x });
  }
}

export function cuesBetween(
  before: WorldView | undefined,
  after: WorldView,
  includeOutcome = true,
): Cue[] {
  if (!before || before.step > after.step) return [];
  const cues: Cue[] = [];
  const ball = after.ball,
    speed = Math.hypot(ball.vx, ball.vy);
  if (advanced(before.hitCounter, after.hitCounter) && after.lastTouch !== -1) {
    cues.push(hitCue(after, after.lastTouch, speed));
  }
  if (advanced(before.netCounter, after.netCounter))
    cues.push({ kind: "net", x: ball.x, y: ball.y });
  if (advanced(before.floorCounter, after.floorCounter))
    cues.push({ kind: "floor", x: ball.x, speed });
  addMovementCues(cues, before, after);
  if (after.phase === "serve" && before.phase !== "serve")
    cues.push({ kind: "serve", side: after.server });
  if (includeOutcome) cues.push(...outcomeCuesBetween(before, after));
  return cues;
}

/** Points and winners come from the settled timeline; touches and movement can play immediately. */
export function outcomeCuesBetween(
  before: WorldView | undefined,
  after: WorldView,
): Cue[] {
  if (!before || before.step > after.step) return [];
  const cues: Cue[] = [];
  const total = (view: WorldView): number =>
    (view.format === "2v2v2" ? view.points : view.score).reduce(
      (sum, score) => sum + score,
      0,
    );
  if (
    advanced(before.pointCounter, after.pointCounter) &&
    after.lastFault !== -1
  )
    cues.push({
      kind: "point",
      loser: after.lastFault,
      scored: total(after) > total(before),
      matchPoint: after.matchPoint,
    });
  if (after.phase === "over" && before.phase !== "over" && after.winner !== -1)
    cues.push({ kind: "over", winner: after.winner });
  return cues;
}

/** The ball's bottom is on the sand. */
export const ballGrounded = (view: WorldView): boolean =>
  view.ball.y >= SAND_Y - 32 - 0.5;
