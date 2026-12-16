import type { RiderView, WorldView } from "../engine/view.js";
import type { Level } from "../engine/view-kit.js";
import type { Effects } from "./effects.js";
import type { SceneArt, SceneCanvas, SceneOptions, Shot } from "./scene.js";
import { drawBike } from "./bike.js";
import {
  AHEAD_SHARE,
  cameraTarget,
  followCamera,
  levelBounds,
  paneGrid,
  paneScale,
  type Camera,
  type Pane,
} from "./camera.js";
import { paneHud, type PaneHud } from "./hud.js";
import { drawApple, drawFlower, drawKiller } from "./objects.js";
import {
  CYAN,
  GOLD,
  INK,
  PINK,
  PIXEL_FONT,
  WHITE,
  hexA,
  slotColor,
} from "./palette.js";
import { drawTerrain, groundTile, toScreen, type Window } from "./terrain.js";

const TONES: Readonly<Record<PaneHud["tone"], string>> = {
  count: GOLD,
  go: "#4dff7c",
  crash: PINK,
  finish: GOLD,
  "": WHITE,
};

interface Follow {
  camera: Camera;
  ahead: number;
}

interface Frame {
  view: WorldView;
  map: Level;
  shot: Shot;
  scale: number;
  seconds: number;
  dt: number;
  art: SceneArt;
}
interface Focus {
  rider: RiderView;
  slot: number;
  window: Window;
  seen(x: number, y: number): boolean;
  ready: boolean;
}
function paneWindow(
  frame: Frame,
  pane: Pane,
  rider: RiderView,
  slot: number,
  follows: Map<number, Follow>,
) {
  const { map, scale, shot, dt } = frame;
  const zoom = paneScale(pane.w / scale, pane.h / scale) * scale;
  const unitsWide = pane.w / zoom,
    unitsHigh = pane.h / zoom;
  // Touch buttons over the pane's bottom corners: the bike keeps its place a little ahead of the back edge of the
  // gap between them, not of the pane, and rides a little higher.
  const cover = shot.covered,
    coverLeft = Math.min(pane.w * 0.4, (cover?.left ?? 0) * scale),
    coverRight = Math.min(pane.w * 0.4, (cover?.right ?? 0) * scale);
  const lift =
    (Math.min(pane.h * 0.6, (cover?.bottom ?? 0) * scale) * 0.25) / zoom;
  const behind = rider.bike.flipped ? coverRight : coverLeft;
  const anchor =
    behind + (0.5 - AHEAD_SHARE) * (pane.w - coverLeft - coverRight);
  // The look-ahead eases through a turn-around; the camera then closes on where that puts it.
  const wanted = ((rider.bike.flipped ? -1 : 1) * (pane.w / 2 - anchor)) / zoom;
  let follow = follows.get(slot);
  const ahead = follow
    ? follow.ahead + (wanted - follow.ahead) * (1 - Math.exp(-dt / 420))
    : wanted;
  const camera = followCamera(
    follow?.camera,
    cameraTarget(
      rider.bike,
      levelBounds(map),
      unitsWide,
      unitsHigh,
      ahead,
      lift,
    ),
    dt,
  );
  follow = { camera, ahead };
  follows.set(slot, follow);
  const window: Window = { pane, camera, scale: zoom };
  return { window, unitsWide, unitsHigh };
}

export class ScenePainter {
  private readonly follows = new Map<number, Follow>();
  private tile: CanvasImageSource | undefined;
  private tileAsked = false;

  constructor(
    private readonly g: CanvasRenderingContext2D,
    private readonly options: SceneOptions,
    private readonly effects: Effects,
  ) {}

  reset() {
    this.follows.clear();
  }

  prepareTile() {
    const { options } = this;
    if (!this.tileAsked && options.createCanvas) {
      this.tileAsked = true;
      this.tile = groundTile(options.createCanvas);
    }
  }

  private text(
    words: string,
    x: number,
    y: number,
    size: number,
    color: string,
    align: CanvasTextAlign = "left",
  ) {
    const g = this.g;
    if (!g || !words) return;
    g.font = `${Math.round(size)}px ${PIXEL_FONT}`;
    g.textAlign = align;
    g.textBaseline = "top";
    g.lineJoin = "round";
    g.strokeStyle = hexA(INK, 0.85);
    g.lineWidth = Math.max(2, size * 0.32);
    g.strokeText(words, x, y);
    g.fillStyle = color;
    g.fillText(words, x, y);
  }

  private objects(frame: Frame, focus: Focus) {
    const { g } = this;
    const { rider, seen, ready } = focus;
    const { map, art, seconds } = frame;
    let apple = 0;
    for (const object of map.objects) {
      const index = object.kind === "apple" ? apple++ : -1;
      if (!seen(object.x, object.y)) continue;
      if (object.kind === "apple") {
        // This pane's rider has its own apples: the ones it ate are gone here and nowhere else.
        if (rider.taken & (1n << BigInt(index))) continue;
        drawApple(
          g,
          object.x,
          object.y,
          seconds,
          object.gravity ?? 0,
          art.apple,
        );
      } else if (object.kind === "flower")
        drawFlower(g, object.x, object.y, seconds, ready, art.flower);
      else drawKiller(g, object.x, object.y, seconds, art.killer);
    }
  }

