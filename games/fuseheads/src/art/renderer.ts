import { simulationTileAt, type World } from "../game/simulation.js";
import {
  COLUMNS,
  FLOOR_ROW,
  TILE_HEIGHT,
  TILE_WIDTH,
  getLevel,
} from "../levels/index.js";
import { atlasUrl, backgroundUrl, spriteFrame } from "./atlas.js";

import { drawActors, type Sprite } from "./actors.js";

const specialTiles: Readonly<Record<number, number>> = {
  2: 2900,
  4: 2901,
  5: 2902,
  6: 2903,
  7: 2904,
  8: 2905,
  9: 2906,
  24: 2814,
  25: 2815,
  26: 2816,
};
const BOARD_WIDTH = 640;
const BOARD_HEIGHT = 480;
const PLAY_HEIGHT = FLOOR_ROW * TILE_HEIGHT;

type Level = ReturnType<typeof getLevel>;

function drawBackground(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  background: HTMLImageElement,
  expand: boolean,
  mirroredScenery: (background: HTMLImageElement) => CanvasPattern | null,
) {
  const ratio = Math.min(
    2,
    canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1,
  );
  const width = expand
    ? Math.max(1, Math.round(canvas.clientWidth * ratio))
    : BOARD_WIDTH;
  const height = expand
    ? Math.max(1, Math.round(canvas.clientHeight * ratio))
    : BOARD_HEIGHT;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  ctx.imageSmoothingEnabled = false;
  const scale = Math.min(width / BOARD_WIDTH, height / BOARD_HEIGHT);
  const x = (width - BOARD_WIDTH * scale) / 2;
  const y = (height - BOARD_HEIGHT * scale) / 2;
  ctx.setTransform(scale, 0, 0, scale, x, y);
  if (expand) {
    // Continue the artwork at the same scale across each edge. Only the central board has a HUD and actors.
    ctx.fillStyle = mirroredScenery(background) ?? "#171520";
    ctx.fillRect(-x / scale, -y / scale, width / scale, height / scale);
    ctx.fillStyle = "rgb(5 9 17 / 48%)";
    ctx.fillRect(-x / scale, -y / scale, width / scale, height / scale);
  }
  ctx.drawImage(background, 0, 0);
}

function drawTiles(
  ctx: CanvasRenderingContext2D,
  panels: HTMLImageElement,
  world: World,
  level: Level,
  sprite: Sprite,
) {
  for (let cell = 0; cell < FLOOR_ROW * COLUMNS; cell++) {
    const column = cell % COLUMNS,
      row = Math.floor(cell / COLUMNS);
    const tile = simulationTileAt(world, level, column, row);
    if (tile === 0 || tile === 1 || tile === 51 || tile === 10) continue;
    const bump = world.bumps.find(
      (b) =>
        b.row === row &&
        (b.column === column || (tile === 50 && b.column === column + 1)),
    );
    const lift = bump
      ? Math.round(Math.sin(((bump.until - world.tick) * Math.PI) / 8) * 6)
      : 0;
    const x = column * TILE_WIDTH,
      y = row * TILE_HEIGHT - lift;
    if (tile === 50) {
      if (world.tnt > 0 && level.tiles[cell] === 50)
        ctx.drawImage(panels, (3 - world.tnt) * 64, 48, 64, 32, x, y, 64, 32);
    } else {
      // The editor marks gem-bearing tiles. In play their contents stay hidden until a bonk.
      sprite(specialTiles[tile] ?? level.platformId, x, y);
    }
  }
}

