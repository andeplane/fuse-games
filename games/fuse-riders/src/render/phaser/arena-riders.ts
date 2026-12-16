import {
  powerCountText,
  POWER_COLOR,
  POWER_ICON_SIZE,
  POWER_ICON_GAP,
} from "../power-indicator.js";
import type { RiderView } from "../../engine/view.js";
import { bombPreviewDistance } from "../bomb-preview.js";
import { drawBombAim } from "./bomb-aim.js";
import { uprightOffset } from "../arena-views.js";
import { isAimingGun, rayAxisLimit } from "../../engine/view-kit.js";
import { reloadRemaining, RELOAD_RING_RADIUS } from "../reload-ring.js";
import {
  selfLocatorRing,
  selfLocatorSide,
  selfLocatorStrength,
} from "../self-locator.js";

import {
  type ArenaArt,
  type Frame,
  color,
  clamp,
  cross,
} from "./arena-frame.js";
export class RiderLayer {
  constructor(private readonly art: ArenaArt) {}
  /** Riders last, over everything else on the board: locator, portrait, heading, labels, reload ring, status rings, charge markers. */
  draw(frame: Frame): void {
    const { s, selfId, replay, ghosts } = frame;
    // A replayed moment is not the round opening for the viewer, so it never points them out.
    const locate = replay ? 0 : selfLocatorStrength(s);
    // Near an open edge a rider is drawn on both sides of it, so it arrives as it leaves rather than popping across.
    for (const rider of s.players.map((rider) => {
      const pose = frame.riderPoses?.get(rider.id);
      return pose ? { ...rider, ...pose } : rider;
    })) {
      if (!rider.alive) continue;
      for (const ghost of ghosts(rider.x, rider.y, 40)) {
        const p =
          ghost.dx || ghost.dy
            ? { ...rider, x: rider.x + ghost.dx, y: rider.y + ghost.dy }
            : rider;
        const tint = color(p.color);
        const self = p.id === selfId;
        if (self && locate > 0 && p === rider)
          this.drawSelfLocator(frame, p, tint, locate);
        this.drawPortrait(frame, p, tint);
        this.drawRiderLabels(frame, p, tint, self);
        this.drawRiderStatus(frame, p, tint);
        this.drawRiderBombAim(frame, p, tint);
        this.drawRiderGunSight(frame, p, tint);
      }
    }
  }

  private drawSelfLocator(
    frame: Frame,
    p: RiderView,
    tint: number,
    locate: number,
  ): void {
    const { g, f, now, b } = frame;
    // On a rider's own screen the countdown points them out: a faint glow, a ring closing in and an arrow.
    g.fillStyle(tint, 0.1 * locate).fillCircle(p.x, p.y, 52);
    const ring = selfLocatorRing(now);
    f.lineStyle(2, tint, ring.alpha * 0.7 * locate).strokeCircle(
      p.x,
      p.y,
      ring.radius,
    );
    const side = selfLocatorSide(p.y, b),
      tip = p.y + side * (46 + Math.abs(Math.sin(now / 320)) * 6),
      neck = tip + side * 22,
      tail = neck + side * 18;
    f.fillStyle(tint, 0.9 * locate)
      .lineStyle(2, 0xffffff, 0.8 * locate)
      .beginPath()
      .moveTo(p.x, tip)
      .lineTo(p.x + 20, neck)
      .lineTo(p.x + 7, neck)
      .lineTo(p.x + 7, tail)
      .lineTo(p.x - 7, tail)
      .lineTo(p.x - 7, neck)
      .lineTo(p.x - 20, neck)
      .closePath()
      .fillPath()
      .strokePath();
    this.art
      .label("YOU", p.x, tail + side * 16, "#ffffff", 18, 8)
      .setAlpha(locate);
  }

