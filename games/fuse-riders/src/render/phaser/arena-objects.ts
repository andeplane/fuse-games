import type { WorldView } from "../../engine/view.js";
import { bombPose } from "./effects.js";
import { uprightOffset } from "../arena-views.js";
import { wrapCoordinate } from "../../engine/view-kit.js";
import { blastFrame } from "../blast-animation.js";

import {
  type ArenaArt,
  type Frame,
  color,
  clamp,
  cross,
} from "./arena-frame.js";
import { PortalLayer } from "./arena-portals.js";
type Bomb = WorldView["bombs"][number];
export class ObjectLayer {
  private readonly portals: PortalLayer;
  constructor(private readonly art: ArenaArt) {
    this.portals = new PortalLayer(art);
  }
  draw(frame: Frame) {
    this.drawPickups(frame);
    this.portals.draw(frame);
    this.drawGunMuzzles(frame);
    this.drawBombs(frame);
    this.drawFields(frame);
    this.drawBlasts(frame);
  }
  private drawPickups(frame: Frame): void {
    const { s, now, theme, g } = frame;
    for (const p of s.pickups) {
      const pulse = 1 + Math.sin(now / 210 + p.id) * 0.06;
      const power = p.type === "power";
      if (!power)
        g.lineStyle(2, 0x65fff2, 0.5)
          .strokeCircle(p.x, p.y, 24 * pulse)
          .lineStyle(7, 0x65fff2, 0.05)
          .strokeCircle(p.x, p.y, 26 * pulse);
      this.art
        .sprite(`${theme.id}:${p.type}`, p.x, p.y, (power ? 24 : 34) * pulse)
        .setAlpha(clamp((p.expiresAtTick - s.tick) / 40, 0.15, 1));
      if (!power) {
        const text = uprightOffset(p.x, p.y, 0, 30, this.art.rotated);
        this.art.label(
          p.type === "stopwatch"
            ? "FUSE"
            : p.type === "extraBomb"
              ? "+1 BOMB"
              : p.type === "orbitShield"
                ? "SHIELD"
                : p.type.toUpperCase(),
          text.x,
          text.y,
          "#d3fff2",
          9,
        );
      }
    }
  }
  /** Only original rays flash at the muzzle and kick the rider back; drawn under the tracers themselves. */
  private drawGunMuzzles(frame: Frame): void {
    const { s, gun, g, f } = frame;
    // Portal/wrap legs never create a second rider.
    for (const bomb of gun.roots) {
      const pose = gun.poses.get(bomb)!;
      const owner = s.players.find((p) => p.id === bomb.ownerId);
      const tint = color(owner?.color ?? "#ffffff");
      const { dx, dy, flash, recoil } = pose;
      if (flash > 0) {
        const offset = Math.min(
          23,
          Math.hypot(bomb.x - bomb.launchX, bomb.y - bomb.launchY),
        );
        const x = bomb.launchX + dx * offset,
          y = bomb.launchY + dy * offset;
        g.fillStyle(tint, flash * 0.35).fillTriangle(
          x - dy * 9,
          y + dx * 9,
          x + dx * 23,
          y + dy * 23,
          x + dy * 9,
          y - dx * 9,
        );
        cross(g.fillStyle(0xffffff, flash), x, y);
      }
      if (owner?.alive && recoil > 0)
        f.lineStyle(2, tint, 0.65 * (1 - recoil / 10)).strokeCircle(
          owner.x - dx * recoil,
          owner.y - dy * recoil,
          18,
        );
    }
  }
  /** Gun tracers, shells, and lobbed bombs with their landing ring and fuse arc. */
  private drawBombs(frame: Frame): void {
    const { s, now, g, ghosts } = frame;
    for (const bomb of s.bombs) {
      if (bomb.shell?.gun) {
        this.drawTracer(frame, bomb);
        continue;
      }
      if (bomb.shell) {
        for (const { dx, dy } of ghosts(bomb.x, bomb.y, 60)) {
          const x = bomb.x + dx,
            y = bomb.y + dy;
          this.art.sprite("shell", x, y, 34, now / 130);
          const a = Math.atan2(bomb.shell.vy, bomb.shell.vx);
          for (let i = 1; i < 5; i++)
            g.fillStyle(0x66ff72, 0.18 / i).fillCircle(
              x - Math.cos(a) * i * 12,
              y - Math.sin(a) * i * 12,
              7,
            );
        }
        continue;
      }
      this.drawLob(frame, bomb);
    }
  }
  private drawTracer({ s, gun, g }: Frame, bomb: Bomb) {
    const { alpha, glow } = gun.poses.get(bomb)!;
    const tint = color(
      s.players.find((p) => p.id === bomb.ownerId)?.color ?? "#ffffff",
    );
    g.lineStyle(10 * glow + 2, tint, 0.24 * glow).lineBetween(
      bomb.launchX,
      bomb.launchY,
      bomb.x,
      bomb.y,
    );
    g.lineStyle(4, tint, 0.65 * alpha).lineBetween(
      bomb.launchX,
      bomb.launchY,
      bomb.x,
      bomb.y,
    );
    g.lineStyle(1.5, 0xffffff, alpha).lineBetween(
      bomb.launchX,
      bomb.launchY,
      bomb.x,
      bomb.y,
    );
    g.fillStyle(0xffffff, alpha).fillRect(bomb.x - 2, bomb.y - 2, 4, 4);
  }
  private drawLob({ s, now, theme, g, w, h, open, ghosts }: Frame, bomb: Bomb) {
    const ownerTint = color(
      s.players.find((player) => player.id === bomb.ownerId)?.color ??
        "#ffffff",
    );
    // The fine outer edge stays at the exact supplied damage radius.
    for (const { dx, dy } of ghosts(bomb.x, bomb.y, bomb.blastRange)) {
      g.lineStyle(1.5, ownerTint, 0.32).strokeCircle(
        bomb.x + dx,
        bomb.y + dy,
        bomb.blastRange,
      );
      g.lineStyle(4, ownerTint, 0.04).strokeCircle(
        bomb.x + dx,
        bomb.y + dy,
        Math.max(0, bomb.blastRange - 3),
      );
      g.fillStyle(ownerTint, 0.025).fillCircle(
        bomb.x + dx,
        bomb.y + dy,
        bomb.blastRange,
      );
      if (s.tick < bomb.landsAtTick)
        g.lineStyle(2, ownerTint, 0.6).strokeEllipse(
          bomb.x + dx,
          bomb.y + dy,
          34,
          15,
        );
    }
    // A lob over an open edge is one straight throw in the state; it is folded onto the board only to be drawn.
    const flown = bombPose(bomb, s.tick);
    const airborne = s.tick < bomb.landsAtTick;
    const pose = open
      ? {
          ...flown,
          x: wrapCoordinate(flown.x, w),
          y: wrapCoordinate(flown.y, h),
        }
      : flown;
    this.art.sprite(
      `${theme.id}:bomb`,
      pose.x,
      pose.y,
      44 * (1 + Math.sin(now / 90) * 0.04),
    );
    const remaining = clamp(
      (bomb.explodeAtTick - s.tick) /
        Math.max(1, bomb.explodeAtTick - bomb.landsAtTick),
      0,
      1,
    );
    const ringTint = ownerTint;
    const progress = airborne ? pose.flight : remaining,
      end = -Math.PI / 2 + Math.PI * 2 * progress;
    g.lineStyle(2, ownerTint, 0.15).strokeCircle(pose.x, pose.y, 26);
    if (progress > 0) {
      g.lineStyle(7, ringTint, 0.1)
        .beginPath()
        .arc(pose.x, pose.y, 26, -Math.PI / 2, end, false)
        .strokePath();
      g.lineStyle(2.5, ringTint)
        .beginPath()
        .arc(pose.x, pose.y, 26, -Math.PI / 2, end, false)
        .strokePath();
      g.fillStyle(ringTint).fillCircle(pose.x, pose.y - 26, 1.25);
      g.fillStyle(0xfff2d5).fillCircle(
        pose.x + Math.cos(end) * 26,
        pose.y + Math.sin(end) * 26,
        2,
      );
    }
  }
  private drawFields(frame: Frame): void {
    const { s, g } = frame;
    for (const field of s.gravityFields) {
      // The bent floor grid shows the hole's reach; only the black core is drawn here.
      const left = field.expiresAtTick - (s.presentationTick ?? s.tick),
        fade =
          clamp(left / 20, 0, 1) *
          clamp((field.durationTicks - left) / 6, 0, 1);
      g.fillStyle(0x000000, fade).fillCircle(
        field.x,
        field.y,
        field.coreRadius,
      );
    }
  }
  private drawBlasts(frame: Frame): void {
    const { s, theme, g } = frame;
    for (const blast of s.blasts) {
      const frame = blastFrame(
          blast,
          s.presentationTick ?? s.tick,
          s.rules.blastVisibleTicks,
        ),
        { x, y, radius } = blast.circle;
      const tints = {
        outer: color(theme.palette.blast),
        warm: 0xffb52e,
        core: color(theme.palette.blastCore),
      };
      g.fillStyle(tints.outer, frame.footprintAlpha).fillCircle(x, y, radius);
      g.lineStyle(1.5, tints.warm, frame.ring.alpha).strokeCircle(
        x,
        y,
        frame.ring.radius,
      );
      for (const circle of frame.circles)
        g.fillStyle(tints[circle.tone], circle.alpha).fillCircle(
          circle.x,
          circle.y,
          circle.radius,
        );
      for (const spark of frame.sparks)
        g.fillStyle(tints.warm, spark.alpha).fillRect(
          spark.x - spark.size / 2,
          spark.y - spark.size / 2,
          spark.size,
          spark.size,
        );
    }
  }
}
