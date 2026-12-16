import type { GateView, MapDef, RoundView } from "../engine/view.js";
import { type FontName } from "./font.js";
import { eggStates, hiveAnchor, hiveSheet } from "./hud-model.js";
import {
  platformTiles,
  type TileSheet,
  VIEW_HEIGHT,
  VIEW_WIDTH,
} from "./layout.js";
import {
  animationFrame,
  frameIndex,
  frameRect,
  sheetDuration,
  teamName,
} from "./manifest.js";
import { makeCanvas, type Ctx, type Sprites } from "./textures.js";

import { INK, type SceneFrame } from "./scene-frame.js";
import { drawDoors } from "./scene-doors.js";
import { Labels } from "./scene-labels.js";
import { SceneEffects } from "./scene-effects.js";
import { UnitLayer } from "./scene-units.js";
export { INK, type SceneFrame } from "./scene-frame.js";
export { DOOR } from "./scene-doors.js";
export { GLINT_SECONDS } from "./scene-units.js";

/**
 * The arena itself on a 480 by 270 canvas: backgrounds, platforms, hives, gates, piles, the snail, the units and the
 * effects on top. It draws one blended view and keeps nothing between frames except caches of things that never
 * change (the platform layer of a map, glyph layouts).
 */
const PARALLAX_SHAKE = 0.7;
const SKY_MOTES = 46;
interface Mote {
  x: number;
  y: number;
  speed: number;
  phase: number;
  color: string;
}

export class Scene {
  private readonly labels: Labels;
  private readonly actors: UnitLayer;
  private readonly effects: SceneEffects;
  private platforms: { id: number; canvas: HTMLCanvasElement } | null = null;
  private readonly motes: Mote[] = [];

