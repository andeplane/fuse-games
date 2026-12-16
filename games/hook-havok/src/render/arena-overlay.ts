import { paintPowerUps, POWER_STYLE } from "./power-ups.js";
import type Phaser from "phaser";
import type { WorldView } from "../engine/view.js";

import { paintBalls } from "./balls.js";

import { ANCHOR } from "./showcase-timeline.js";
import { paintBurst } from "./art.js";
import type { Playback } from "./scene.js";
import type { Pose } from "./keeper-pose.js";
type Graphics = Phaser.GameObjects.Graphics;
export function paintCombat(
  g: Graphics,
  world: WorldView,
  { host, options, elapsed, reduced }: Playback,
) {
  const target = world.combat.target;
  if (world.experiment === "ricochet" || world.experiment === "surge") {
    const [left, top, width, height] = world.combat.field;
    const bottom = top + height;
    g.lineStyle(2, 0x75d8ed, 0.5).lineBetween(
      left,
      bottom,
      left + width,
      bottom,
    );
    for (let x = left + 24; x < left + width; x += 80)
      g.lineStyle(2, 0x75d8ed, 0.65)
        .lineBetween(x - 5, bottom - 5, x, bottom - 10)
        .lineBetween(x, bottom - 10, x + 5, bottom - 5);
  }
  if (world.experiment === "ball") {
    const [x, y, width, height] = world.combat.field;
    g.fillStyle(0x171d31, 0.25).fillRect(x, y, width, height);
    g.lineStyle(1, 0xd8b879, 0.38).strokeRect(x, y, width, height);
    for (const [cx, cy] of [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height],
    ])
      g.lineStyle(2, 0xffd899, 0.8).strokeCircle(cx!, cy!, 5);
  }
  if (target && !target.respawn) {
    const { x, feet } = target;
    g.lineStyle(6, 0x101420).lineBetween(x, feet - 14, x, feet - 2);
    g.lineStyle(3, 0xb99a69).lineBetween(x, feet - 14, x, feet - 2);
    g.fillStyle(0x121827).fillCircle(x, feet - 28, 19);
    g.fillStyle(0x8c6742).fillCircle(x, feet - 28, 16);
    g.lineStyle(2, 0xf0d6a0).strokeCircle(x, feet - 28, 13);
    g.fillStyle(0xffd58b).fillCircle(x, feet - 28, 4);
    g.lineStyle(3, 0xb99a69).lineBetween(x - 11, feet - 1, x + 11, feet - 1);
    if (options.debug?.())
      g.lineStyle(1, 0x72edd1).strokeRect(x - 16, feet - 52, 32, 52);
  }
  paintBalls(g, world, elapsed, reduced.matches);
  host.dataset.experiment = world.experiment;
  host.dataset.hits = String(world.combat.hits);
  host.dataset.targetX = String(target?.x ?? "");
  host.dataset.targetFeet = String(target?.feet ?? "");
  host.dataset.targetRespawn = String(target?.respawn ?? "");
  host.dataset.balls = JSON.stringify(world.combat.balls);
}
export function paintControls(
  effects: Graphics,
  world: WorldView,
  { host, options, elapsed, reduced, writeList, feedback }: Playback,
) {
  const aim = options.keyboardAim?.();
  if (aim && !world.respawn) {
    const length = Math.hypot(aim.x, aim.y) || 1,
      dx = aim.x / length,
      dy = aim.y / length;
    const sx = world.x,
      sy = world.feet - world.body.height * 0.6;
    effects
      .lineStyle(2, 0xffe1a1, 0.9)
      .lineBetween(sx + dx * 24, sy + dy * 24, sx + dx * 50, sy + dy * 50);
    effects
      .lineBetween(
        sx + dx * 50,
        sy + dy * 50,
        sx + dx * 42 - dy * 6,
        sy + dy * 42 + dx * 6,
      )
      .lineBetween(
        sx + dx * 50,
        sy + dy * 50,
        sx + dx * 42 + dy * 6,
        sy + dy * 42 - dx * 6,
      );
  }
  if (world.doubleJump && world.airJump && !world.respawn)
    effects
      .lineStyle(2, 0x9de9ff, 0.8)
      .strokeEllipse(world.x, world.feet + 5, 22, 5);
  host.dataset.airJump = String(world.airJump);
  host.dataset.wire = JSON.stringify(world.wire);
  host.dataset.charge = String(world.charge);
  host.dataset.bombMode = world.bombMode;
  writeList("bombs", world.bombs);
  writeList("blasts", world.blasts);
  writeList("knockouts", world.knockouts);
  host.dataset.hookX = String(world.hook.x);
  host.dataset.hookY = String(world.hook.y);
  host.dataset.aimDirection = JSON.stringify(aim ?? null);
  for (const burst of feedback.active()) {
    paintBurst(effects, burst, elapsed, reduced.matches);
  }
}
export function paintDebug(effects: Graphics, world: WorldView) {
  effects.lineStyle(2, 0x72edd1, 0.8);
  for (const [x, y, w, h] of world.platforms) effects.strokeRect(x, y, w, h);
  effects.strokeRect(
    world.x - world.body.half,
    world.feet - world.body.height,
    world.body.half * 2,
    world.body.height,
  );
  effects.lineStyle(1, 0xffffff, 0.6).strokeCircle(world.aim.x, world.aim.y, 8);
}
export function paintDust(
  effects: Graphics,
  pose: Pose,
  terrainMap: WorldView["map"] | undefined,
  { atmosphere, reduced, elapsed }: Playback,
) {
  if (atmosphere && !reduced.matches && terrainMap === "belfry") {
    for (let i = 0; i < 26; i++) {
      const x = (i * 137 + elapsed * (0.006 + (i % 3) * 0.003)) % 1600;
      const y = (i * 83 + elapsed * 0.008) % 900;
      effects
        .fillStyle(i % 4 === 0 ? 0xe9c184 : 0xabb5d1, 0.15 + (i % 3) * 0.08)
        .fillCircle(x, y, 1 + (i % 2));
    }
  }
  for (let i = 0; i < 10; i++) {
    if (pose.landing > 0 && !reduced.matches) {
      const p = 1 - pose.landing;
      effects
        .fillStyle(0xd7c3a7, pose.landing * 0.5)
        .fillCircle(
          pose.x + (i - 4.5) * (2 + p * 7),
          pose.feet - Math.sin(i + 1) ** 2 * p * 22,
          1.5 + p * 2,
        );
    }
    if (pose.spark > 0 && !reduced.matches) {
      const angle = i * Math.PI * 0.2,
        radius = 5 + (1 - pose.spark) * 28;
      effects
        .fillStyle(0xffdfa0, pose.spark)
        .fillCircle(
          ANCHOR.x + Math.cos(angle) * radius,
          ANCHOR.y + Math.sin(angle) * radius,
          2,
        );
    }
  }
}

