import type { GateView, UnitView, ViewRules } from "../engine/view.js";
import {
  dashLift,
  diveReach,
  dashStreak,
  unitPose,
  unitSheet,
  type BodyShape,
} from "./animation.js";
import { outlineOf, RIM, respawnCount, type Outline } from "./hud-model.js";
import { wrapOffsets } from "./layout.js";
import { animationFrame, teamName } from "./manifest.js";
import { type Ctx, type Sprites } from "./textures.js";
import { type Labels } from "./scene-labels.js";
import { type UnitPaint, type SceneFrame } from "./scene-frame.js";

/** The steel and the outline of the swords in the art, for the stretch of a diving blade drawn here. */
const BLADE = "#d8f1ff",
  BLADE_EDGE = "#020715";
/** A sword that has cooled down glints at its tip for this long, in seconds. */
export const GLINT_SECONDS = 0.22;

interface UnitCopy {
  unit: UnitView;
  base: string;
  pose: ReturnType<typeof unitPose>;
  flip: boolean;
  inGate: boolean;
  x: number;
  y: number;
}
function paintRank(unit: UnitView, frame: SceneFrame): number {
  return (
    (unit.slot === frame.localSlot ? 10 : 0) +
    (unit.kind === "queen" ? 2 : unit.kind === "warrior" ? 1 : 0)
  );
}
export class UnitLayer {
  constructor(
    private readonly sprites: Sprites,
    private readonly labels: Labels,
  ) {}
  snailFrame(frame: SceneFrame): number {
    const def = this.sprites.def("snail");
    if (!def) return 0;
    const { snail } = frame.view;
    const seconds = frame.time / frame.view.rules.tickHz;
    if (snail.victim >= 0) return animationFrame(def, "eat", seconds);
    if (snail.rider >= 0) return animationFrame(def, "crawl", seconds);
    return animationFrame(def, "idle", seconds);
  }

  /** Where a unit is drawn: on the saddle when riding, shaking in the mouth when eaten, else where it is. */
  private place(
    unit: UnitView,
    frame: SceneFrame,
    gate?: GateView,
  ): { x: number; y: number } {
    const { snail } = frame.view;
    const def =
      unit.riding || unit.eaten ? this.sprites.def("snail") : undefined;
    if (unit.riding && def) {
      const saddle = def.saddle[this.snailFrame(frame)] ?? def.anchor;
      return {
        x: snail.x + snail.facing * (saddle[0] - def.anchor[0]),
        y: snail.y - 1 - def.anchor[1] + saddle[1],
      };
    }
    if (unit.eaten) {
      const shiver = Math.floor(frame.now * 24) % 2;
      // Half inside the mouth where the art says it is, else just in front of the snail.
      if (def?.mouth)
        return {
          x: snail.x + snail.facing * (def.mouth[0] - def.anchor[0]) + shiver,
          y: snail.y - 1 - def.anchor[1] + def.mouth[1],
        };
      return {
        x:
          snail.x + snail.facing * (this.sprites.sizes.snailFront + 2) + shiver,
        y: snail.y - 1,
      };
    }
    // A Worker using a gate stands in its doorway, between the pillars, wherever in the gate it stopped.
    if (gate) return { x: gate.x, y: unit.y - 1 };
    return { x: unit.x, y: unit.y - 1 };
  }

  private emerging(unit: UnitView, frame: SceneFrame): boolean {
    return (
      unit.grounded &&
      frame.pool.sprites.some(
        (sprite) =>
          sprite.slot === unit.slot &&
          Math.abs(unit.x - sprite.x) <=
            (this.sprites.def(sprite.sheet)?.frameWidth ?? 0) / 2,
      )
    );
  }

