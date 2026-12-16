import Phaser from "phaser";
import { css } from "../palette.js";
import { DEPTH, VIEW_WIDTH, VIEW_HEIGHT, type Frame } from "../round-scene.js";
import { driftY } from "./tally.js";

type Visual = Phaser.GameObjects.Image | Phaser.GameObjects.Text;

/** A pooled image or text animated by hand: scale eases from s0 to s1, then it fades, drifts or flies. */
export interface Fx {
  obj: Visual;
  age: number;
  life: number;
  s0: number;
  s1: number;
  /** ms the scale takes to go from s0 to s1. */
  grow: number;
  a0: number;
  /** Fraction of the life before the fade starts. */
  hold: number;
  vy: number;
  /** Where the drift starts: the object sits at `y0 + vy * age`, so resetting `age` puts it back. */
  y0: number;
  fly?: { x0: number; y0: number; x1: number; y1: number };
}

export class VisualPool {
  private readonly active: Fx[] = [];
  private readonly freeImages: Phaser.GameObjects.Image[] = [];
  private readonly freeTexts: Phaser.GameObjects.Text[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly framing: () => Frame,
    private readonly calm: boolean,
    private readonly ink: number,
  ) {}
  clear(): void {
    while (this.active.length) this.release(this.active.pop()!);
  }
  /** Text grows by this so damage numbers keep their screen size however far the world is zoomed out. */
  get textScale(): number {
    return 1 / this.framing().zoom;
  }

  ring(
    x: number,
    y: number,
    tint: number,
    s0: number,
    s1: number,
    life: number,
    a0: number,
  ): void {
    const fx = this.show(this.image("fx-ring"), x, y, {
      life,
      s0,
      s1,
      grow: life,
      a0,
      hold: 0,
    });
    (fx.obj as Phaser.GameObjects.Image).setTint(tint);
  }

  flash(tint: number, alpha: number): void {
    // Full-screen flashes count as motion: `?calm` and reduced motion skip them.
    if (this.calm) return;
    const { x, y, zoom } = this.framing();
    const fx = this.show(this.image("fx-px"), x, y, {
      life: 320,
      a0: alpha,
      hold: 0,
    });
    const img = fx.obj as Phaser.GameObjects.Image;
    img
      .setDisplaySize((VIEW_WIDTH + 80) / zoom, (VIEW_HEIGHT + 80) / zoom)
      .setTint(tint);
    img.setDepth(DEPTH.banner - 1);
  }

  image(key: string): Phaser.GameObjects.Image {
    const img = this.freeImages.pop() ?? this.scene.add.image(0, 0, key);
    return img
      .setTexture(key)
      .setTint(0xffffff)
      .setBlendMode(Phaser.BlendModes.NORMAL)
      .setDepth(DEPTH.rockets + 3);
  }

  text(): Phaser.GameObjects.Text {
    return (
      this.freeTexts.pop() ??
      this.scene.add
        .text(0, 0, "", {
          fontFamily: '"Press Start 2P", monospace',
          fontSize: "22px",
          stroke: css(this.ink),
          strokeThickness: 6,
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.hud + 5)
    );
  }

  show(obj: Visual, x: number, y: number, o: Partial<Fx>): Fx {
    const fx: Fx = {
      obj,
      age: 0,
      life: 500,
      s0: 1,
      s1: 1,
      grow: 1,
      a0: 1,
      hold: 0.5,
      vy: 0,
      y0: y,
      ...o,
    };
    obj
      .setPosition(x, y)
      .setVisible(true)
      .setAlpha(fx.a0)
      .setScale(fx.s0 * this.scaleOf(obj));
    this.active.push(fx);
    return fx;
  }

  private release(fx: Fx): void {
    fx.obj.setVisible(false);
    if (fx.obj instanceof Phaser.GameObjects.Text) this.freeTexts.push(fx.obj);
    else this.freeImages.push(fx.obj);
  }

  animate(dt: number): void {
    const list = this.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const fx = list[i]!;
      fx.age += dt;
      if (fx.age >= fx.life) {
        list[i] = list[list.length - 1]!;
        list.pop();
        this.release(fx);
        continue;
      }
      const t = fx.age / fx.life;
      const g = Math.min(1, fx.age / fx.grow);
      const fade = t < fx.hold ? 1 : 1 - (t - fx.hold) / (1 - fx.hold);
      const obj = fx.obj;
      obj.setAlpha(fx.a0 * fade);
      // Text follows the zoom as it changes (`scaleOf`), even at a steady scale.
      if (fx.s0 !== fx.s1 || obj instanceof Phaser.GameObjects.Text)
        obj.setScale(
          (fx.s0 + (fx.s1 - fx.s0) * (1 - (1 - g) ** 2)) * this.scaleOf(obj),
        );
      if (fx.fly) {
        const { x0, y0, x1, y1 } = fx.fly;
        const e = Math.min(1, t / fx.hold) ** 2;
        obj.setPosition(
          x0 + (x1 - x0) * e,
          y0 + (y1 - y0) * e - Math.sin(Math.PI * e) * 140,
        );
      } else if (fx.vy) obj.y = driftY(fx.y0, fx.vy, fx.age);
    }
  }

  private scaleOf(obj: Visual): number {
    return obj instanceof Phaser.GameObjects.Text ? this.textScale : 1;
  }
}