  private bikes(frame: Frame, focus: Focus) {
    const { g } = this;
    const { view, art } = frame;
    const { slot, seen, rider } = focus;
    // The others as ghosts, then this pane's own bike on top.
    for (const [other, ghost] of view.riders.entries()) {
      if (other === slot || !seen(ghost.bike.x, ghost.bike.y)) continue;
      g.globalAlpha = ghost.status === "dead" ? 0.2 : 0.4;
      drawBike(g, ghost.bike, {
        color: slotColor(other),
        sprites: art.bike?.(other),
      });
    }
    g.globalAlpha = rider.status === "dead" ? 0.55 : 1;
    drawBike(g, rider.bike, {
      color: slotColor(slot),
      sprites: art.bike?.(slot),
    });
    g.globalAlpha = 1;
  }

  private names(frame: Frame, focus: Focus, unit: number) {
    const { g } = this;
    const { view, shot } = frame;
    const { slot, seen, window } = focus;
    for (const [other, ghost] of view.riders.entries()) {
      const name = shot.names?.[other];
      if (other === slot || !name || !seen(ghost.bike.x, ghost.bike.y))
        continue;
      const at = toScreen(window, ghost.bike.head.x, ghost.bike.head.y + 0.55);
      g.globalAlpha = 0.75;
      this.text(
        name,
        at.x,
        at.y - unit * 0.7,
        unit * 0.62,
        slotColor(other),
        "center",
      );
      g.globalAlpha = 1;
    }
  }

  private overlay(frame: Frame, focus: Focus, unit: number) {
    const { view, shot, seconds } = frame;
    const {
      slot,
      ready,
      window: { pane },
    } = focus;
    const { options } = this;
    const hud = options.hud === false ? undefined : paneHud(view, slot);
    if (!hud) return;
    const pad = unit * 0.9;
    let y = pane.y + pad;
    const left = pane.x + pad;
    const split = shot.follow.length > 1;
    if (split && shot.names?.[slot]) {
      this.text(shot.names[slot], left, y, unit * 0.8, slotColor(slot));
      y += unit * 1.5;
    }
    this.text(hud.clock, left, y, unit * 1.5, WHITE);
    y += unit * 2.3;
    this.text(
      `APPLES ${hud.apples}`,
      left,
      y,
      unit * 0.8,
      ready ? "#4dff7c" : GOLD,
    );
    y += unit * 1.5;
    if (hud.place) {
      this.text(hud.place, left, y, unit * 0.8, slotColor(slot));
      y += unit * 1.5;
    }
    if (hud.banner) {
      const big = hud.tone === "count" || hud.tone === "go";
      const size = Math.min(
        unit * (big ? 4 : 1.5),
        (pane.w * 0.9) / Math.max(1, hud.banner.length),
      );
      this.text(
        hud.banner,
        pane.x + pane.w / 2,
        pane.y + pane.h * 0.24,
        size,
        TONES[hud.tone],
        "center",
      );
    }
    if (hud.closing) {
      // Under the banner, big enough to read at a glance; it blinks in the last ten seconds.
      const blink = hud.urgent && Math.floor(seconds * 4) % 2 === 1;
      this.text(
        hud.closing,
        pane.x + pane.w / 2,
        pane.y + pane.h * 0.24 + unit * (hud.banner ? 2.4 : 0),
        Math.min(unit * 1.3, (pane.w * 0.9) / hud.closing.length),
        blink ? WHITE : hud.urgent ? PINK : GOLD,
        "center",
      );
    }
  }

  private drawPane(frame: Frame, pane: Pane, slot: number) {
    const { view, map, scale, seconds, art } = frame;
    const { g, effects } = this;
    const rider = view.riders[slot];
    if (!rider) return;
    const { window, unitsWide, unitsHigh } = paneWindow(
      frame,
      pane,
      rider,
      slot,
      this.follows,
    );
    const { camera, scale: zoom } = window;

    g.save();
    g.beginPath();
    g.rect(pane.x, pane.y, pane.w, pane.h);
    g.clip();
    drawTerrain(g, map, window, seconds, art, this.tile);

    // The world, y up.
    g.save();
    g.translate(pane.x + pane.w / 2, pane.y + pane.h / 2);
    g.scale(zoom, -zoom);
    g.translate(-camera.x, -camera.y);
    const halfW = unitsWide / 2 + 1,
      halfH = unitsHigh / 2 + 1;
    const seen = (x: number, y: number) =>
      Math.abs(x - camera.x) <= halfW && Math.abs(y - camera.y) <= halfH;
    const ready = rider.apples >= view.apples;
    const focus = { rider, slot, seen, ready, window };
    this.objects(frame, focus);
    this.bikes(frame, focus);
    effects.draw(g, slot);
    g.restore();

    // Words, in pixels.
    const unit = Math.max(8, Math.min(14, pane.w / scale / 52)) * scale;
    this.names(frame, focus, unit);
    this.overlay(frame, focus, unit);
    g.restore();
  }

  draw(canvas: SceneCanvas, time: Omit<Frame, "art">) {
    const { g, options } = this;
    const { shot, scale, view } = time;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = INK;
    g.fillRect(0, 0, canvas.width, canvas.height);
    const slots = shot.follow.filter((slot) => view.riders[slot]);
    const panes = paneGrid(slots.length || 1, canvas.width, canvas.height);
    const art = options.art?.() ?? {};
    const frame = { ...time, art };
    slots.forEach((slot, index) => {
      const pane = panes[index];
      if (pane) this.drawPane(frame, pane, slot);
    });
    if (shot.title) {
      const unit = Math.max(8, Math.min(13, canvas.width / scale / 60)) * scale;
      g.globalAlpha = 0.8;
      this.text(
        shot.title,
        canvas.width / 2,
        canvas.height - unit * 1.9,
        unit * 0.72,
        CYAN,
        "center",
      );
      g.globalAlpha = 1;
    }
  }
}