  /** Share the visibility, placement and gate checks across bodies and their tags for this frame. */
  prepareUnits(frame: SceneFrame) {
    const inViewOrder: UnitPaint[] = [];
    for (const unit of frame.view.units) {
      if (!unit.dead && this.emerging(unit, frame)) continue;
      const gate = unit.dead
        ? undefined
        : frame.view.gates.find((entry) => entry.user === unit.slot);
      inViewOrder.push({
        unit,

        rank: paintRank(unit, frame),
        inGate: gate !== undefined,
        stood: unit.dead ? undefined : this.place(unit, frame, gate),
      });
    }
    const behind: UnitPaint[] = [],
      front: UnitPaint[] = [];
    for (const actor of inViewOrder.slice().sort((a, b) => a.rank - b.rank)) {
      (actor.unit.eaten || actor.unit.riding ? behind : front).push(actor);
    }
    return { behind, front, inViewOrder };
  }

  units(ctx: Ctx, frame: SceneFrame, order: readonly UnitPaint[]): void {
    const { view } = frame;
    for (const { unit, inGate, stood } of order) {
      if (!stood) {
        this.waiting(ctx, unit, frame);
        continue;
      }
      const pose = unitPose(this.sprites.art.manifest, unit, {
        rules: view.rules,
        time: frame.time,
        dy: frame.dy[unit.slot] ?? 0,
        sinceFlap: frame.flaps.since(unit.slot, frame.time),
        inGate,
      });
      const base = unitSheet(unit);
      const gap = this.below(base, pose.frame);
      const at = { x: stood.x, y: stood.y - dashLift(unit, gap, view.rules) };
      const flip = unit.facing < 0;

      const body = { unit, base, pose, flip, inGate, ...at };
      this.leaveGhost(frame, body);
      this.shaped(ctx, at, frame.shapes[unit.slot], (x) =>
        this.drawCopy(ctx, frame, { ...body, x }),
      );
    }
  }
  private leaveGhost(
    frame: SceneFrame,
    { inGate, unit, base, pose, x, y, flip }: UnitCopy,
  ): void {
    // A dive, and a speed unit always, leave after-images where they have been; a dash has its streak.
    if (
      !inGate &&
      !unit.riding &&
      !unit.eaten &&
      !unit.dashing &&
      (unit.speed || unit.diving)
    )
      frame.ghosts.note({
        slot: unit.slot,
        team: unit.team,
        sheet: this.sprites.def(base)?.flash ?? base,
        frame: pose.frame,
        x: Math.round(x),
        y: Math.round(y),
        flip,
        born: frame.now,
      });
  }
  private drawCopy(ctx: Ctx, frame: SceneFrame, body: UnitCopy): void {
    const { unit, base, pose, x, y, flip } = body;
    if (unit.dashing) this.streak(ctx, body, frame.view.rules);
    this.drawOutline(ctx, frame, body);
    if (pose.flash && pose.sheet !== base) {
      // The white silhouette over the sprite, not instead of it: the unit stays readable while it blinks.
      this.sprites.draw(ctx, base, pose.frame, x, y, flip);
      ctx.globalAlpha = 0.38;
      this.sprites.draw(ctx, pose.sheet, pose.frame, x, y, flip);
      ctx.globalAlpha = 1;
    } else this.sprites.draw(ctx, pose.sheet, pose.frame, x, y, flip);

    if (unit.diving) this.diveBlade(ctx, body, frame.view.rules);
    this.glint(ctx, body, frame);
  }
  private drawOutline(ctx: Ctx, frame: SceneFrame, body: UnitCopy): void {
    const { unit, inGate } = body;
    const outline = outlineOf(unit, frame.localSlot, frame.highlight);
    if (outline && !inGate) this.rim(ctx, body, outline);
    else if (unit.speed && !inGate)
      this.rim(ctx, body, {
        color: this.sprites.ramp(unit.team)[2] ?? "#fff",
        offsets: RIM,
      });
    else if (unit.dashing && unit.kind === "queen")
      // Flat out she is four pixels of body: a bright edge in her colour keeps her the biggest thing in a fight.
      this.rim(ctx, body, {
        color: this.sprites.ramp(unit.team)[3] ?? "#fff",
        offsets: RIM,
      });
  }
  /**
   * Runs `paint` once for every copy of a unit the wrap needs, each stretched about the unit's feet by `shape`.
   * `paint` gets the x to draw at.
   */
  private shaped(
    ctx: Ctx,
    at: { x: number; y: number },
    shape: BodyShape | undefined,
    paint: (x: number) => void,
  ): void {
    // Half the widest unit cell: a lunging sword reaches that far.
    const reach = Math.max(
      this.sprites.sizes.queen,
      Math.ceil((this.sprites.def("queen-cyan")?.frameWidth ?? 0) / 2) + 1,
    );
    for (const offset of wrapOffsets(at.x - reach, at.x + reach)) {
      const x = Math.round(at.x) + offset;
      if (!shape || (shape.w === 1 && shape.h === 1)) {
        paint(x);
        continue;
      }
      // The anchor row is the feet's own row: the ground is the line under it.
      const ground = Math.round(at.y) + 1;
      ctx.save();
      ctx.translate(x + 0.5, ground);
      ctx.scale(shape.w, shape.h);
      ctx.translate(-(x + 0.5), -ground);
      paint(x);
      ctx.restore();
    }
  }

