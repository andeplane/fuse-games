import Phaser from "phaser";

import {
  ASSETS,
  crops,
  downscale,
  type Crop,
  type AssetKey,
} from "./assets.js";

import type { WorldView } from "../engine/view.js";

import { WorldEffects } from "./world-effects.js";
import { createEchoes } from "./echoes.js";

import { createFrame, type Frame } from "./frame.js";
import { createLight, type Light } from "./light.js";
import { createNeon, type Neon } from "./neon.js";

import { frameCamera } from "./scene-camera.js";
import { animateShrine, type ShrineDressing } from "./shrine.js";
import {
  paintPickups,
  paintCombat,
  paintDebug,
  paintDust,
  paintControls,
} from "./arena-overlay.js";
import { addStoneLedges } from "./stone-ledges.js";
import { keeperPose, paintLocalHook, type KeeperPose } from "./keeper-pose.js";
import {
  paintLocal,
  paintPeers,
  reportKeepers,
  type Peer,
  type Sprites,
} from "./keeper-sprites.js";
import type { Playback } from "./scene.js";
export class Belfry extends Phaser.Scene {
  private peers = new Map<string, Peer>();
  private actor?: Phaser.GameObjects.Image;
  private echoes: Phaser.GameObjects.Image[] = [];
  private crest?: Phaser.GameObjects.Graphics;
  private hook?: Phaser.GameObjects.Image;
  private tether?: Phaser.GameObjects.Graphics;
  private effects?: Phaser.GameObjects.Graphics;
  private combat?: Phaser.GameObjects.Graphics;
  private frames: Crop[] = [];
  private runFrames: Crop[] = [];
  private runScale = 1;
  private actorScale = 1;
  private fog: Phaser.GameObjects.Image[] = [];
  private glows: Phaser.GameObjects.Image[] = [];
  private terrain?: Phaser.GameObjects.Container;
  private terrainMap?: WorldView["map"];
  private lanternCrop?: Crop;
  private shrineFrames: Crop[] = [];
  private background?: Phaser.GameObjects.Image;
  private ambient?: Phaser.GameObjects.Graphics;
  private shrineDressing: ShrineDressing[] = [];
  private crestSlot = -1;
  private ambientState = "";
  private phaseLabel = "";
  private powerLabels: Phaser.GameObjects.Text[] = [];
  private frame?: Frame;
  private light?: Light;
  private worldEffects?: WorldEffects;
  private neon?: Neon;
  private tint?: Phaser.GameObjects.Rectangle;
  private mist?: Phaser.GameObjects.Image;

