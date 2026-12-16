import type Phaser from "phaser";
import { showcasePose } from "./showcase-timeline.js";
import { paintSpikes, paintTether } from "./art.js";
import { KEEPER_COLORS } from "./identity.js";
import type { Playback } from "./scene.js";
import type { WorldView } from "../engine/view.js";
type Graphics = Phaser.GameObjects.Graphics;
function phaseLabel(world: WorldView) {
  if (world.respawn) return "Returning to the belfry…";
  if (world.charge > 0)
    return world.charge >= 1
      ? "Full charge · release to throw"
      : "Charging · release to throw";
  if (world.hook.phase === "attached") return "Release to keep your momentum";
  return world.grounded ? "Find your next foothold" : "In the air";
}
export function keeperPose(
  world: WorldView | undefined,
  { feedback, reduced, elapsed, idleOnly }: Playback,
) {
  const motion = world
    ? feedback.pose(world, elapsed, reduced.matches)
    : undefined;
  const focused = world?.localId ?? world?.keepers[0]?.id;
  const slot = world?.keepers.find((k) => k.id === focused)?.slot ?? 0;
  const color = KEEPER_COLORS[slot] ?? KEEPER_COLORS[0];

  const pose = world
    ? {
        x: world.x,
        feet: world.feet,
        frame: motion!.frame,
        scaleY: motion!.scaleY,
        alpha:
          world.respawn ||
          world.keepers.some(
            (k) =>
              k.id === (world.localId ?? world.keepers[0]?.id) && !k.playing,
          )
            ? 0.25
            : motion!.alpha,
        hook: world.hook.phase !== "ready" ? world.hook : undefined,
        landing: 0,
        spark: 0,
        label: phaseLabel(world),
      }
    : showcasePose(elapsed, idleOnly);

  return { motion, pose, color, slot, focused };
}
export type KeeperPose = ReturnType<typeof keeperPose>;
export type Pose = KeeperPose["pose"];

export function paintLocalHook(
  tether: Graphics,
  hook: Phaser.GameObjects.Image,
  world: WorldView | undefined,
  { pose, color }: KeeperPose,
  inkFrame: number,
) {
  tether.clear();
  hook.setVisible(!!pose.hook);
  if (pose.hook) {
    const sx = world ? pose.x : pose.x + 17,
      sy = world ? pose.feet - world.body.height * 0.6 : pose.feet - 40;
    paintTether(tether, {
      sx,
      sy,
      x: pose.hook.x,
      y: pose.hook.y,
      color,
      attached: world
        ? world.hook.phase === "attached"
        : "attached" in pose.hook && pose.hook.attached,
      alpha: pose.alpha,
      wave: world?.hook.phase === "flying" && !world.wire ? 1 : 0,
      frame: inkFrame,
    });
    if (world) paintSpikes(tether, world.wire, color, pose.alpha);
    hook
      .setPosition(pose.hook.x, pose.hook.y)
      .setRotation(Math.atan2(pose.hook.y - sy, pose.hook.x - sx))
      .setAlpha(pose.alpha);
  }
}
