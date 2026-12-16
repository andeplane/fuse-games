import Phaser from "phaser";
import { registerPhaserPlaytestCapture } from "fuse-ui/playtest-renderer";
import {
  CHUNK,
  UNIT,
  type WorldView,
  type Vector,
  type Fact,
} from "../engine/view.js";
import { paintWater, paintShots, paintBlast } from "./effects.js";
import {
  constrainCamera,
  edgeMarker,
  fitScale,
  type Camera,
  type Viewport,
} from "./camera.js";
import {
  GUTTER,
  TEXELS,
  TILE_SIZE,
  paintTerrain,
  terrainKey,
} from "./terrain-art.js";
import { COLORS, createSprites } from "./sprites.js";

interface Tile {
  image: Phaser.GameObjects.Image;
  texture: Phaser.Textures.CanvasTexture;
  key: number | null;
}
interface ActorView {
  view: WorldView;
  frame: ArenaFrame;
  camera: Camera;
  cssViewport: Viewport;
  pixelRatio: number;
  live: Set<string>;
}
export interface ArenaFrame {
  world: WorldView;
  camera: Camera;
  aim?: Vector;
  shared?: boolean;
}
export interface Arena {
  ready: Promise<void>;
  paint(frame: ArenaFrame, now: number): boolean;
  emit(fact: Fact, scope: string, now: number): void;
  destroy(): void;
}

/** Phaser only presents externally supplied views. No physics or game clock lives here. */
export function createArena(
  canvas: HTMLCanvasElement,
  assetRoot: string,
  reducedMotion = false,
): Arena {
  let resolve!: () => void, reject!: (error: Error) => void;
  const ready = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  let booted = false,
    destroyed = false,
    lost = false,
    previousTime = 0;
  const scene = new BirdsScene(
    assetRoot,
    () => {
      game.loop.stop();
      booted = true;
      resolve();
    },
    reject,
    reducedMotion,
  );
  const game = new Phaser.Game({
    type: canvas.getContext("webgl", { alpha: false, antialias: true })
      ? Phaser.WEBGL
      : Phaser.CANVAS,
    canvas,
    width: Math.max(1, canvas.clientWidth),
    height: Math.max(1, canvas.clientHeight),
    backgroundColor: "#030b1d",
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: {
      antialias: true,
      roundPixels: false,
      powerPreference: "high-performance",
    },
    scene,
  });
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    scene.invalidate();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  const stopCapture = registerPhaserPlaytestCapture(canvas.ownerDocument, game);
  return {
    ready,
    emit(fact, scope, now) {
      if (booted && !destroyed && !lost) scene.emit(fact, scope, now);
    },
    paint(frame, now) {
      if (!booted || destroyed || lost) return false;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio)),
        height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (game.scale.width !== width || game.scale.height !== height)
        game.scale.resize(width, height);
      if (!scene.paint(frame, now, ratio, !!canvas.closest(".fui-play-stage")))
        return false;
      game.step(now, Math.max(0, Math.min(50, now - previousTime)));
      previousTime = now;
      return true;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopCapture();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      game.destroy(false);
      if (game.scene.isBooted) game.step(0, 0);
    },
  };
}