  constructor(private readonly playback: Playback) {
    super("belfry");
  }
  preload(): void {
    this.load.on("loaderror", () =>
      this.playback.options.failed("One of the belfry images could not load."),
    );
    for (const [key, url] of Object.entries(ASSETS)) this.load.image(key, url);
  }
  create(): void {
    try {
      this.build();
      if (this.playback.options.externallyStepped) this.game.loop.stop();
      this.playback.built = true;
      this.playback.resizeViewport(this.game);
      if (!this.playback.awake) this.game.loop.sleep();
      this.playback.options.ready();
    } catch (error) {
      this.playback.options.failed(
        error instanceof Error
          ? error.message
          : "The belfry could not be drawn.",
      );
    }
  }
  /**
   * `drawn` gives the largest world-units-per-source-pixel any crop is shown
   * at; oversized sources are reduced once to that at the render scale.
   */
  private cut(
    key: AssetKey,
    cols = 1,
    rows = 1,
    divisions?: { x: readonly number[]; y: readonly number[] },
    drawn?: (rects: Crop[]) => number,
    minScale = this.playback.res,
  ): Crop[] {
    const source = this.textures.get(key).getSourceImage();
    if (!(source instanceof HTMLImageElement))
      throw new Error(`Cannot read ${key} artwork.`);
    let rects = crops(source, cols, rows, divisions);
    const scale = drawn
      ? drawn(rects) * Math.max(this.playback.res, minScale) * 1.3
      : 1;
    if (scale < 0.8) {
      const canvas = downscale(source, scale),
        k = canvas.width / source.width;
      this.textures.remove(key);
      this.textures.addCanvas(key, canvas);
      rects = rects.map((r) => ({
        ...r,
        x: r.x * k,
        y: r.y * k,
        width: r.width * k,
        height: r.height * k,
      }));
    }
    const texture = this.textures.get(key);
    rects.forEach((r, index) =>
      texture.add(String(index), 0, r.x, r.y, r.width, r.height),
    );
    return rects;
  }
  private glowTexture(key: string, color: string): void {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Cannot prepare atmospheric textures.");
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    this.textures.addCanvas(key, canvas);
  }
  private build(): void {
    this.cameras.main.setZoom(this.playback.res).centerOn(800, 450);
    this.background = this.add
      .image(800, 450, "background")
      .setDisplaySize(1600, 900)
      .setTint(0x9da9c9);
    this.tint = this.add.rectangle(800, 450, 1600, 900, 0x11172e, 0.19);
    this.light = createLight(this);
    this.glowTexture("mist", "rgba(149,157,196,0.32)");
    this.glowTexture("warm", "rgba(255,174,70,0.5)");
    this.mist = this.add
      .image(370, 140, "mist")
      .setDisplaySize(1000, 650)
      .setAlpha(0.28);
    for (let i = 0; i < 5; i++)
      this.fog.push(
        this.add
          .image(i * 390, 680 + (i % 2) * 120, "mist")
          .setDisplaySize(850, 310)
          .setAlpha(0.55),
      );
    this.cut("ledge", 1, 1, undefined, ([r]) =>
      Math.max(400 / r!.width, 92 / r!.height),
    );
    // The generated source uses unequal cells; preserve pixels and crop its actual packing.
    this.shrineFrames = this.cut(
      "shrine",
      2,
      2,
      { x: [0, 0.484375, 1], y: [0, 0.35, 1] },
      // Ledges at 64 units tall, banners 65, candles 40 wide.
      (r) =>
        Math.max(
          64.4 / r[0]!.height,
          64.4 / r[1]!.height,
          65 / r[2]!.height,
          40 / r[3]!.width,
        ),
      2, // shrineLedge composes stone at two backing pixels per unit
    );
    this.cut("hook", 1, 1, undefined, ([r]) => 30 / r!.width);
    this.lanternCrop = this.cut(
      "lantern",
      1,
      1,
      undefined,
      ([r]) => 38 / r!.height,
    )[0]!;
    this.ambient = this.add.graphics().setDepth(3);
    this.rebuildTerrain(this.playback.options.view?.());
    const tall = (r: Crop[]) => 80 / Math.max(...r.map((c) => c.height));
    this.frames = this.cut("actor", 3, 3, undefined, tall);
    this.actorScale = 76 / Math.max(...this.frames.map((r) => r.height));
    this.runFrames = this.cut("run", 4, 2, undefined, tall);
    this.runScale =
      (this.actorScale * this.frames[0]!.height) /
      Math.max(...this.runFrames.map((r) => r.height));
    this.echoes = createEchoes(this);
    this.tether = this.add.graphics().setDepth(10);
    this.combat = this.add.graphics().setDepth(9);
    this.crest = this.add.graphics().setDepth(11);
    this.actor = this.add.image(310, 810, "actor", "0").setDepth(12);
    this.hook = this.add
      .image(0, 0, "hook", "0")
      .setDisplaySize(30, 23)
      .setDepth(13)
      .setVisible(false);
    this.effects = this.add.graphics().setDepth(14);
    this.worldEffects = new WorldEffects(this, this.playback, this.peers);
    // Inked foreground framing, never a playable surface.
    this.frame = createFrame(this);
    this.scenery();
    this.paint();
  }
  /** The painted maps' backdrop, fog and frame; the neon grey box has its own. */
  private scenery(): void {
    const painted = this.terrainMap !== "spire";
    this.background?.setVisible(painted);
    this.tint?.setVisible(painted);
    this.mist?.setVisible(painted);
    this.frame?.setVisible(painted);
  }
  private rebuildTerrain(world?: WorldView): void {
    this.terrain?.destroy();
    this.terrain = this.add.container(0, 0).setName("terrain").setDepth(2);
    this.glows = [];
    this.shrineDressing = [];
    this.terrainMap = world?.map ?? "belfry";
    this.ambientState = "";
    const cathedral = this.terrainMap === "crossroads",
      neon = this.terrainMap === "spire";
    this.neon?.destroy();
    this.neon = neon ? createNeon(this, this.playback.res) : undefined;
    this.scenery();
    this.light?.setMap(this.terrainMap);
    this.background
      ?.setTexture(cathedral ? "cathedral" : "background")
      .setDisplaySize(1600, 900)
      .setTint(cathedral ? 0xe5e3ed : 0x9da9c9);
    // Neon Spire draws its own panels.
    if (!neon)
      addStoneLedges(
        {
          scene: this,
          terrain: this.terrain,
          shrineDressing: this.shrineDressing,
          glows: this.glows,
          shrineFrames: this.shrineFrames,
        },
        world,
        this.lanternCrop!,
        cathedral,
      );
    this.playback.host.dataset.map = this.terrainMap;
    this.playback.host.dataset.backdrop = this.background?.texture.key ?? "";
    this.playback.host.dataset.shrinePlatforms = String(
      this.terrain.list.filter(
        (child) =>
          child instanceof Phaser.GameObjects.Image &&
          child.name === "platform" &&
          child.texture.key.startsWith("shrine-"),
      ).length,
    );
    this.playback.host.dataset.shrineProps = String(
      this.terrain.list.filter((child) => child.name.startsWith("shrine-"))
        .length,
    );
    this.playback.host.dataset.terrainGroups = String(
      this.children.list.filter((child) => child.name === "terrain").length,
    );
    this.playback.host.dataset.terrain = JSON.stringify(
      neon
        ? (world?.platforms ?? [])
        : this.terrain.list
            .filter(
              (child): child is Phaser.GameObjects.Image =>
                child instanceof Phaser.GameObjects.Image &&
                child.name === "platform",
            )
            .map((sprite) => [
              sprite.x,
              sprite.y,
              sprite.displayWidth,
              sprite.displayHeight,
            ]),
    );
    this.playback.feedback.reset();
    this.resetPeerFeedback();
  }
  update(_time: number, delta: number): void {
    if (!this.playback.paused && !document.hidden)
      this.playback.elapsed += Math.min(delta, 50);
    this.paint();
  }
  teardown(): void {
    this.neon?.destroy();
    this.frame?.destroy();
    this.light?.destroy();
    this.worldEffects?.destroy();
  }
  resetPeerFeedback(): void {
    for (const peer of this.peers.values()) peer.feedback.reset();
    this.worldEffects?.reset();
  }

