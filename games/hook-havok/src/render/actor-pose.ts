import type { WorldView } from "../engine/view.js";
import type { Burst } from "./feedback.js";

interface PoseWeights {
  hit: number;
  throwing: number;
  firing: number;
  entry: number;
  compression: number;
  takeoff: number;
  recoil: number;
  release: number;
  struck: Burst | undefined;
}
function locomotion(view: WorldView) {
  if (!view.grounded) return view.vy < 0 ? "rise" : "fall";
  return Math.abs(view.vx) > 20 ? "run" : "idle";
}
export function poseState(
  view: WorldView,
  { hit, throwing, firing, entry, compression }: PoseWeights,
) {
  if (view.respawn) return "respawn";
  if (hit > 0) return "hit";
  if (view.charge > 0) return "windup";
  if (throwing > 0) return "throw";
  if (firing > 0) return "fire";
  if (view.hook.phase === "attached") return "pull";
  if (entry > 0) return "arrive";
  if (compression > 0) return "land";
  return locomotion(view);
}
type Pose = ReturnType<typeof poseState>;

export function poseFrame(state: Pose, stride: number) {
  // The wind-up holds the bomb on the raised arm; the throw follows through.

  if (state === "fire" || state === "throw") return 7;
  if (state === "pull" || state === "windup") return 8;
  if (state === "rise") return 5;
  if (state === "fall" || state === "hit") return 6;
  return state === "run" ? Math.floor(stride * 8) : 0;
}

export function poseStretch(
  view: WorldView,
  reduced: boolean,
  state: Pose,
  { hit, entry, compression, takeoff }: PoseWeights,
) {
  if (reduced) return 0;
  if (hit) return -0.08 * hit;
  if (entry) return -0.12 * entry;
  if (compression && state === "land") return -0.12 * compression;
  return !view.grounded && view.vy < 0 ? 0.035 + takeoff * 0.055 : 0;
}

export function poseRotation(
  view: WorldView,
  state: Pose,
  { hit, struck, throwing, recoil, release }: PoseWeights,
) {
  if (hit) return Math.cos(struck!.direction ?? 0) * hit * 0.13;
  if (state === "windup") return -view.facing * (0.04 + view.charge * 0.1);
  if (state === "throw") return view.facing * 0.12 * throwing;
  if (state === "pull") return view.facing * 0.065;
  if (state === "run") return Math.max(-0.045, Math.min(0.045, view.vx / 8000));
  return -view.facing * (recoil * 0.055 + release * 0.04);
}
