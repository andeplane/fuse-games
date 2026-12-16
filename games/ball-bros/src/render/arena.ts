import Phaser from "phaser";
import type { BallView, Impact } from "../engine/view.js";
import { ARENA_SIZE, arenaCamera } from "./present.js";
import { AVATAR_ATLAS } from "fuse-ui/assets";

import {
  drawCourt,
  drawBase,
  drawPickup,
  drawBall,
  drawSparks,
  type Spark,
} from "./layers.js";
export interface ArenaRenderer {
  ready: Promise<void>;
  paint(view: BallView, now: number): void;
  impact(event: Impact, now: number): void;
  destroy(): void;
}

function drawSurroundings(
  surroundings: Phaser.GameObjects.Graphics,
  bounds: ReturnType<typeof arenaCamera>,
) {
  // The arena sits on a large station floor. Its panel seams and lighting
  // continue past the viewport edges; only the octagon participates in play.
  const left = Math.floor((500 - bounds.width / 2) / 120) * 120;
  const top = Math.floor((500 - bounds.height / 2) / 120) * 120;
  for (let y = top; y < 500 + bounds.height / 2; y += 120) {
    for (let x = left; x < 500 + bounds.width / 2; x += 120) {
      const lit = (x / 120 + y / 120) % 4 === 0;
      surroundings.fillStyle(lit ? 0x102239 : 0x0e1b2f);
      surroundings.fillRect(x + 2, y + 2, 116, 116);
      surroundings.lineStyle(2, 0x20394d, 0.6);
      surroundings.strokeRect(x + 7, y + 7, 106, 106);
      surroundings.fillStyle(lit ? 0x4b9eaa : 0x294155, 0.75);
      surroundings.fillRect(x + 17, y + 17, 20, 3);
      surroundings.fillRect(x + 17, y + 25, 12, 3);
    }
  }
  surroundings.lineStyle(6, 0x345c71, 0.8);
  surroundings.strokeCircle(500, 500, 575);
  surroundings.lineStyle(2, 0x5ab6c5, 0.5);
  surroundings.strokeCircle(500, 500, 604);
}
function loadPortraits(
  scene: Phaser.Scene,
  {
    portraits,
    destroyed,
    baseUrl,
  }: {
    portraits: Phaser.GameObjects.Image[];
    destroyed: () => boolean;
    baseUrl: string;
  },
) {
  // Portraits are optional: neither a slow CDN nor a missing sheet delays play.
  scene.load.once("complete", () => {
    if (destroyed() || !scene.textures.exists("heads")) return;
    const texture = scene.textures.get("heads"),
      source = texture.getSourceImage();
    const w = source.width / AVATAR_ATLAS.columns,
      h = source.height / AVATAR_ATLAS.rows;
    AVATAR_ATLAS.frames.forEach((id, i) =>
      texture.add(id, 0, (i % 5) * w, Math.floor(i / 5) * h, w, h),
    );
    for (let i = 0; i < 5; i++)
      portraits.push(
        scene.add
          .image(0, 0, "heads", "robot")
          .setDisplaySize(32, 32)
          .setVisible(false),
      );
  });
  scene.load.image("heads", baseUrl + AVATAR_ATLAS.url.slice(1));
  scene.load.start();
}
function createViewport(parent: HTMLElement, game: Phaser.Game) {
  let expanded = false;
  return (
    camera: Phaser.Cameras.Scene2D.Camera,
    surroundings: Phaser.GameObjects.Graphics,
  ) => {
    const full = parent.closest(".fui-play-stage") !== null;
    const width = full ? parent.clientWidth : ARENA_SIZE;
    const height = full ? parent.clientHeight : ARENA_SIZE;
    if (!width || !height) return;
    if (
      full === expanded &&
      width === game.scale.width &&
      height === game.scale.height
    )
      return;
    expanded = full;
    game.scale.resize(width, height);
    const bounds = arenaCamera(width, height);
    camera.setZoom(bounds.zoom).centerOn(500, 500);
    surroundings.clear();
    if (!full) return;

    drawSurroundings(surroundings, bounds);
  };
}
function createEffects() {
  let scope = "",
    lastTick = -1;
  const trails = new Map<number, { x: number; y: number }[]>();
  let sparks: Spark[] = [];
  return {
    impact(e: Impact, now: number) {
      if (e.kind !== "wall" && e.kind !== "launch")
        sparks.push({
          x: e.x,
          y: e.y,
          born: now,
          slot: e.slot,
          core: e.kind === "core" || e.kind === "bomb" || e.kind === "pickup",
        });
      sparks = sparks.slice(-60);
    },
    draw(v: BallView, frame: Parameters<typeof drawCourt>[0]) {
      if (scope !== v.matchId || v.tick < lastTick || v.tick - lastTick > 5) {
        trails.clear();
        sparks = [];
      }
      scope = v.matchId;
      lastTick = v.tick;
      const { s } = frame;
      drawCourt(frame);
      for (const base of s.bases) drawBase(frame, base);
      for (const [index, pickup] of s.pickups.entries())
        drawPickup(frame, pickup, index);
      for (const ball of s.balls) drawBall(frame, ball, trails);
      sparks = drawSparks(frame, sparks);
    },
  };
}
/** Phaser has no simulation, timers, input or audio; the app supplies one presentation clock. */
export function createRenderer(
  parent: HTMLElement,
  baseUrl = "/",
): ArenaRenderer {
  let graphics: Phaser.GameObjects.Graphics;
  let surroundings: Phaser.GameObjects.Graphics;
  let camera: Phaser.Cameras.Scene2D.Camera;
  const portraits: Phaser.GameObjects.Image[] = [],
    labels: Phaser.GameObjects.Text[] = [];
  let booted = false,
    destroyed = false;
  const effects = createEffects();
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const ready = new Promise<void>((r, fail) => {
    resolve = r;
    reject = fail;
  });
  const deadline = setTimeout(
    () => reject(new Error("Arena loading timed out")),
    15000,
  );
  class ArenaScene extends Phaser.Scene {
    create(): void {
      if (destroyed) return;
      clearTimeout(deadline);
      surroundings = this.add.graphics();
      graphics = this.add.graphics();
      camera = this.cameras.main;
      loadPortraits(this, { portraits, destroyed: () => destroyed, baseUrl });
      for (let i = 0; i < 3; i++)
        labels.push(
          this.add
            .text(0, 0, "", {
              fontFamily: "monospace",
              fontSize: "12px",
              fontStyle: "bold",
              color: "#ffffff",
              backgroundColor: "#081525",
            })
            .setOrigin(0.5)
            .setVisible(false),
        );
      booted = true;
      game.loop.stop();
      resolve();
    }
  }
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    width: ARENA_SIZE,
    height: ARENA_SIZE,
    backgroundColor: "#080e20",
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scene: ArenaScene,
    render: { antialias: true },
    fps: { target: 60, smoothStep: false },
  });
  let last = 0;
  const resize = createViewport(parent, game);
  return {
    ready,
    impact: effects.impact,
    paint(v, now) {
      if (!booted || destroyed || !v.arena) return;
      resize(camera, surroundings);
      const s = v.arena,
        r = v.rules,
        g = graphics;
      g.clear();
      portraits.forEach((p) => p.setVisible(false));
      labels.forEach((p) => p.setVisible(false));
      const frame = { s, r, g, now, portraits, labels };
      effects.draw(v, frame);
      if (game.loop.running) game.loop.stop();
      game.step(now, last ? Math.min(50, Math.max(0, now - last)) : 16.667);
      last = now;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(deadline);
      game.destroy(true);
      if (booted) game.step(0, 0);
    },
  };
}
