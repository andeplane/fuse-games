import Phaser from "phaser";
import { drawInkClouds } from "../ink-renderer.js";
import { EffectTransitions } from "./effects.js";
import { GunImpacts, gunImpactFrame } from "./gun-impacts.js";
import { TrailDebris } from "../trail-debris.js";
import { BeveledTrails } from "./beveled-trails.js";

import { loadArenaArt, makeArenaArt } from "./arena-art.js";
import { ArenaFloor } from "./arena-floor.js";
import { RiderLayer } from "./arena-riders.js";
import { ObjectLayer } from "./arena-objects.js";
import { TrailLayer } from "./arena-trails.js";
import {
  color,
  composeFrame,
  type Frame,
  type ArenaPicture,
} from "./arena-frame.js";
export class ArenaScene extends Phaser.Scene {
  rotated = false;
  private ground?: ArenaFloor;
  private readonly riders = new RiderLayer(this);
  private readonly objects = new ObjectLayer(this);
  private trails!: Phaser.GameObjects.Graphics;
  private trailTips!: Phaser.GameObjects.Graphics;
  private beveledTrails?: BeveledTrails;
  private dynamic!: Phaser.GameObjects.Graphics;
  private front!: Phaser.GameObjects.Graphics;
  private gunImpacts = new GunImpacts();
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private world!: Phaser.GameObjects.Layer;
  private maskShape?: Phaser.GameObjects.Graphics;
  private ink!: Phaser.Textures.CanvasTexture;
  private inkImage!: Phaser.GameObjects.Image;
  private images: Phaser.GameObjects.Image[] = [];
  private labels: Phaser.GameObjects.Text[] = [];
  private imageIndex = 0;
  private labelIndex = 0;
  private readonly trailLayer = new TrailLayer();
  get trailHistoryBuilds() {
    return this.trailLayer.trailHistoryBuilds;
  }
  get trailSegmentsBuilt() {
    return this.trailLayer.trailSegmentsBuilt;
  }
  private transitions = new EffectTransitions();
  private debris: TrailDebris;
  constructor(
    private readonly particleLimit: number,
    private readonly loaded: () => void,
    private readonly progressed: (loaded: number) => void = () => {},
  ) {
    super("arena");
    this.debris = new TrailDebris(Math.floor(particleLimit / 2));
  }
  /** Phaser reset clears its sets, but does not detach pending XHR callbacks. */
  cancelPreload(): void {
    const loader = this.load;
    if (!loader?.inflight) return;
    for (const file of loader.inflight) {
      file.resetXHR();
      if (file.xhrLoader) {
        file.xhrLoader.ontimeout = null;
        file.xhrLoader.abort();
      }
    }
    loader.reset();
  }
  preload(): void {
    // The arena's artwork is most of the first load, so its progress is what a waiting screen has to report. The
    // listener is the scene's own and goes with it; `cancelPreload` resets the loader under it.
    this.load.on(Phaser.Loader.Events.PROGRESS, this.progressed);
    loadArenaArt(this.load);
  }
  create(): void {
    makeArenaArt(this);
    this.ground = new ArenaFloor(this);
    this.trails = this.add.graphics().setDepth(1);
    this.trailTips = this.add.graphics().setDepth(1);
    this.dynamic = this.add.graphics().setDepth(2);
    this.front = this.add.graphics().setDepth(5);
    this.world = this.add
      .layer([this.trails, this.trailTips, this.dynamic, this.front])
      .setDepth(1);
    // Geometry masks are Canvas-only in Phaser 4. The WebGL context has no stencil buffer, so WebGL never clipped here.
    if (this.game.renderer.type === Phaser.CANVAS) {
      this.maskShape = this.make.graphics({ x: 0, y: 0 });
      this.world.setMask(this.maskShape.createGeometryMask());
    }
    if (this.game.renderer.type === Phaser.WEBGL) {
      this.beveledTrails = new BeveledTrails(this).setDepth(1);
      this.world.add(this.beveledTrails);
      this.trails.setVisible(false);
      this.trailTips.setVisible(false);
    }
    this.sparks = this.add
      .particles(0, 0, "spark", {
        emitting: false,
        lifespan: { min: 180, max: 650 },
        speed: { min: 100, max: 420 },
        scale: { start: 1.7, end: 0 },
        alpha: { start: 1, end: 0 },
        rotate: { min: 0, max: 90 },
        blendMode: "ADD",
        maxParticles: this.particleLimit + 1,
        maxAliveParticles: this.particleLimit,
      })
      .setDepth(4);
    this.world.add(this.sparks);
    // Phaser atLimit counts dead + alive; reserve below maxParticles while maxAlive is the hard rendering cap.
    this.sparks.reserve(this.particleLimit);
    this.ink = this.textures.createCanvas("ink-overlay", 1600, 900)!;
    this.inkImage = this.add
      .image(0, 0, "ink-overlay")
      .setOrigin(0)
      .setDepth(6)
      .setVisible(false);
    this.world.add(this.inkImage);
    this.loaded();
  }
  resetEffects(): void {
    this.transitions.reset();
    this.gunImpacts.reset();
    this.sparks?.killAll();
    this.trailLayer.reset();
    this.debris.reset();
  }
  invalidate(): void {
    this.trailLayer.reset();
    this.ground?.invalidate();
  }
  objectCount(): number {
    return (this.children?.length ?? 0) + (this.world?.length ?? 0);
  }
  particleCount(): number {
    return this.sparks?.getAliveParticleCount() ?? 0;
  }