function createScenery(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
) {
  let scenerySource: HTMLImageElement | undefined;
  let scenery: CanvasPattern | null = null;

  return function mirroredScenery(background: HTMLImageElement) {
    if (scenerySource === background) return scenery;
    scenerySource = background;
    const tile = canvas.ownerDocument.createElement("canvas");
    tile.width = BOARD_WIDTH * 2;
    tile.height = PLAY_HEIGHT * 2;
    const paint = tile.getContext("2d")!;
    for (const x of [1, -1])
      for (const y of [1, -1]) {
        paint.setTransform(
          x,
          0,
          0,
          y,
          x === 1 ? 0 : tile.width,
          y === 1 ? 0 : tile.height,
        );
        paint.drawImage(
          background,
          0,
          0,
          BOARD_WIDTH,
          PLAY_HEIGHT,
          0,
          0,
          BOARD_WIDTH,
          PLAY_HEIGHT,
        );
      }
    scenery = ctx.createPattern(tile, "repeat");
    return scenery;
  };
}

function drawScore(
  ctx: CanvasRenderingContext2D,
  panels: HTMLImageElement,
  world: World,
) {
  function numberPanel(
    value: number,
    size: 16 | 32,
    right: number,
    y: number,
    places: number,
  ) {
    const digits = String(value).slice(-places);
    const left = right - digits.length * size;
    for (let i = 0; i < digits.length; i++) {
      ctx.drawImage(
        panels,
        Number(digits[i]) * size,
        size === 16 ? 32 : 0,
        size,
        size,
        left + i * size,
        y,
        size,
        size,
      );
    }
  }

  for (const slot of [0, 1]) {
    const player = world.players.find((p) => p.slot === slot);
    const left = slot === 0;
    numberPanel(player?.score ?? 0, 16, left ? 240 : 512, 432, 7);
    numberPanel(
      Math.max(0, (player?.lives ?? 0) - 1),
      16,
      left ? 160 : 512,
      450,
      2,
    );
  }
  numberPanel(world.levelIndex + 1, 32, 368, 432, 3);
}

/** The one presentation clock is the current authoritative/predicted world tick. */
export function createArena(canvas: HTMLCanvasElement): {
  draw(world: World, fullScreen?: boolean): void;
} {
  canvas.width = BOARD_WIDTH;
  canvas.height = BOARD_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Fuseheads requires a 2D canvas");
  const ctx = context;
  ctx.imageSmoothingEnabled = false;
  const images = new Map<string, HTMLImageElement>();
  let current: World | undefined;
  let fullScreen = false;
  const mirroredScenery = createScenery(canvas, ctx);
  function load(url: string) {
    const cached = images.get(url);
    if (cached) return cached;
    const image = canvas.ownerDocument.createElement("img");
    images.set(url, image);
    image.onload = () => {
      if (current) draw(current, fullScreen);
    };
    image.onerror = () => {
      canvas.dataset.ready = "error";
    };
    image.src = url;
    return image;
  }

  const atlas = load(atlasUrl);
  const panels = load(new URL("./panels.png", import.meta.url).href);

  function sprite(id: number, x: number, y: number, feet = false) {
    const rect = spriteFrame(id);
    if (!rect) return;
    const { x: sx, y: sy, width, height } = rect;
    ctx.drawImage(
      atlas,
      sx,
      sy,
      width,
      height,
      Math.round(feet ? x - width / 2 : x),
      Math.round(feet ? y - height : y),
      width,
      height,
    );
  }

  function draw(world: World, expand = false) {
    current = world;
    fullScreen = expand;
    const level = getLevel(world.levelIndex + 1, world.pack);
    const background = load(backgroundUrl(level.backgroundId - 900));
    if (
      ![atlas, panels, background].every(
        (image) => image.complete && image.naturalWidth > 0,
      )
    ) {
      if (canvas.dataset.ready !== "error") canvas.dataset.ready = "false";
      return;
    }
    drawBackground(canvas, ctx, background, expand, mirroredScenery);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, BOARD_WIDTH, PLAY_HEIGHT);
    ctx.clip();
    drawTiles(ctx, panels, world, level, sprite);
    drawActors(world, level, sprite);
    ctx.restore();
    drawScore(ctx, panels, world);
    canvas.dataset.ready = "true";
  }
  return { draw };
}