  private paintEnvironment(
    world: WorldView | undefined,
    { focused, pose, color }: KeeperPose,
  ) {
    const { atmosphere, elapsed, reduced, host } = this.playback;
    const ambientMotion = atmosphere && !reduced.matches;
    if (world && this.neon) {
      this.neon.update(world, elapsed, ambientMotion);
      host.dataset.zones = JSON.stringify(world.zones);
    }
    if (world) this.worldEffects?.juice.setBottom(world.size.height);
    frameCamera(
      {
        background: this.background,
        tint: this.tint,
        neon: this.neon,
        worldEffects: this.worldEffects,
        playback: this.playback,
        cameras: this.cameras,
      },
      world,
      world
        ? world.keepers
            .filter((k) => k.playing && k.connected && !k.body.respawn)
            .map((k) =>
              k.id === focused
                ? { x: pose.x, y: pose.feet - 30 }
                : { x: k.body.x, y: k.body.feet - 30 },
            )
        : [],
    );
    this.frame?.update(elapsed, ambientMotion);

    this.worldEffects?.paintLight(
      this.light,
      world,
      { pose, focused, color },
      ambientMotion,
    );
    this.paintAtmosphere(ambientMotion);
  }
  private paintAtmosphere(ambientMotion: boolean) {
    const { elapsed, host, atmosphere, reduced } = this.playback;
    const ambientTime = ambientMotion ? elapsed : 0;
    const ambientState = `${this.terrainMap}:${atmosphere}:${reduced.matches}`;
    if (ambientMotion || this.ambientState !== ambientState) {
      this.ambientState = ambientState;
      if (this.ambient)
        animateShrine(
          this.ambient,
          this.shrineDressing,
          elapsed,
          ambientMotion,
        );
      this.fog.forEach((fog, i) =>
        fog
          .setVisible(atmosphere && this.terrainMap !== "spire")
          .setX(i * 390 + Math.sin(ambientTime / 7000 + i) * 75),
      );
      this.glows.forEach((light, i) =>
        light.setAlpha(
          ambientMotion ? 0.56 + Math.sin(elapsed / 700 + i * 2) * 0.08 : 0.5,
        ),
      );
      host.dataset.environment = JSON.stringify({
        moving: ambientMotion,
        banners: this.shrineDressing.flatMap((part) =>
          part.banners.map((banner) => banner.rotation),
        ),
        candles: this.shrineDressing.flatMap((part) =>
          part.candles.map(({ glow }) => glow.alpha),
        ),
        fog: this.fog.map((fog) => fog.x),
        lights: this.glows.map((light) => light.alpha),
      });
    }
  }
  private reportFrame(
    world: WorldView | undefined,
    { motion, pose }: KeeperPose,
    actor: Phaser.GameObjects.Image,
  ) {
    const { host, options, feedback } = this.playback;
    if (pose.label !== this.phaseLabel) {
      this.phaseLabel = pose.label;
      options.phase(pose.label);
    }
    options.time(this.playback.elapsed);
    host.dataset.time = String(Math.floor(this.playback.elapsed));
    host.dataset.frame = String(pose.frame);
    host.dataset.atlas = actor.texture.key;
    host.dataset.rotation = String(actor.rotation);
    host.dataset.echoes = String(
      this.echoes.filter((echo) => echo.visible).length,
    );
    host.dataset.actorX = pose.x.toFixed(3);
    host.dataset.feet = pose.feet.toFixed(3);
    host.dataset.scaleY = pose.scaleY.toFixed(5);
    if (world) {
      host.dataset.motion = motion!.state;
      host.dataset.feedback = feedback
        .active()
        .map((b) => b.kind)
        .join(",");
      host.dataset.hook = world.hook.phase;
      host.dataset.tick = String(world.tick);
      host.dataset.deaths = String(world.deaths);
      host.dataset.grounded = String(world.grounded);
    }
  }

