import type Phaser from "phaser";
import { fuseProgress, type RoundView } from "../engine/index.js";
import type { ShipMarker } from "./framing.js";
import { css } from "./palette.js";
import type { PlayerLook } from "./round-scene.js";
import {
  DEPTH,
  INK,
  VIEW_WIDTH as W,
  VIEW_HEIGHT as H,
} from "./round-layout.js";
const FUSE = { y: 28, x0: 70, x1: 1510 } as const;

export class RoundHud {
  readonly hud: Phaser.GameObjects.Graphics;
  private flame: Phaser.GameObjects.Image;
  private bomb: Phaser.GameObjects.Image;
  private suddenDeath: Phaser.GameObjects.Text;
  private banner: Phaser.GameObjects.Text;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly look: (id: number) => PlayerLook,
  ) {
    this.hud = this.toHud(this.scene.add.graphics().setDepth(DEPTH.hud));
    this.flame = this.toHud(
      this.scene.add.image(0, 0, "flame").setDepth(DEPTH.fuse),
    );
    this.bomb = this.toHud(
      this.scene.add
        .image(FUSE.x1 + 34, FUSE.y + 4, "bomb")
        .setDepth(DEPTH.fuse),
    );
    this.suddenDeath = this.text(W / 2, 72, "SUDDEN DEATH!", 26, DEPTH.fuse);
    this.suddenDeath.setColor("#ff4a3a");
    this.banner = this.text(W / 2, H * 0.32, "", 56, DEPTH.banner);
    this.banner.setVisible(false);
  }
  /** Moves an object from the world camera to the HUD camera (screen pixels). */
  private toHud<T extends Phaser.GameObjects.GameObject>(object: T): T {
    object.cameraFilter = 0;
    this.scene.cameras.main.ignore(object);
    return object;
  }

  text(x: number, y: number, value: string, size: number, depth: number) {
    const style = {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: `${size}px`,
      stroke: css(INK),
      strokeThickness: Math.round(size / 4),
    };
    return this.toHud(this.scene.add.text(x, y, value, style))
      .setOrigin(0.5)
      .setDepth(depth);
  }

  /**
   * An arrow at the screen's edge pointing at a ship out of view, in its player's colour, smaller the farther the
   * ship is; a gunship's carries a tiny health bar, a ghost's is fainter.
   */
  drawMarker(view: RoundView, m: ShipMarker): void {
    const hud = this.hud;
    const color = this.look(m.id).color;
    const [s, alpha] = m.ghost ? [m.scale * 0.8, 0.65] : [m.scale, 1];
    const [cos, sin] = [Math.cos(m.angle), Math.sin(m.angle)];
    const at = (u: number, v: number) => ({
      x: m.x + s * (u * cos - v * sin),
      y: m.y + s * (u * sin + v * cos),
    });
    const [tip, left, right] = [at(14, 0), at(-9, -11), at(-9, 11)];
    hud.lineStyle(6, INK, 0.85 * alpha);
    hud.strokeTriangle(tip.x, tip.y, left.x, left.y, right.x, right.y);
    hud.fillStyle(color, alpha);
    hud.fillTriangle(tip.x, tip.y, left.x, left.y, right.x, right.y);
    const c = view.castles[m.id];
    if (m.ghost || !c) return;
    const [w, x0, y0] = [26 * s, m.x - 13 * s, m.y + 17 * s];
    hud.fillStyle(INK, 0.85).fillRect(x0 - 2, y0 - 2, w + 4, 7);
    hud.fillStyle(color).fillRect(x0, y0, (w * Math.max(0, c.hp)) / c.maxHp, 3);
  }

  /** A rope across the top burning toward a bomb; sudden death when it is gone. */
  drawFuse(view: RoundView, time: number): void {
    const hud = this.hud;
    const p = fuseProgress(view);
    const burn = FUSE.x0 + (FUSE.x1 - FUSE.x0) * p;
    hud.lineStyle(4, 0x2b2226, 0.55).lineBetween(FUSE.x0, FUSE.y, burn, FUSE.y);
    if (p < 1) {
      hud
        .lineStyle(10, 0x4a2f1a)
        .lineBetween(burn, FUSE.y, FUSE.x1 + 14, FUSE.y);
      hud
        .lineStyle(6, 0xe0b878)
        .lineBetween(burn, FUSE.y, FUSE.x1 + 14, FUSE.y);
      hud.lineStyle(2, 0x8a5a30);
      for (let x = FUSE.x1; x > burn + 3; x -= 12)
        hud.lineBetween(x - 3, FUSE.y + 3, x + 3, FUSE.y - 3);
    }
    const flicker =
      0.8 + 0.1 * Math.sin(time / 45) + 0.05 * Math.sin(time / 17);
    this.flame
      .setVisible(p < 1)
      .setPosition(burn, FUSE.y - 10)
      .setScale(flicker);
    const sudden = view.phase === "sudden-death";
    this.bomb
      .setScale(sudden ? 1 + 0.12 * Math.sin(time / 80) : 1)
      .setTint(sudden ? 0xff8080 : 0xffffff);
    this.suddenDeath
      .setVisible(sudden)
      .setAlpha(0.65 + 0.35 * Math.sin(time / 120));
  }

  drawBanner(view: RoundView): void {
    const result = view.result;
    if (!result) return void this.banner.setVisible(false);
    this.hud.fillStyle(INK, 0.45).fillRect(0, this.banner.y - 64, W, 128);
    if (this.banner.visible) return; // Text re-rasterises on every setText/setColor.
    const winner = result.winner === null ? null : this.look(result.winner);
    this.banner
      .setVisible(true)
      .setText(winner ? `${winner.name} WINS!` : "DRAW!")
      .setColor(winner ? css(winner.color) : "#ffffff");
  }
}