  private drawPortrait(frame: Frame, p: RiderView, tint: number): void {
    const { s, theme, g, f } = frame;
    // The portrait stays upright at the trail head; only its direction marker turns.
    g.fillStyle(0x080c22).fillCircle(p.x, p.y, 15);
    f.lineStyle(1, tint).strokeCircle(p.x, p.y, 15);
    this.art.sprite(
      this.art.textures.exists("avatars") ? "avatars" : `${theme.id}:rider`,
      p.x,
      p.y,
      32,
      0,
      this.art.textures.exists("avatars") ? p.avatarId : undefined,
    );
    const a = p.angle,
      dx = Math.cos(a),
      dy = Math.sin(a);
    f.fillStyle(tint).fillTriangle(
      p.x + dx * 23,
      p.y + dy * 23,
      p.x + dx * 16 + dy * 5,
      p.y + dy * 16 - dx * 5,
      p.x + dx * 16 - dy * 5,
      p.y + dy * 16 + dx * 5,
    );
    if (p.gunArmed && (s.phase === "playing" || s.phase === "countdown")) {
      // A compact luminous barrel/chevron, aligned with the next shot.
      f.lineStyle(6, tint, 0.25).lineBetween(
        p.x + dx * 20,
        p.y + dy * 20,
        p.x + dx * 33,
        p.y + dy * 33,
      );
      f.lineStyle(2, 0xffffff, 0.95)
        .lineBetween(
          p.x + dx * 23 + dy * 5,
          p.y + dy * 23 - dx * 5,
          p.x + dx * 30,
          p.y + dy * 30,
        )
        .lineBetween(
          p.x + dx * 30,
          p.y + dy * 30,
          p.x + dx * 23 - dy * 5,
          p.y + dy * 23 + dx * 5,
        );
    }
  }

  private drawRiderLabels(
    frame: Frame,
    p: RiderView,
    tint: number,
    self: boolean,
  ): void {
    const { f, now } = frame;
    const labelY = p.y - (self ? 30 : 27);
    if (self)
      f.lineStyle(2, tint, 0.55 + Math.sin(now / 180) * 0.25).strokeCircle(
        p.x,
        p.y,
        22 + Math.sin(now / 180) * 2,
      );
    const name = this.art.label(
      self ? "YOU" : p.name,
      p.x,
      labelY,
      self ? "#ffffff" : p.color,
      self ? 12 : 10,
    );
    const power = this.art.label(
      powerCountText(p.powerPickups, p.extraBombs, p.grip, p.rangeLevel),
      p.x,
      labelY,
      POWER_COLOR,
    );
    const gap = 8,
      left =
        p.x -
        (name.width + gap + POWER_ICON_SIZE + POWER_ICON_GAP + power.width) / 2;
    const at = (offset: number) =>
      uprightOffset(p.x, p.y, offset, labelY - p.y, this.art.rotated);
    const namePoint = at(left + name.width / 2 - p.x);
    name.setPosition(namePoint.x, namePoint.y);
    const iconOffset = left + name.width + gap + POWER_ICON_SIZE / 2 - p.x;
    const iconPoint = at(iconOffset);
    const iconX = iconPoint.x,
      iconY = iconPoint.y,
      radius = POWER_ICON_SIZE / 2;
    f.fillStyle(color(POWER_COLOR))
      .lineStyle(2, 0x020715)
      .beginPath()
      .moveTo(iconX, iconY - radius)
      .lineTo(iconX + radius, iconY)
      .lineTo(iconX, iconY + radius)
      .lineTo(iconX - radius, iconY)
      .closePath()
      .fillPath()
      .strokePath();
    const powerPoint = at(
      iconOffset + radius + POWER_ICON_GAP + power.width / 2,
    );
    power.setPosition(powerPoint.x, powerPoint.y);
  }