  constructor(private readonly sprites: Sprites) {
    this.labels = new Labels(sprites);
    this.actors = new UnitLayer(sprites, this.labels);
    this.effects = new SceneEffects(sprites, this.labels);
    // A fixed scatter: the same sky every time, so screenshots compare.
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let i = 0; i < SKY_MOTES; i += 1)
      this.motes.push({
        x: random() * VIEW_WIDTH,
        y: random() * VIEW_HEIGHT,
        speed: 1.5 + random() * 4,
        phase: random() * 6.28,
        color: ["#16e7ff", "#ff2e9d", "#b9a4ff", "#ffffff"][i % 4] ?? "#fff",
      });
  }

  label(
    ctx: Ctx,
    text: string,
    x: number,
    y: number,
    color: string,
    font: FontName = "small",
  ): void {
    this.labels.label(ctx, text, { x, y, color, font });
  }
  draw(ctx: Ctx, frame: SceneFrame): void {
    const { view } = frame;
    this.drawBackground(ctx, frame);
    ctx.drawImage(this.platformLayer(view.map), 0, 0);
    view.hives.forEach((holes, team) => this.hive(ctx, team, holes, frame));
    this.eggs(ctx, frame);
    for (const gate of view.gates) this.gate(ctx, gate);
    for (const pile of view.piles) this.pile(ctx, pile, view.rules.pileHeight);
    // The rider sits astride, its far leg behind the shell; a meal is half inside the mouth.
    // The nets stand in front of the track, and the snail crawls into its basket; a snail that has won is shown
    // in front of it, so the ending reads as the snail home and not as a net.
    const home = view.winner?.kind === "snail" && !view.timeUp;
    if (home) this.goals(ctx, frame);
    const units = this.actors.prepareUnits(frame);
    this.actors.units(ctx, frame, units.behind);
    this.snail(ctx, frame);
    if (!home) this.goals(ctx, frame);
    this.effects.afterImages(ctx, frame);
    this.actors.fallen(ctx, frame);
    this.actors.units(ctx, frame, units.front);
    drawDoors(ctx, frame, this.sprites);
    this.berries(ctx, frame);
    this.effects.draw(ctx, frame.pool);
    this.labels.tags(ctx, frame, units.inViewOrder);
  }

  drawBackground(ctx: Ctx, frame: SceneFrame, gutterX = 0, gutterY = 0): void {
    const { sprites } = this;
    ctx.fillStyle = INK;
    ctx.fillRect(
      -gutterX,
      -gutterY,
      VIEW_WIDTH + 2 * gutterX,
      VIEW_HEIGHT + 2 * gutterY,
    );
    const layer = (id: string, sway: number): void => {
      const def = sprites.def(id);
      const image = sprites.art.images.get(id);
      if (!def || !image) return;
      // A layer further away follows the camera less: undo part of the shake the whole picture gets later.
      const depth = 1 - def.parallax;
      const x = Math.round(-frame.shakeX * depth * PARALLAX_SHAKE + sway),
        y = Math.round(-frame.shakeY * depth * PARALLAX_SHAKE);
      const copies = Math.max(1, Math.ceil(gutterX / VIEW_WIDTH));
      for (let i = -copies; i <= copies; i++)
        ctx.drawImage(image, x + i * VIEW_WIDTH, y);
    };
    layer("bg-far", 0);
    for (const mote of this.motes) {
      const glow =
        0.5 + 0.5 * Math.sin(frame.now * (0.6 + mote.speed * 0.2) + mote.phase);
      if (glow < 0.35) continue;
      const y =
        (((mote.y - frame.now * mote.speed) % VIEW_HEIGHT) + VIEW_HEIGHT) %
        VIEW_HEIGHT;
      const x = mote.x + Math.sin(frame.now * 0.3 + mote.phase) * 3;
      ctx.globalAlpha = glow * 0.55;
      ctx.fillStyle = mote.color;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    ctx.globalAlpha = 1;
    layer("bg-mid", Math.sin(frame.now * 0.17) * 2);
    layer("bg-near", 0);
  }

  private platformLayer(map: MapDef): HTMLCanvasElement {
    if (this.platforms?.id === map.id) return this.platforms.canvas;
    const { canvas, ctx } = makeCanvas(VIEW_WIDTH, VIEW_HEIGHT);
    const def = this.sprites.def("tiles");
    const image = this.sprites.art.images.get("tiles");
    if (def && image) {
      const sheet: TileSheet = {
        tile: def.frameWidth,
        has: (name) => name in def.frames,
        rows: (name) =>
          (this.sprites.box("tiles", frameIndex(def, name))?.bottom ??
            def.frameHeight - 1) + 1,
      };
      for (const rect of map.platforms) {
        const pieces = platformTiles(rect, sheet);
        const thin = rect.h <= sheet.tile && rect.y + rect.h < VIEW_HEIGHT;
        // A soft shadow under each ledge lifts it off the background.
        if (thin) {
          ctx.fillStyle = "rgba(3,4,20,0.35)";
          ctx.fillRect(
            rect.x + 2,
            rect.y + (pieces[0]?.h ?? rect.h),
            rect.w - 4,
            2,
          );
        }
        for (const piece of pieces) {
          const { sx, sy } = frameRect(def, frameIndex(def, piece.frame));
          ctx.drawImage(
            image,
            sx + piece.sx,
            sy + piece.sy,
            piece.w,
            piece.h,
            piece.x,
            piece.y,
            piece.w,
            piece.h,
          );
        }
      }
    }
    this.platforms = { id: map.id, canvas };
    return canvas;
  }

  private hive(
    ctx: Ctx,
    team: number,
    holes: RoundView["hives"][number],
    frame: SceneFrame,
  ): void {
    const { map } = frame.view;
    const id = hiveSheet(
      map.name,
      team,
      (sheet) => this.sprites.def(sheet) !== undefined,
    );
    const def = id ? this.sprites.def(id) : undefined;
    if (!id || !def) return;
    const holeId = def.hole ?? `hive-hole-${teamName(team)}`;
    const holeDef = this.sprites.def(holeId);
    // The wall goes where its drawn holes land on the engine's; art that does not say stands on the wall's rect.
    const wall = map.hiveWalls[team === 1 ? 1 : 0];
    const fitted = hiveAnchor(holes, def);
    const at = fitted ?? {
      x: Math.floor(wall.x + wall.w / 2),
      y: wall.y + wall.h,
    };
    const blink =
      frame.danger.lastBerry[team] === true &&
      Math.floor(frame.now * 6) % 2 === 0;
    this.sprites.draw(ctx, id, 0, at.x, at.y);
    if (blink) {
      // One berry from winning: the whole hive flickers.
      ctx.globalAlpha = 0.3;
      this.sprites.draw(
        ctx,
        id,
        0,
        at.x,
        at.y,
        false,
        this.sprites.silhouette(id, "#ffffff"),
      );
      ctx.globalAlpha = 1;
    }
    if (!holeDef) return;

    this.hiveCells(ctx, frame, {
      holes,
      team,
      holeId,
      holeDef,
      fitted: Boolean(fitted),
    });
  }
  private hiveCells(
    ctx: Ctx,
    frame: SceneFrame,
    {
      holes,
      team,
      holeId,
      holeDef,
      fitted,
    }: {
      holes: RoundView["hives"][number];
      team: number;
      holeId: string;
      holeDef: NonNullable<ReturnType<Sprites["def"]>>;
      fitted: boolean;
    },
  ): void {
    const filledFrame = frameIndex(holeDef, "filled");
    const emptyFrame = frameIndex(holeDef, "empty");
    holes.forEach((hole, index) => {
      // Empty cells are in the hive's art when its layout is this map's; otherwise every hole is drawn here, where
      // the engine has it. A filled one goes over its cell and flashes as the berry lands.
      if (!hole.filled) {
        if (!fitted) this.sprites.draw(ctx, holeId, emptyFrame, hole.x, hole.y);
        return;
      }
      this.sprites.draw(ctx, holeId, filledFrame, hole.x, hole.y);
      const popped = frame.now - (frame.holePops.get(`${team}:${index}`) ?? -9);
      if (popped < 0 || popped >= 0.3) return;
      ctx.globalAlpha = popped < 0.1 ? 1 : 0.6 * (1 - (popped - 0.1) / 0.2);
      this.sprites.draw(
        ctx,
        holeId,
        filledFrame,
        hole.x,
        hole.y,
        false,
        this.sprites.silhouette(holeId, "#ffffff"),
      );
      ctx.globalAlpha = 1;
    });
  }

  /** The Queens' spare lives, standing where the map says: whole, hatching or an empty shell. */
  private eggs(ctx: Ctx, frame: SceneFrame): void {
    const { view } = frame;
    view.spares.forEach((spots, team) => {
      const id = `egg-${teamName(team)}`;
      const def = this.sprites.def(id);
      if (!def) return;
      const queen = view.units.find(
        (unit) => unit.kind === "queen" && unit.team === team,
      );
      const states = eggStates(spots, queen?.dead === true && !view.winner);
      spots.forEach((spot, index) => {
        const state = states[index] ?? "full";
        // The egg that is hatching rocks all through the wait, faster and further as the Queen is about to come out.
        const near = queen?.respawn ?? 0;
        const rock =
          state === "cracked"
            ? Math.round(
                Math.sin(frame.now * (10 + 30 * near)) * (0.6 + 0.7 * near),
              )
            : 0;
        this.sprites.draw(
          ctx,
          id,
          frameIndex(def, state),
          spot.x + rock,
          spot.y - 1,
          team === 1,
        );
      });
    });
  }

  private goals(ctx: Ctx, frame: SceneFrame): void {
    const { view } = frame;
    view.map.nets.forEach((net, team) => {
      const id = `goal-${teamName(team)}`;
      const near = frame.danger.snailNear[team] === true;
      // Each team's net is drawn for its own side, so nothing is mirrored here.
      const x = Math.floor(net.x + net.w / 2),
        y = net.y + net.h - 1;
      this.sprites.draw(ctx, id, 0, x, y);
      if (near && Math.floor(frame.now * 6) % 2 === 0) {
        ctx.globalAlpha = 0.7;
        this.sprites.draw(
          ctx,
          id,
          0,
          x,
          y,
          false,
          this.sprites.silhouette(id, "#ffffff"),
        );
        ctx.globalAlpha = 1;
      }
    });
  }

  private gate(ctx: Ctx, gate: GateView): void {
    const id = `gate-${gate.kind}`;
    const def = this.sprites.def(id);
    if (!def) return;
    // The ornament takes its owner's colour, and the frame of a gate in use has the berry in its socket.
    const owner = gate.owner < 0 ? "neutral" : teamName(gate.owner);
    const name = gate.user >= 0 ? `${owner}Active` : owner;
    this.sprites.draw(ctx, id, frameIndex(def, name), gate.x, gate.y - 1);
  }

  private pile(
    ctx: Ctx,
    pile: RoundView["piles"][number],
    pileHeight: number,
  ): void {
    const def = this.sprites.def("berry-pile");
    if (!def) return;
    // One frame per number of berries left.
    const frame =
      def.frames[`${pile.count}`] ??
      Math.max(0, Math.min(def.frameCount - 1, pile.count));
    if (pile.hanging)
      this.sprites.drawHanging(
        ctx,
        "berry-pile",
        frame,
        pile.x,
        pile.y - pileHeight,
      );
    else this.sprites.draw(ctx, "berry-pile", frame, pile.x, pile.y - 1);
  }

  private snail(ctx: Ctx, frame: SceneFrame): void {
    const { snail } = frame.view;
    this.sprites.drawWrapped(
      ctx,
      "snail",
      this.actors.snailFrame(frame),
      snail.x,
      snail.y - 1,
      snail.facing < 0,
    );
  }

  private berries(ctx: Ctx, frame: SceneFrame): void {
    const def = this.sprites.def("berry");
    if (!def) return;
    const at = animationFrame(
      def,
      "loose",
      frame.time / frame.view.rules.tickHz,
    );
    for (const berry of frame.view.loose)
      this.sprites.drawWrapped(
        ctx,
        "berry",
        at,
        berry.x,
        // A loose berry's `y` is the surface it would rest on: its lowest row sits one above.
        berry.y - (def.frameHeight - def.anchor[1]),
      );
  }

  /**
   * Darkens what would glow too much, on the copy of the picture the glow is made from: the snail's cream body is
   * the largest near-white thing on the screen and would otherwise carry a halo brighter than any team colour.
   */
  dimForGlow(ctx: Ctx, frame: SceneFrame): void {
    const { snail } = frame.view;
    ctx.globalAlpha = 0.72;
    this.sprites.drawWrapped(
      ctx,
      "snail",
      this.actors.snailFrame(frame),
      snail.x + frame.shakeX,
      snail.y - 1 + frame.shakeY,
      snail.facing < 0,
      this.sprites.silhouette("snail", INK),
    );
    ctx.globalAlpha = 1;
  }

  /** Seconds a sheet plays for, 0 when the manifest has no such sheet. */
  duration = (sheet: string): number => {
    const def = this.sprites.def(sheet);
    return def ? sheetDuration(def) : 0;
  };
}