  sprite(
    texture: string,
    x: number,
    y: number,
    size: number,
    rotation = 0,
    frame?: string,
  ): Phaser.GameObjects.Image {
    let image = this.images[this.imageIndex++];
    if (!image) {
      image = this.add.image(0, 0, "spark").setDepth(3);
      this.images.push(image);
      this.world.add(image);
    }
    const fallback = texture.replace(/^clean-neon:/, "neon-pixel:");
    const key = this.textures.exists(texture)
      ? texture
      : this.textures.exists(fallback)
        ? fallback
        : "spark";
    return image
      .setDepth(3)
      .setBlendMode(Phaser.BlendModes.NORMAL)
      .setVisible(true)
      .setTexture(key, frame)
      .setPosition(x, y)
      .setDisplaySize(size, size)
      .setRotation(rotation - (this.rotated ? Math.PI / 2 : 0))
      .setAlpha(1)
      .clearTint();
  }
  label(
    text: string,
    x: number,
    y: number,
    tint: string,
    size = 11,
    depth = 5,
  ): Phaser.GameObjects.Text {
    let label = this.labels[this.labelIndex++];
    if (!label) {
      label = this.add
        .text(0, 0, "", {
          fontFamily: "monospace",
          fontSize: size,
          fontStyle: "bold",
          stroke: "#020715",
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(7);
      this.labels.push(label);
      this.world.add(label);
    }
    if (label.text !== text) label.setText(text);
    const resolution = Math.max(
      1,
      Math.ceil(Math.max(this.cameras.main.zoomX, this.cameras.main.zoomY)),
    );
    if (label.style.resolution !== resolution) label.setResolution(resolution);
    label
      .setDepth(depth)
      .setVisible(true)
      .setPosition(x, y)
      .setRotation(this.rotated ? -Math.PI / 2 : 0)
      .setAlpha(1);
    if (label.style.color !== tint) label.setColor(tint);
    if (label.style.fontSize !== `${size}px`) label.setFontSize(size);
    return label;
  }
  /**
   * One frame. The order below is the z-order within each Graphics layer and is part of the look: floor, trails,
   * one-shot sparks, pickups, portals, bombs, black-hole cores, blasts, debris, riders, ink. Each step reads the view
   * and nothing else.
   */
  paint(picture: ArenaPicture): void {
    this.imageIndex = 0;
    this.labelIndex = 0;
    const frame = composeFrame(picture, this.dynamic, this.front);
    this.ground!.drawBackground(frame);
    this.ground!.drawFloor(frame, this.maskShape);
    this.trailLayer.draw(frame, {
      trails: this.trails,
      trailTips: this.trailTips,
      beveledTrails: this.beveledTrails,
    });
    this.ground!.drawMovers(frame);
    this.drawTransitions(frame);
    this.drawGunImpacts(frame);
    this.objects.draw(frame);
    this.drawDebris(frame);
    this.riders.draw(frame);
    this.drawInk(frame);
    while (this.images.length > this.imageIndex + 16)
      this.images.pop()!.destroy();
    while (this.labels.length > this.labelIndex + 8)
      this.labels.pop()!.destroy();
    for (let i = this.imageIndex; i < this.images.length; i++)
      this.images[i]!.setVisible(false);
    for (let i = this.labelIndex; i < this.labels.length; i++)
      this.labels[i]!.setVisible(false);
    this.world.depthSort();
  }

  /** One-shot cosmetics for what changed since the last frame: death sparks and scenery rubble. */
  private drawTransitions(frame: Frame): void {
    const { s, matchId, ground } = frame;
    const events = this.transitions.accept(s, matchId);
    for (const p of events.deaths) {
      this.sparks.setParticleTint(color(p.color));
      this.sparks.explode(12, p.x, p.y);
    }
    for (const piece of events.rubble) {
      this.sparks.setParticleTint(color(ground.dust));
      this.sparks.explode(10, piece.x, piece.y);
    }
  }
  /** Gun impacts: bursts at the endpoints the simulation already resolved, and the new ends of a cut trail. */
  private drawGunImpacts(frame: Frame): void {
    const { s, matchId, g, ghosts } = frame;
    for (const hit of this.gunImpacts.accept(s, matchId).active) {
      const burst = gunImpactFrame(hit, s.presentationTick ?? s.tick);
      const tint = color(hit.color);
      for (const fragment of burst.fragments)
        for (const { dx, dy } of ghosts(fragment.x, fragment.y, fragment.size))
          g.fillStyle(tint, burst.alpha).fillRect(
            fragment.x + dx - fragment.size / 2,
            fragment.y + dy - fragment.size / 2,
            fragment.size,
            fragment.size,
          );
      for (const end of hit.ends)
        g.fillStyle(0xffffff, burst.alpha ** 2).fillRect(
          end.x - 2,
          end.y - 2,
          4,
          4,
        );
      if (hit.kind === "lethal")
        for (const { dx, dy } of ghosts(hit.x, hit.y, 20))
          g.lineStyle(2, 0xffffff, burst.core).strokeCircle(
            hit.x + dx,
            hit.y + dy,
            5 + (1 - burst.core) * 15,
          );
    }
  }
  private drawDebris(frame: Frame): void {
    const { s, now, matchId, g } = frame;
    for (const piece of this.debris.update(s, now, matchId)) {
      const tint = color(piece.color);
      g.lineStyle(piece.width + 5, tint, piece.alpha * 0.16).lineBetween(
        piece.x1,
        piece.y1,
        piece.x2,
        piece.y2,
      );
      g.lineStyle(piece.width, tint, piece.alpha).lineBetween(
        piece.x1,
        piece.y1,
        piece.x2,
        piece.y2,
      );
      g.lineStyle(1, 0xffffff, piece.alpha * 0.65).lineBetween(
        piece.x1,
        piece.y1,
        piece.x2,
        piece.y2,
      );
    }
  }
  private drawInk(frame: Frame): void {
    const { s, w, h } = frame;
    const inked = s.players.some((p) => p.alive && p.inkUntilTick > s.tick);
    this.inkImage.setVisible(inked);
    if (inked) {
      if (this.ink.width !== w || this.ink.height !== h) this.ink.setSize(w, h);
      this.ink.context.clearRect(0, 0, w, h);
      drawInkClouds(this.ink.context, s, s.tick);
      this.ink.refresh();
    }
  }
}