export function paintPickups(
  scene: Phaser.Scene,
  powerLabels: Phaser.GameObjects.Text[],
  combat: Graphics | undefined,
  world: WorldView | undefined,
  playback: Playback,
) {
  const { elapsed, reduced, res, view, host } = playback;
  combat?.clear();
  powerLabels.forEach((label) => label.setVisible(false));
  if (world && combat) {
    paintPowerUps(combat, world.pickups, elapsed, reduced.matches);
    world.pickups.forEach((p, i) => {
      const label = (powerLabels[i] ??= scene.add
        .text(0, 0, "", {
          fontFamily: "sans-serif",
          resolution: res,
          fontSize: "12px",
          fontStyle: "bold",
          backgroundColor: "#111a29",
          padding: { x: 5, y: 3 },
        })
        .setOrigin(0.5, 1)
        .setDepth(9));
      label
        .setVisible(true)
        .setPosition(p.x, p.y - 28)
        .setScale(1 / view.zoom)
        .setColor(p.kind ? POWER_STYLE[p.kind].css : "#8d96b8")
        .setText(p.kind ? POWER_STYLE[p.kind].short : `${p.cooldown}s`);
    });
    host.dataset.pickups = JSON.stringify(world.pickups);
    host.dataset.pickupEvents = JSON.stringify(world.pickupEvents);
    host.dataset.shieldPops = JSON.stringify(world.shieldPops);
  }
}
