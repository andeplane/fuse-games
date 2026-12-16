import Phaser from "phaser";
import type { WorldView } from "../../engine/view.js";
import { type ThemeDefinition } from "../themes.js";
import { arenaWall } from "../arena-wall.js";
import {
  obstacleArtwork,
  obstacleParts,
  obstacleTextureKey,
  paintMapGround,
  trackDecoration,
  TRACK_COLOURS,
  type MoverPose,
  type ObstaclePart,
} from "../arena-maps.js";
import { trackPose, wrapImages } from "../../engine/view-kit.js";

import { color, NO_GHOSTS, type Frame } from "./arena-frame.js";
import { gravityWells, gridLine } from "./arena-grid.js";
export class ArenaFloor {
  private floor: Phaser.GameObjects.Graphics;
  private scenery: Phaser.GameObjects.Image[] = [];
  private floorTexture: Phaser.Textures.CanvasTexture;
  private floorImage: Phaser.GameObjects.Image;
  private floorKey = "";
  private backgroundKey = "";
  constructor(private readonly scene: Phaser.Scene) {
    this.floorTexture = this.scene.textures.createCanvas("arena-floor", 1, 1)!;
    this.floorImage = this.scene.add
      .image(0, 0, "arena-floor")
      .setOrigin(0)
      .setDepth(-1);
    this.floor = this.scene.add.graphics().setDepth(0);
  }
  invalidate() {
    this.floorKey = "";
    this.backgroundKey = "";
  }
  /** Paints whatever `arenaWall()` chose for this theme; the choice itself lives there, once, where it is tested. */
  private drawWall(
    w: number,
    h: number,
    b: number,
    theme: ThemeDefinition,
  ): void {
    const rim = color(theme.palette.rim);
    // Graphics has no shadowBlur: a wide translucent stroke under a tight one stands in for the glow.
    this.floor.lineStyle(14, rim, 0.12).strokeRect(b, b, w - 2 * b, h - 2 * b);
    this.floor.lineStyle(4, rim, 0.9).strokeRect(b, b, w - 2 * b, h - 2 * b);
    const wall = arenaWall(w, h, b, theme);
    if (wall.kind === "smooth") {
      this.floor
        .lineStyle(wall.strokeWidth, color(theme.palette.wall), 0.9)
        .strokeRect(
          wall.rect.x,
          wall.rect.y,
          wall.rect.width,
          wall.rect.height,
        );
      return;
    }
    const face = color(theme.palette.wall);
    for (const brick of wall.bricks) {
      this.floor
        .fillStyle(0x211862)
        .fillRect(brick.x, brick.y, brick.width, brick.height);
      this.floor
        .fillStyle(face, 0.92)
        .fillRect(brick.x + 2, brick.y + 2, brick.width - 4, brick.height - 4);
      this.floor
        .fillStyle(0xb696ff, 0.65)
        .fillRect(brick.x + 3, brick.y + 3, brick.width - 6, 2);
      this.floor
        .fillStyle(0x19114e, 0.65)
        .fillRect(brick.x + 3, brick.y + brick.height - 5, brick.width - 6, 3);
      this.floor
        .fillStyle(0x241664, 0.45)
        .fillRect(
          brick.chip.x,
          brick.chip.y,
          brick.chip.width,
          brick.chip.height,
        );
    }
    this.floor.lineStyle(4, rim, 0.95);
    for (const [ax, ay, bx, by, cx, cy] of wall.brackets) {
      this.floor.beginPath();
      this.floor.moveTo(ax, ay);
      this.floor.lineTo(bx, by);
      this.floor.lineTo(cx, cy);
      this.floor.strokePath();
    }
    for (const stud of wall.studs) {
      this.floor
        .fillStyle(color(theme.palette.blast))
        .fillRect(stud.x, stud.y, wall.studSize, wall.studSize);
      this.floor
        .fillStyle(color(theme.palette.blastCore))
        .fillRect(stud.x + 2, stud.y + 2, 3, 3);
    }
  }
  /**
   * Standing scenery is static until a blast clears it, so its images share the floor invalidation pass rather than
   * being repositioned each frame, and stay below the trails on both backends.
   */
  private drawObstacles(
    obstacles: WorldView["obstacles"],
    map: WorldView["map"],
  ): void {
    let count = 0;
    for (const obstacle of obstacles) {
      const art = obstacleArtwork(obstacle, map);
      const key = art && obstacleTextureKey(art);
      if (!art || !key || !this.scene.textures.exists(key)) {
        // A failed download must never create an invisible collider.
        this.floor.fillStyle(0x9d876d);
        if (obstacle.kind === "rock")
          this.floor.fillCircle(obstacle.x, obstacle.y, obstacle.halfWidth);
        else
          this.floor.fillRect(
            obstacle.x - obstacle.halfWidth,
            obstacle.y - obstacle.halfHeight,
            obstacle.halfWidth * 2,
            obstacle.halfHeight * 2,
          );
        continue;
      }
      let image = this.scenery[count++];
      if (!image) {
        image = this.scene.add.image(0, 0, key).setDepth(0.5);
        this.scenery.push(image);
      }
      image
        .setTexture(key)
        .setPosition(obstacle.x, obstacle.y)
        .setOrigin(art.anchorX / art.pixelWidth, art.anchorY / art.pixelHeight)
        .setScale(art.unitsPerPixel)
        .setVisible(true);
    }
    for (const image of this.scenery.slice(count)) image.setVisible(false);
    while (this.scenery.length > count + 16) this.scenery.pop()!.destroy();
  }
  private paintParts(
    target: Phaser.GameObjects.Graphics,
    parts: readonly ObstaclePart[],
    dx: number,
    dy: number,
  ): void {
    for (const part of parts) {
      target.fillStyle(color(part.color), part.alpha ?? 1);
      if (part.shape === "ellipse")
        target.fillEllipse(
          part.x + dx,
          part.y + dy,
          part.radiusX * 2,
          part.radiusY * 2,
        );
      else if (part.shape === "triangle")
        target.fillTriangle(
          part.x1 + dx,
          part.y1 + dy,
          part.x2 + dx,
          part.y2 + dy,
          part.x3 + dx,
          part.y3 + dy,
        );
      else target.fillRect(part.x + dx, part.y + dy, part.width, part.height);
    }
  }
  /** The rails a map's trains run on: decoration in the floor pass, under the trains and everything else. */
  private drawTracks(tracks: WorldView["tracks"]): void {
    for (const track of tracks) {
      const { bed, sleepers, rails } = trackDecoration(track);
      this.floor.lineStyle(22, color(TRACK_COLOURS.bed), 0.55);
      for (const piece of bed)
        this.floor.lineBetween(piece.x1, piece.y1, piece.x2, piece.y2);
      this.floor.lineStyle(3, color(TRACK_COLOURS.sleeper), 0.9);
      for (const piece of sleepers)
        this.floor.lineBetween(piece.x1, piece.y1, piece.x2, piece.y2);
      this.floor.lineStyle(2, color(TRACK_COLOURS.rail), 0.95);
      for (const piece of rails)
        this.floor.lineBetween(piece.x1, piece.y1, piece.x2, piece.y2);
    }
  }
  /**
   * Scenery that moves is drawn where this frame's (interpolated) view puts it, every frame, with a ghost across any
   * open edge its footprint overhangs. A car's lights face the way its rails run; the lowest id of a train is its
   * locomotive and the highest its last car.
   */
  drawMovers(frame: Frame): void {
    const { s, g, w, h, open } = frame;
    const ends = new Map<number, { head: number; tail: number }>();
    for (const obstacle of s.obstacles) {
      if (obstacle.motion?.kind !== "rail") continue;
      const train = ends.get(obstacle.motion.train);
      if (!train)
        ends.set(obstacle.motion.train, {
          head: obstacle.id,
          tail: obstacle.id,
        });
      else {
        train.head = Math.min(train.head, obstacle.id);
        train.tail = Math.max(train.tail, obstacle.id);
      }
    }
    for (const obstacle of s.obstacles) {
      const motion = obstacle.motion;
      if (!motion) continue;
      let mover: MoverPose | undefined;
      if (motion.kind === "rail") {
        const track = s.tracks[motion.track];
        const pose = track ? trackPose(track, motion.along) : { dx: 1, dy: 0 };
        const forward = motion.speed < 0 ? -1 : 1;
        const train = ends.get(motion.train);
        mover = {
          dx: pose.dx * forward,
          dy: pose.dy * forward,
          head: train?.head === obstacle.id,
          tail: train?.tail === obstacle.id,
        };
      }
      const parts = obstacleParts(obstacle, s.map, mover);
      const ghosts = open
        ? wrapImages(
            { width: w, height: h },
            {
              minX: obstacle.x - obstacle.halfWidth,
              minY: obstacle.y - obstacle.halfHeight,
              maxX: obstacle.x + obstacle.halfWidth,
              maxY: obstacle.y + obstacle.halfHeight,
            },
          )
        : NO_GHOSTS;
      for (const { dx, dy } of ghosts) this.paintParts(g, parts, dx, dy);
    }
  }