class BirdsScene extends Phaser.Scene {
  private tiles: Tile[] = [];
  private entities = new Map<string, Phaser.GameObjects.Image>();
  private names = new Map<string, Phaser.GameObjects.Text>();
  private sky!: Phaser.GameObjects.Image;
  private effects!: Phaser.GameObjects.Graphics;
  private mask!: CanvasRenderingContext2D;
  private worldId = "";
  private bursts: { fact: Fact; scope: string; at: number }[] = [];
  private floating: Phaser.GameObjects.Text[] = [];
  constructor(
    private root: string,
    private started: () => void,
    private failed: (error: Error) => void,
    private reducedMotion: boolean,
  ) {
    super("fuse-birds");
  }
  preload(): void {
    this.load.image("birds-rock", `${this.root}/neon-rock.png`);
    this.load.image("birds-sky", `${this.root}/neon-sky.png`);
    this.load.on("loaderror", () =>
      this.failed(
        new Error(
          "Neon burrow artwork failed to load. Retry to load the game.",
        ),
      ),
    );
  }
  create(): void {
    this.sky = this.add
      .image(768, 384, "birds-sky")
      .setDisplaySize(1536, 864)
      .setDepth(-2);
    const mask = document.createElement("canvas");
    mask.width = mask.height = TILE_SIZE;
    this.mask = mask.getContext("2d")!;
    this.effects = this.add.graphics().setDepth(10);
    createSprites(this.textures);
    this.started();
  }
  invalidate(): void {
    for (const tile of this.tiles) tile.key = null;
  }
  emit(fact: Fact, scope: string, at: number): void {
    if (
      fact.x === undefined ||
      fact.y === undefined ||
      !["blast", "damage", "pickup", "split"].includes(fact.type)
    )
      return;
    this.bursts.push({ fact: { ...fact }, scope, at });
    if (this.bursts.length > 48) this.bursts.shift();
  }
  paint(
    frame: ArenaFrame,
    now: number,
    pixelRatio = 1,
    fullscreen = false,
  ): boolean {
    const { world: view } = frame,
      viewport = { width: this.scale.width, height: this.scale.height };
    const cssViewport = {
      width: viewport.width / pixelRatio,
      height: viewport.height / pixelRatio,
    };
    const camera = constrainCamera(frame.camera, view, viewport, frame.shared);
    const zoom = fitScale(view, viewport) * camera.zoom;
    this.cameras.main.setZoom(zoom).centerOn(camera.x, camera.y);
    // Keep the overview's complete battlefield and extend its sky and sea
    // through the extra view around the map on a full-screen phone.
    const left = fullscreen
      ? Math.min(0, camera.x - viewport.width / (2 * zoom))
      : 0;
    const right = fullscreen
      ? Math.max(view.width, camera.x + viewport.width / (2 * zoom))
      : view.width;
    const top = fullscreen ? camera.y - viewport.height / (2 * zoom) : 0;
    const bottom = fullscreen
      ? Math.max(view.height, camera.y + viewport.height / (2 * zoom))
      : view.height;
    const skyScale = fullscreen
      ? Math.max(
          1,
          (768 - left) / 768,
          (right - 768) / 768,
          (384 - top) / 432,
          (bottom - 384) / 432,
        )
      : 1;
    this.sky.setDisplaySize(1536 * skyScale, 864 * skyScale);
    const worldId = `${view.id}:${view.round}`;
    if (this.worldId !== worldId) {
      this.invalidate();
      this.worldId = worldId;
    }
    // Retain the last complete frame until its replacement terrain is ready. Yielding
    // between bounded batches lets room clocks and snapshot delivery keep progressing.
    if (!this.uploadTerrain(view)) return false;
    paintWater(this.effects, view, this.reducedMotion ? 0 : now, {
      left,
      right,
      bottom,
    });
    const actors = {
      view,
      frame,
      camera,
      cssViewport,
      pixelRatio,
      live: new Set<string>(),
    };
    this.paintBirds(actors);
    this.paintCrates(actors);
    this.removeInactive(actors.live);
    paintShots(this.effects, frame, view);
    this.paintBursts(worldId, now);
    return true;
  }

  private uploadTerrain(view: WorldView) {
    const cols = Math.ceil(view.width / CHUNK),
      rows = Math.ceil(view.height / CHUNK);
    const rock = this.textures
      .get("birds-rock")
      .getSourceImage() as HTMLImageElement;
    let uploads = 0,
      complete = true;
    for (let cy = 0; cy < rows; cy++)
      for (let cx = 0; cx < cols; cx++) {
        const index = cy * cols + cx;
        let tile = this.tiles[index];
        if (!tile) {
          const texture = this.textures.createCanvas(
            `birds-terrain-${index}`,
            TILE_SIZE,
            TILE_SIZE,
          )!;
          const image = this.add
            .image(cx * CHUNK - GUTTER, cy * CHUNK - GUTTER, texture.key)
            .setOrigin(0)
            .setScale(1 / TEXELS)
            .setCrop(
              GUTTER * TEXELS,
              GUTTER * TEXELS,
              CHUNK * TEXELS,
              CHUNK * TEXELS,
            );
          this.tiles[index] = tile = { texture, image, key: null };
        }
        const key = terrainKey(view, cx, cy);
        if (tile.key !== key) {
          if (uploads >= 4) {
            complete = false;
            continue;
          }
          paintTerrain(tile.texture.context, this.mask, rock, view, cx, cy);
          tile.texture.refresh();
          tile.key = key;
          uploads++;
        }
      }
    return complete;
  }