  private drawRiderStatus(frame: Frame, p: RiderView, tint: number): void {
    const { s, now, f } = frame;
    const reload = reloadRemaining(p, s);
    if (reload > 0) {
      const start = -Math.PI / 2 + (1 - reload) * Math.PI * 2;
      f.lineStyle(2, 0x080c22, 0.95).strokeCircle(p.x, p.y, RELOAD_RING_RADIUS);
      f.lineStyle(2, tint, 0.2).strokeCircle(p.x, p.y, RELOAD_RING_RADIUS);
      f.lineStyle(2, tint)
        .beginPath()
        .arc(p.x, p.y, RELOAD_RING_RADIUS, start, Math.PI * 1.5, false)
        .strokePath();
    }
    if (p.shielded || p.shieldGraceUntilTick > s.tick) {
      f.lineStyle(2, 0x8affff, 0.8).strokeCircle(p.x, p.y, 29);
      const a = now / 350;
      f.fillStyle(0xcaffff).fillRect(
        p.x + Math.cos(a) * 29 - 4,
        p.y + Math.sin(a) * 29 - 4,
        8,
        8,
      );
    }
    if (p.portalGraceUntilTick > s.tick || p.invulnerableUntilTick > s.tick)
      f.lineStyle(3, 0xffdbff, 0.6).strokeCircle(
        p.x,
        p.y,
        35 + Math.sin(now / 80) * 2,
      );
    if (p.drunkUntilTick > s.tick) {
      f.lineStyle(2, 0xd799ff, 0.9).strokeEllipse(p.x, p.y - 12, 70, 35);
      for (let i = 0; i < 4; i++) {
        const a = now / 240 + (i * Math.PI) / 2;
        const sx = p.x + Math.cos(a) * 36,
          sy = p.y - 12 + Math.sin(a) * 20;
        cross(f.fillStyle(i % 2 ? 0xffe790 : 0xffaa32), sx, sy);
      }
      const text = uprightOffset(p.x, p.y, 0, 37, this.art.rotated);
      this.art.label("DIZZY", text.x, text.y, "#fff078", 9);
    }
  }

  private drawRiderBombAim(frame: Frame, p: RiderView, tint: number): void {
    const { s, f, w, h, b, open } = frame;
    if (p.bombChargeStartedTick === undefined || p.shellArmed || p.gunArmed)
      return;
    const distance = bombPreviewDistance(
      (p.presentationTick ?? s.tick) - p.bombChargeStartedTick,
      s.bombChargeTicks,
      s.aimBounce,
      p.rangeLevel,
    );
    for (const offset of p.nextVolleyAngles) {
      const a = p.angle + offset;
      const x = open
          ? p.x + Math.cos(a) * distance
          : clamp(p.x + Math.cos(a) * distance, b + 20, w - b - 20),
        y = open
          ? p.y + Math.sin(a) * distance
          : clamp(p.y + Math.sin(a) * distance, b + 20, h - b - 20);
      drawBombAim(f, p, { x, y }, tint);
    }
  }

  private drawRiderGunSight(frame: Frame, p: RiderView, tint: number): void {
    if (!isAimingGun(p)) return;
    // The held sight, one line per barrel: to the wall, or over open edges round the board for the one board's
    // width a bullet flies. What stops the bullet short of that is for the shooter to read.
    for (const offset of p.nextVolleyAngles) {
      this.drawSightLine(frame, p, { tint, offset });
    }
  }
  private drawSightLine(
    frame: Frame,
    p: RiderView,
    { tint, offset }: { tint: number; offset: number },
  ) {
    const { f, w, h, b, open } = frame;
    const a = p.angle + (p.gunAim ?? 0) + offset;
    const cx = Math.cos(a),
      cy = Math.sin(a),
      edge = open ? 0 : b;
    let x = p.x,
      y = p.y,
      range = open ? w : Infinity;
    for (let leg = 0; leg < 6 && range > 0; leg++) {
      const t = Math.max(
        0,
        Math.min(
          range,
          rayAxisLimit(x, cx, w, edge),
          rayAxisLimit(y, cy, h, edge),
        ),
      );
      if (!Number.isFinite(t)) break;
      const x2 = x + cx * t,
        y2 = y + cy * t;
      f.lineStyle(4, tint, 0.18)
        .lineBetween(x, y, x2, y2)
        .lineStyle(1.5, 0xffffff, 0.75)
        .lineBetween(x, y, x2, y2);
      if (!open) break;
      range -= t;
      // Carry on from the opposite edge.
      x = x2 >= w - 1e-6 ? 0 : x2 <= 1e-6 ? w : x2;
      y = y2 >= h - 1e-6 ? 0 : y2 <= 1e-6 ? h : y2;
    }
  }
}
