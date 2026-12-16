import type { Scoring } from "../engine/index.js";
import { DEAD_STEPS } from "../engine/view-kit.js";
import { teamOfSlot, type View } from "../online/game.js";

type MatchWorld = NonNullable<View["world"]>;

/** One point as the metrics report it: nothing here names a player or a room. */
export interface PointReport {
  scoring: Scoring;
  /** The rally went to this device's blob. */
  mine: boolean;
  /** Counted touches in the match so far, both sides: a measure of rally length. */
  touches: number;
}

/** Every point on the board: both sides', or three teams of two, all three teams'. */
const totalOf = (world: NonNullable<View["world"]>): number =>
  world.format === "2v2v2"
    ? world.points.reduce((sum, each) => sum + each, 0)
    : world.score[0] + world.score[1];

/** A rally is counted this far into its settle, in steps: past any rollback of the point itself. */
export const POINT_SETTLE_STEPS = 60;

function rallyReport(view: View, world: MatchWorld, me: string): PointReport[] {
  // Normally one rally at a time; a device that slept through several reports the last.
  const loser = world.lastFault;
  if (loser === -1) return [];
  const winner = loser === 0 ? 1 : 0;
  const myBlob = world.blobs.find((blob) => blob.id === me);
  if (!myBlob || myBlob.benched) return [];
  const winningTeam = world.format === "2v2v2" ? world.onCourt[winner] : winner;
  const mine = winner === myBlob.side,
    toBot = view.roster.some(
      (entrant) =>
        teamOfSlot(entrant.slot, world.format) === winningTeam && entrant.bot,
    );
  if (!mine && !toBot) return [];
  return [
    {
      scoring: world.scoring,
      mine,
      touches: world.blobs.reduce((sum, blob) => sum + blob.hits, 0),
    },
  ];
}

/**
 * Finds the points a device should report, once each. Every device sees every rally end, so only rallies this
 * device's blob played are its to report, and of those only the ones it won, plus the ones it lost to a bot (which
 * has no device of its own). A rally is counted once its settle has run `POINT_SETTLE_STEPS`, so a predicted point
 * that a rollback takes back is never reported.
 */
export function createPointWatch(): (view: View, me: string) => PointReport[] {
  let match = "",
    counted = 0,
    total = 0;
  return function reports(view, me) {
    const world = view.world;
    if (!world || view.stage === "lobby" || !view.matchId) return [];
    if (view.matchId !== match) {
      match = view.matchId;
      counted = world.pointCounter;
      total = totalOf(world);
    }
    const delta = (world.pointCounter - counted + 0x10000) % 0x10000;
    if (delta === 0 || delta >= 0x8000) return [];
    const settled =
      world.phase !== "dead" ||
      world.remaining <= DEAD_STEPS - POINT_SETTLE_STEPS;
    if (!settled) return [];
    counted = world.pointCounter;
    const scored = totalOf(world) !== total;
    total = totalOf(world);
    // A classic side-out moves the serve without changing the score.
    return scored ? rallyReport(view, world, me) : [];
  };
}