  /** Rows between a frame's lowest painted one and its anchor row: negative when it is painted below the feet. */
  private below(sheet: string, poseFrame: number): number {
    const def = this.sprites.def(sheet);
    const box = this.sprites.box(sheet, poseFrame);
    return def && box ? def.anchor[1] - box.bottom : 0;
  }

  /**
   * A diving Queen's blade, drawn on down to where the engine's ends when the art's is shorter: white in a dark
   * edge like the painted one, under its lowest pixel.
   */
  private diveBlade(
    ctx: Ctx,
    { base: sheet, pose: { frame: poseFrame }, x, y, flip }: UnitCopy,
    rules: ViewRules,
  ): void {
    const foot = this.sprites.foot(sheet, poseFrame);
    if (!foot) return;
    const reach = diveReach(foot.down, rules);
    if (reach === 0) return;
    const px = x + (flip ? -foot.ahead : foot.ahead),
      py = Math.round(y) + foot.down;
    ctx.fillStyle = BLADE_EDGE;
    ctx.fillRect(px - 1, py, 3, reach + 1);
    ctx.fillStyle = BLADE;
    ctx.fillRect(px, py, 1, reach);
  }

  /** The speed lines behind a dashing unit: white at the body, its colour behind, fading out. */
  private streak(
    ctx: Ctx,
    { unit, base: sheet, pose: { frame: poseFrame }, x, y }: UnitCopy,
    rules: ViewRules,
  ): void {
    const def = this.sprites.def(sheet);
    const box = this.sprites.box(sheet, poseFrame);
    if (!def || !box) return;
    const ramp = this.sprites.ramp(unit.team);
    const lines = dashStreak(
      unit.attackStep,
      unit.kind === "queen"
        ? rules.lethalSteps.queen
        : rules.lethalSteps.warrior,
      def.anchor[1] - box.bottom,
      def.anchor[1] - box.top,
      def.anchor[0] - box.left,
    );
    const py = Math.round(y);
    for (const line of lines)
      for (let i = 0; i < line.length; i += 1) {
        ctx.globalAlpha = 0.85 * (1 - i / line.length);
        ctx.fillStyle = i < 2 ? "#ffffff" : (ramp[3] ?? "#fff");
        ctx.fillRect(x - unit.facing * (line.back + i), py - line.up, 1, 1);
      }
    ctx.globalAlpha = 1;
  }

