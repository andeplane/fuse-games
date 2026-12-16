import type { WorldView } from "../../engine/view.js";
import { wrapCoordinate, wrapDelta } from "../../engine/view-kit.js";

export interface RiderPose {
  x: number;
  y: number;
  angle: number;
}
export type RiderPoses = ReadonlyMap<string, RiderPose>;
export const CORRECTION_MS = 120;
const MAX_GAP_MS = 200;
const MAX_DISTANCE = 120;
const angleDelta = (value: number) =>
  Math.atan2(Math.sin(value), Math.cos(value));
interface Offset {
  x: number;
  y: number;
  angle: number;
  at: number;
}

type Rider = WorldView["players"][number];
interface Frame {
  view: WorldView;
  now: number;
  scope: string;
  revision: number;
}
interface Snapshot extends Frame {
  poses: RiderPoses;
}
function sameArena(a: WorldView, b: WorldView) {
  return (
    a.width === b.width && a.height === b.height && a.openEdges === b.openEdges
  );
}
function continuous(previous: Snapshot, { scope, view, revision, now }: Frame) {
  return (
    previous.scope === scope &&
    previous.view.round === view.round &&
    previous.view.phase === view.phase &&
    view.phase === "playing" &&
    (view.tick >= previous.view.tick ||
      (revision !== previous.revision &&
        previous.view.tick - view.tick <= 1)) &&
    now >= previous.now &&
    now - previous.now <= MAX_GAP_MS &&
    sameArena(view, previous.view)
  );
}
function steering(rider: Rider) {
  return (
    rider.gunAim === undefined &&
    !rider.gunArmed &&
    rider.bombChargeStartedTick === undefined
  );
}
function canReconcile(before: Rider, rider: Rider, localId?: string) {
  return (
    before.alive &&
    rider.alive &&
    rider.id !== localId &&
    before.avatarId === rider.avatarId &&
    before.color === rider.color &&
    before.portalCooldownUntilTick === rider.portalCooldownUntilTick &&
    steering(before) &&
    steering(rider)
  );
}

/** Short-lived portrait/heading offsets only. Trails, weapons, collisions and the local rider keep their supplied poses. */
export class RiderReconciler {
  private previous?: Snapshot;
  private readonly offsets = new Map<string, Offset>();
  reset(): void {
    this.previous = undefined;
    this.offsets.clear();
  }
  private recordOffset({ view, now }: Frame, rider: Rider, shown: RiderPose) {
    const dx = shown.x - rider.x,
      dy = shown.y - rider.y;
    const x = view.openEdges ? wrapDelta(dx, view.width) : dx;
    const y = view.openEdges ? wrapDelta(dy, view.height) : dy;
    if (Math.hypot(x, y) <= MAX_DISTANCE)
      this.offsets.set(rider.id, {
        x,
        y,
        angle: angleDelta(shown.angle - rider.angle),
        at: now,
      });
    else this.offsets.delete(rider.id);
  }

  private pose({ view, now }: Frame, rider: Rider): RiderPose {
    const offset = this.offsets.get(rider.id);
    const remaining = offset
      ? Math.max(0, 1 - (now - offset.at) / CORRECTION_MS)
      : 0;
    if (offset && remaining > 0) {
      const x = rider.x + offset.x * remaining,
        y = rider.y + offset.y * remaining;
      return {
        x: view.openEdges ? wrapCoordinate(x, view.width) : x,
        y: view.openEdges ? wrapCoordinate(y, view.height) : y,
        angle: rider.angle + offset.angle * remaining,
      };
    }
    this.offsets.delete(rider.id);
    return rider;
  }

  sample(
    view: WorldView,
    now: number,
    scope: string,
    revision: number,
    localId?: string,
  ): RiderPoses {
    const frame = { view, now, scope, revision };
    const previous =
      this.previous && continuous(this.previous, frame)
        ? this.previous
        : undefined;
    if (!previous) this.offsets.clear();
    const poses = new Map<string, RiderPose>();
    for (const rider of view.players) {
      const before = previous?.view.players.find((p) => p.id === rider.id);
      if (!previous || !before || !canReconcile(before, rider, localId))
        this.offsets.delete(rider.id);
      else if (revision !== previous.revision) {
        this.recordOffset(frame, rider, previous.poses.get(rider.id) ?? before);
      }
      poses.set(rider.id, this.pose(frame, rider));
    }
    for (const id of this.offsets.keys())
      if (!poses.has(id)) this.offsets.delete(id);
    this.previous = { ...frame, poses };
    return poses;
  }
}
