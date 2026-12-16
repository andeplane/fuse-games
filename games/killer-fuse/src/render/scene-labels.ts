import type { UnitView } from "../engine/view.js";
import {
  layoutText,
  textWidth,
  type FontName,
  type TextPixel,
} from "./font.js";
import { botTagAlpha, tagOf } from "./hud-model.js";
import { wrapOffsets } from "./layout.js";
import { type Ctx, type Sprites } from "./textures.js";
import { INK, type UnitPaint, type SceneFrame } from "./scene-frame.js";

const GLYPH_CACHE_LIMIT = 400;
interface LabelStyle {
  x: number;
  y: number;
  color: string;
  font?: FontName | undefined;
}
interface Tag {
  x: number;
  y: number;
  mine: boolean;
  unit: UnitView;
  tag: string;
  botAlpha: number;
  ramp: readonly string[];
}
export class Labels {
  constructor(private readonly sprites: Sprites) {}
  private readonly glyphs = new Map<string, TextPixel[]>();

  private text(
    ctx: Ctx,
    text: string,
    { x, y, color, font = "small" }: LabelStyle,
  ): void {
    const key = `${font}|${text}`;
    let pixels = this.glyphs.get(key);
    if (!pixels) {
      pixels = layoutText(text, font);
      if (this.glyphs.size > GLYPH_CACHE_LIMIT) this.glyphs.clear();
      this.glyphs.set(key, pixels);
    }
    ctx.fillStyle = color;
    const px = Math.round(x),
      py = Math.round(y);
    for (const pixel of pixels) ctx.fillRect(px + pixel.x, py + pixel.y, 1, 1);
  }

  /** Text centred on `x` with a dark edge so it reads over anything. */
  label(
    ctx: Ctx,
    text: string,
    { x, y, color, font = "small" }: LabelStyle,
  ): void {
    const left = Math.round(x - textWidth(text, font) / 2);
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const)
      this.text(ctx, text, { x: left + dx, y: y + dy, color: INK, font });
    this.text(ctx, text, { x: left, y, color, font });
  }
  tags(ctx: Ctx, frame: SceneFrame, actors: readonly UnitPaint[]): void {
    const botAlpha = botTagAlpha(frame.view.step);
    const bob = Math.round(Math.sin(frame.now * 7) * 1.2);
    for (const { unit, inGate, stood: at } of actors) {
      if (!at || unit.eaten || inGate) continue;
      const head = this.sprites.sizes[unit.kind] + 3;
      const ramp = this.sprites.ramp(unit.team);
      const mine = unit.slot === frame.localSlot;
      const tag = tagOf(frame.names[unit.slot], unit.bot);
      const half = Math.ceil(textWidth(tag) / 2) + 2;
      for (const offset of wrapOffsets(at.x - half, at.x + half)) {
        const x = Math.round(at.x) + offset;

        const y = this.drawTag(ctx, {
          unit,
          tag,
          x,
          y: Math.round(at.y) - head,
          botAlpha,
          ramp,
          mine,
        });
        if (mine) this.marker(ctx, { x, y, bob });
      }
    }
  }
  private drawTag(
    ctx: Ctx,
    { unit, tag, x, y, botAlpha, ramp, mine }: Tag,
  ): number {
    if (tag === "BOT" && unit.bot && !mine) {
      // Bots are named only while the round opens: after that the tags would compete with the fight.
      if (botAlpha > 0) {
        ctx.globalAlpha = botAlpha;

        this.label(ctx, tag, {
          x: x + 0.5,
          y: y - 5,
          color: ramp[2] ?? "#888",
        });
        ctx.globalAlpha = 1;
      }
    } else if (tag) {
      const color =
        unit.bot && tag === "BOT"
          ? (ramp[1] ?? "#888")
          : mine
            ? "#ffffff"
            : (ramp[3] ?? "#fff");
      this.label(ctx, tag, { x: x + 0.5, y: y - 5, color });
      y -= 8;
    }

    return y;
  }
  private marker(
    ctx: Ctx,
    { x, y, bob }: { x: number; y: number; bob: number },
  ): void {
    // The local player's marker: a gold arrow that bobs.
    const top = y - 6 + bob;
    ctx.fillStyle = INK;
    ctx.fillRect(x - 4, top - 1, 9, 3);
    ctx.fillRect(x - 3, top + 2, 7, 1);
    ctx.fillRect(x - 2, top + 3, 5, 1);
    ctx.fillRect(x - 1, top + 4, 3, 1);
    ctx.fillStyle = "#ffd23f";
    ctx.fillRect(x - 3, top, 7, 1);
    ctx.fillRect(x - 2, top + 1, 5, 1);
    ctx.fillRect(x - 1, top + 2, 3, 1);
    ctx.fillRect(x, top + 3, 1, 1);
    ctx.fillStyle = "#fff3a0";
    ctx.fillRect(x - 3, top, 7, 1);
  }
}