  /** The backdrop texture: redrawn only when the board, the theme or the map changes. */
  drawBackground(frame: Frame): void {
    const { s, w, h, ground, backgroundKey } = frame;
    if (backgroundKey !== this.backgroundKey) {
      this.backgroundKey = backgroundKey;
      // A soft radial wash stays still as the boundary closes in.
      this.floorTexture.setSize(w, h);
      const ctx = this.floorTexture.context;
      const gradient = ctx.createRadialGradient(
        w / 2,
        h / 2,
        30,
        w / 2,
        h / 2,
        w * 0.7,
      );
      gradient.addColorStop(0, ground.floorCenter);
      gradient.addColorStop(1, ground.floorEdge);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      paintMapGround(ctx, s.map, w, h);
      this.floorTexture.refresh();
      // Upload resets filtering; preserve smooth backdrop scaling.
      this.floorTexture.setFilter(Phaser.Textures.FilterMode.LINEAR);
      this.floorImage.setDisplaySize(w, h);
    }
  }
  /** Everything static for a while, baked into one Graphics: grid (bent by black holes), wall or open rim, scenery, and the mask. */
  drawFloor(
    frame: Frame,
    maskShape: Phaser.GameObjects.Graphics | undefined,
  ): void {
    const { s, theme, matchId, w, h, b, ground, open, backgroundKey } = frame;
    // Scenery that moves is not baked here: `drawMovers` draws it every frame.
    const standing = s.obstacles.filter((obstacle) => !obstacle.motion);
    // Identity and place, not a count: rollback or a checkpoint can replace a standing set with one the same size.
    // The half extents are left out because they say nothing a piece's kind and id do not: the artwork drawn for it is
    // its catalog variant, which those two select, and `validObstacleDimensions` pins it to that variant's size.
    const sceneryKey = standing
      .map((o) => `${o.id},${o.kind},${o.x},${o.y}`)
      .join(";");
    const wells = gravityWells(s);
    const floorKey = `${backgroundKey}:${b}:${matchId}:${s.round}:${sceneryKey}:${wells.map((well) => `${Math.round(well.x)},${Math.round(well.y)},${Math.round(well.radius)},${well.pull}`).join(";")}`;
    if (floorKey !== this.floorKey) {
      this.floorKey = floorKey;
      // Boundary motion must not redraw/upload the full background texture each tick.
      this.floor.clear();
      // Only reveal the grid where gravity bends it; the resting floor has no grid.
      // Draw geometry: baking lines into a texture loses them on small boards.
      for (let x = 0; x <= w; x += ground.gridSize)
        gridLine(this.floor, wells, { x1: x, y1: 0, x2: x, y2: h });
      for (let y = 0; y <= h; y += ground.gridSize)
        gridLine(this.floor, wells, { x1: 0, y1: y, x2: w, y2: y });
      if (open) {
        // No wall to draw. A dashed rim marks where the board repeats, in place of one that would say "stop".
        this.floor.lineStyle(2, color(theme.palette.rim), 0.35);
        for (let x = 0; x < w; x += 28) {
          this.floor.lineBetween(x, 1, x + 14, 1);
          this.floor.lineBetween(x, h - 1, x + 14, h - 1);
        }
        for (let y = 0; y < h; y += 28) {
          this.floor.lineBetween(1, y, 1, y + 14);
          this.floor.lineBetween(w - 1, y, w - 1, y + 14);
        }
      } else {
        this.floor
          .fillStyle(0x00020c, 0.67)
          .fillRect(0, 0, w, b)
          .fillRect(0, h - b, w, b)
          .fillRect(0, b, b, h - 2 * b)
          .fillRect(w - b, b, b, h - 2 * b);
        this.drawWall(w, h, b, theme);
      }
      // After the boundary band: an obstacle the closing walls have reached is already gone from the state.
      this.drawTracks(s.tracks);
      this.drawObstacles(standing, s.map);
      maskShape
        ?.clear()
        .fillStyle(0xffffff)
        .fillRect(b, b, w - 2 * b, h - 2 * b);
    }
  }
}