  private paintBirds({
    view,
    live,
    frame,
    camera,
    cssViewport,
    pixelRatio,
  }: ActorView) {
    const g = this.effects;
    for (const bird of view.players) {
      if (bird.hp <= 0) continue;
      const key = `bird:${bird.id}`;
      live.add(key);
      let image = this.entities.get(key);
      if (!image) {
        image = this.add
          .image(0, 0, `bird-${bird.slot}`)
          .setDepth(8)
          .setDisplaySize(16, 16);
        this.entities.set(key, image);
      }
      const x = bird.x / UNIT,
        y = bird.y / UNIT;
      image
        .setTexture(`bird-${bird.slot}`)
        .setPosition(x, y - 1)
        .setFlipX(x > view.width / 2);
      if (bird.id === view.players[view.active]?.id) {
        g.lineStyle(0.8, 0xaffff4, 0.7).strokeEllipse(x, y + 7, 20, 4);
      }
      let name = this.names.get(key);
      if (!name) {
        name = this.add
          .text(0, 0, "", {
            fontFamily: "monospace",
            fontSize: "10px",
            color: COLORS[bird.slot],
            backgroundColor: "#061427cc",
            padding: { x: 3, y: 2 },
          })
          .setOrigin(0.5, 1)
          .setDepth(12);
        this.names.set(key, name);
      }
      const marker = frame.shared
        ? undefined
        : edgeMarker({ x, y }, camera, view, cssViewport);
      name
        .setColor(COLORS[bird.slot]!)
        .setText(
          `${marker ? `${marker.arrow} ${bird.name.slice(0, 12)}` : bird.name} · ${bird.hp}`,
        )
        .setPosition(marker?.x ?? x, marker?.y ?? y - 13)
        .setScale(
          marker
            ? pixelRatio / this.cameras.main.zoom
            : Math.max(0.5, 1 / camera.zoom),
        );
      g.fillStyle(0x061224).fillRect(x - 7, y - 11, 14, 1.5);
      g.fillStyle(
        Phaser.Display.Color.HexStringToColor(COLORS[bird.slot]!).color,
      ).fillRect(x - 7, y - 11, (14 * bird.hp) / 100, 1.5);
    }
  }

  private paintCrates({
    view,
    live,
    frame,
    camera,
    cssViewport,
    pixelRatio,
  }: ActorView) {
    const g = this.effects;
    for (const crate of view.crates) {
      const key = `crate:${crate.id}`;
      live.add(key);
      let image = this.entities.get(key);
      if (!image) {
        image = this.add
          .image(0, 0, "bird-crate")
          .setDepth(8)
          .setDisplaySize(15, 15);
        this.entities.set(key, image);
      }
      const x = crate.x / UNIT,
        y = crate.y / UNIT;
      image.setPosition(x, y);
      const marker = frame.shared
        ? undefined
        : edgeMarker({ x, y }, camera, view, cssViewport);
      let label = this.names.get(key);
      if (marker && !label) {
        label = this.add
          .text(0, 0, "", {
            fontFamily: "monospace",
            fontSize: "10px",
            color: "#a7fff8",
            backgroundColor: "#061427cc",
            padding: { x: 3, y: 2 },
          })
          .setOrigin(0.5, 1)
          .setDepth(12);
        this.names.set(key, label);
      }
      label?.setVisible(!!marker);
      if (marker)
        label!
          .setText(`${marker.arrow} AMMO`)
          .setPosition(marker.x, marker.y)
          .setScale(pixelRatio / this.cameras.main.zoom);
      if (!crate.grounded) {
        g.lineStyle(0.5, 0xb1e9e5, 0.8)
          .lineBetween(x - 10, y - 23, x - 5, y - 6)
          .lineBetween(x + 10, y - 23, x + 5, y - 6);
        g.fillStyle(0x78e8dd, 0.9)
          .slice(x, y - 23, 11, Math.PI, Math.PI * 2, false)
          .fillPath();
      }
    }
  }

  private removeInactive(live: Set<string>) {
    for (const [key, image] of this.entities)
      if (!live.has(key)) {
        image.destroy();
        this.entities.delete(key);
        this.names.get(key)?.destroy();
        this.names.delete(key);
      }
  }

  private floatingText(labels: number) {
    let text = this.floating[labels];
    if (!text) {
      text = this.add
        .text(0, 0, "", {
          fontFamily: "monospace",
          fontSize: "11px",
          color: "#fff7cd",
          stroke: "#071126",
          strokeThickness: 3,
        })
        .setDepth(14)
        .setOrigin(0.5);
      this.floating[labels] = text;
    }
    return text;
  }
  private paintBursts(worldId: string, now: number) {
    const g = this.effects;
    this.bursts = this.bursts.filter(
      (b) => b.scope === worldId && now - b.at < 850,
    );
    let labels = 0;
    for (const { fact, at } of this.bursts) {
      const age = Math.max(0, (now - at) / 850);
      if (fact.type === "damage" || fact.type === "pickup") {
        const x = fact.x!,
          y = fact.y!,
          fade = 1 - age;
        this.floatingText(labels)
          .setVisible(true)
          .setText(
            fact.type === "damage"
              ? `−${fact.amount}`
              : fact.amount
                ? "+1 SCATTER"
                : "AMMO FULL",
          )
          .setPosition(x, y - 18 - (this.reducedMotion ? 0 : age * 22))
          .setAlpha(fade);
        labels++;
      } else {
        paintBlast(g, fact, age, this.reducedMotion);
      }
    }
    for (let i = labels; i < this.floating.length; i++)
      this.floating[i]!.setVisible(false);
  }
}