  private paint(): void {
    if (!this.actor || !this.hook || !this.tether || !this.effects) return;

    const { feedback, host, options, reduced } = this.playback;
    const world = options.view?.();
    if (world && world.map !== this.terrainMap) this.rebuildTerrain(world);
    if (world)
      for (const cue of feedback.update(world, this.playback.elapsed))
        if (!document.hidden) options.cue?.(cue);

    const current = keeperPose(world, this.playback);
    const sprites: Sprites = {
      frames: this.frames,
      runFrames: this.runFrames,
      actorScale: this.actorScale,
      runScale: this.runScale,
      crestSlot: this.crestSlot,
      crest: this.crest,
      echoes: this.echoes,
      juice: this.worldEffects?.juice,
      peers: this.peers,
      effects: this.effects,
    };
    paintLocal(sprites, this.actor, world, current, this.playback);
    this.crestSlot = sprites.crestSlot;
    // Hand-drawn line boil at about 12 fps; still under reduced motion.
    const inkFrame = reduced.matches
      ? 0
      : 1 + Math.floor(this.playback.elapsed / 83);

    paintLocalHook(this.tether, this.hook, world, current, inkFrame);
    this.effects.clear();
    if (world) {
      paintPeers(
        sprites,
        this,
        world,
        current.focused,
        inkFrame,
        this.playback,
      );
      this.worldEffects?.paint(world, current);
      reportKeepers(host, world, this.peers);
    }
    paintPickups(this, this.powerLabels, this.combat, world, this.playback);
    if (world) {
      if (this.combat) paintCombat(this.combat, world, this.playback);
      paintControls(this.effects, world, this.playback);
      if (options.debug?.()) paintDebug(this.effects, world);
    }
    paintDust(this.effects, current.pose, this.terrainMap, this.playback);
    this.paintEnvironment(world, current);
    this.reportFrame(world, current, this.actor);
  }
}