  /** The glint at a sword's tip as it becomes ready again: a small white star that opens and fades. */
  private glint(
    ctx: Ctx,
    { unit, base: sheet, pose: { frame: poseFrame }, x, y }: UnitCopy,
    frame: SceneFrame,
  ): void {
    const age = frame.now - (frame.readied[unit.slot] ?? -9);
    if (age < 0 || age >= GLINT_SECONDS || unit.kind === "worker") return;
    const tip = this.sprites.tip(sheet, poseFrame);
    if (!tip) return;
    const t = age / GLINT_SECONDS;
    const tx = x + unit.facing * tip.ahead,
      ty = Math.round(y) - tip.up;
    const arm = t < 0.5 ? 2 : 1;
    ctx.globalAlpha = 1 - t * t;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(tx - arm, ty, arm * 2 + 1, 1);
    ctx.fillRect(tx, ty - arm, 1, arm * 2 + 1);
    ctx.globalAlpha = 1;
  }

  /** The Queen whose death won the round, where she fell, once the ending closes in on her. */
  fallen(ctx: Ctx, frame: SceneFrame): void {
    const { fallen } = frame;
    if (!fallen) return;
    this.sprites.drawWrapped(
      ctx,
      `win-military-${teamName(fallen.team)}`,
      0,
      fallen.x,
      fallen.y + Math.round(this.sprites.sizes.queen / 2) - 1,
      fallen.team === 1,
    );
  }

  /**
   * A rim round a unit, a pixel outside its silhouette. A speed unit wears its team's colour: its art is gold from
   * helmet to outline, and at one pixel per pixel the small team-coloured torso alone does not say whose it is. The
   * local player's unit wears the highlight while the page asks for it.
   */
  private rim(ctx: Ctx, body: UnitCopy, outline: Outline): void {
    const {
      unit,
      flip,
      pose: { frame: poseFrame },
    } = body;
    const id = unitSheet(unit);
    const shape = this.sprites.def(id)?.flash ?? id;
    const tint = this.sprites.silhouette(shape, outline.color);
    for (const [dx, dy] of outline.offsets)
      this.sprites.draw(
        ctx,
        shape,
        poseFrame,
        body.x + dx,
        body.y + dy,
        flip,
        tint,
      );
  }

  /**
   * A dead unit on its way back. A Worker rises out of the ground where it will stand, over the whole wait; a Queen
   * is in her egg, which rocks. The player's own unit also gets the seconds left.
   */
  private waiting(ctx: Ctx, unit: UnitView, frame: SceneFrame): void {
    const { view } = frame;
    if (view.winner) return;
    const { sizes } = this.sprites;
    const ramp = this.sprites.ramp(unit.team);
    let at = view.map.spawns[unit.slot];
    if (unit.kind === "queen") {
      at = view.spares[unit.team]?.find((spare) => spare.present);
    } else if (at) {
      this.risingWorker(ctx, unit, at);
    }
    if (!at || unit.slot !== frame.localSlot) return;
    const lift =
      (unit.kind === "queen" ? this.eggHeight(unit.team) : sizes.worker) + 9;
    this.labels.label(
      ctx,
      `${respawnCount(unit.respawn, view.rules.respawnSteps / view.rules.tickHz)}`,
      { x: at.x + 0.5, y: at.y - lift, color: ramp[3] ?? "#fff" },
    );
  }

  private risingWorker(
    ctx: Ctx,
    unit: UnitView,
    at: { x: number; y: number },
  ): void {
    const sheet = unitSheet({ ...unit, speed: false });
    const def = this.sprites.def(sheet);
    if (!def) return;
    const hidden = Math.round(this.sprites.sizes.worker * (1 - unit.respawn));
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      at.x - def.frameWidth,
      at.y - def.frameHeight,
      def.frameWidth * 2,
      def.frameHeight,
    );
    ctx.clip();
    this.sprites.draw(
      ctx,
      sheet,
      animationFrame(def, "idle", 0),
      at.x,
      at.y - 1 + hidden,
      unit.team === 1,
    );
    ctx.restore();
  }

  private eggHeight(team: number): number {
    const id = `egg-${teamName(team)}`;
    const def = this.sprites.def(id);
    return def ? def.anchor[1] - (this.sprites.box(id)?.top ?? 0) + 1 : 0;
  }
}
