import type { WorldView } from "../engine/view.js";
import { isCircle, mapOf } from "../engine/view-kit.js";

/**
 * Everything that happened between two views that the presentation may want to show or sound: read off the
 * counters and flags changing, never stored in the simulation. A counter that went backwards (a rollback, or a new
 * match) says nothing; the next view is compared with it as it stands.
 */
export type Cue =
  /** A jump, an air-jump or a quick drop, where the rider was. */
  | { kind: "jump"; slot: 0 | 1; x: number; y: number; grounded: boolean }
  /** A new bubble. */
  | { kind: "bubble"; slot: 0 | 1; index: number; x: number; y: number }
  /** The bubble a new one replaced: the trail ring. */
  | { kind: "trail"; slot: 0 | 1; x: number; y: number }
  /** A bubble burst, by the ball or by the other rider. */
  | { kind: "pop"; slot: 0 | 1; x: number; y: number }
  | { kind: "harden"; slot: 0 | 1; x: number; y: number }
  /** The ball bounced, was kicked, lifted or bumped; `speed` in pixels a micro-step. */
  | { kind: "bounce"; x: number; y: number; speed: number; touch: -1 | 0 | 1 }
  /** A point for `team`, through the goal centred on (`x`, `y`). */
  | { kind: "goal"; team: 0 | 1; x: number; y: number; suddenDeath: boolean }
  /** `slot`'s rider disintegrates at (`x`, `y`), struck from the goal at (`fromX`, `fromY`). */
  | {
      kind: "zap";
      slot: 0 | 1;
      index: number;
      x: number;
      y: number;
      fromX: number;
      fromY: number;
    }
  /** The countdown shows a new number. */
  | { kind: "count"; count: number }
  /** The countdown ended. */
  | { kind: "go" }
  | { kind: "over"; winner: -1 | 0 | 1 };

const COUNTER = 0x10000;
/** How far a wrapping counter moved forwards, or 0 when it stood still or went back. */
const ahead = (was: number, now: number): number => {
  const moved = (now - was + COUNTER) % COUNTER;
  return moved < COUNTER / 2 ? moved : 0;
};
const SLOTS = [0, 1] as const;

/** The centre of `team`'s goal nearest (`x`, `y`), the short way round on an axis that wraps. */
export function goalNear(
  view: Pick<WorldView, "mapId" | "seed">,
  team: 0 | 1,
  x: number,
  y: number,
): { x: number; y: number } {
  const map = mapOf(view.mapId, view.seed);
  const gap = (a: number, b: number, size: number, wraps: boolean) => {
    const d = Math.abs(a - b);
    return wraps ? Math.min(d, size - d) : d;
  };
  let best = { x, y },
    nearest = Infinity;
  for (const goal of map.goals) {
    if (goal.team !== team) continue;
    const at = isCircle(goal)
      ? { x: goal.x, y: goal.y }
      : { x: goal.x + goal.w / 2, y: goal.y + goal.h / 2 };
    const far = gap(at.x, x, map.w, map.wrapX) + gap(at.y, y, map.h, map.wrapY);
    if (far < nearest) [best, nearest] = [at, far];
  }
  return best;
}

function riderCues(
  older: WorldView,
  newer: WorldView,
  now: WorldView["riders"][number],
  reset: boolean,
  found: Cue[],
) {
  const { index, slot } = now,
    was = older.riders[index],
    before = older.bubbles[index],
    bubble = newer.bubbles[index];
  if (!was || !before || !bubble) return;
  if (ahead(was.jumps, now.jumps))
    found.push({
      kind: "jump",
      slot,
      x: was.x,
      y: was.y,
      grounded: was.grounded,
    });
  bubbleCues(before, bubble, now, reset, found);
}
function bubbleCues(
  before: WorldView["bubbles"][number],
  bubble: WorldView["bubbles"][number],
  { slot, index }: WorldView["riders"][number],
  reset: boolean,
  found: Cue[],
) {
  const placed = ahead(before.seq, bubble.seq) > 0;
  if (placed) {
    if (before.active)
      found.push({ kind: "trail", slot, x: before.x, y: before.y });
    if (bubble.active)
      found.push({ kind: "bubble", slot, index, x: bubble.x, y: bubble.y });
  } else if (before.seq === bubble.seq) {
    if (before.active && !bubble.active && !reset)
      found.push({ kind: "pop", slot, x: before.x, y: before.y });
  } else return;
  // A bubble held from the press is hard by the first view that shows it.
  if (bubble.active && bubble.hard && (placed || !before.hard))
    found.push({ kind: "harden", slot, x: bubble.x, y: bubble.y });
}
function goalCues(older: WorldView, newer: WorldView, found: Cue[]) {
  const { ball } = newer;
  if (ahead(older.ball.bounces, ball.bounces))
    found.push({
      kind: "bounce",
      x: ball.x,
      y: ball.y,
      speed: Math.hypot(ball.vx, ball.vy),
      touch: ball.touch,
    });
  for (const team of SLOTS) {
    if (newer.score[team] <= older.score[team]) continue;
    const goal = goalNear(newer, team, ball.x, ball.y);
    found.push({ kind: "goal", team, ...goal, suddenDeath: newer.suddenDeath });
  }
  for (const rider of newer.riders) {
    const { index, slot } = rider;
    // The rider is struck when the freeze that follows the goal lets go.
    const struck = rider.zapped && !newer.frozen,
      was = older.riders[index]?.zapped === true && !older.frozen;
    if (!struck || was) continue;
    const from = goalNear(newer, slot === 0 ? 1 : 0, ball.x, ball.y);
    found.push({
      kind: "zap",
      slot,
      index,
      x: rider.x,
      y: rider.y,
      fromX: from.x,
      fromY: from.y,
    });
  }
}
export function cues(older: WorldView | undefined, newer: WorldView): Cue[] {
  if (
    !older ||
    older.mapId !== newer.mapId ||
    older.seed !== newer.seed ||
    older.riders.length !== newer.riders.length
  )
    return [];
  const found: Cue[] = [];
  const reset = newer.phase === "countdown" && older.phase !== "countdown";

  for (const rider of newer.riders)
    riderCues(older, newer, rider, reset, found);
  goalCues(older, newer, found);
  if (newer.count > 0 && newer.count !== older.count)
    found.push({ kind: "count", count: newer.count });
  if (older.phase === "countdown" && newer.phase === "play")
    found.push({ kind: "go" });
  if (older.phase !== "over" && newer.phase === "over")
    found.push({ kind: "over", winner: newer.winner });
  return found;
}
