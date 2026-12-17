/**
 * Every sprite variant the battlefield draws (kind × team × facing × frame), painted once by the pixel library into
 * an RGBA image and turned into a drawable surface by the composition root. The renderer then only blits.
 */
import type { BuildingKind, UnitKind } from "../engine/view.js";
import { boom, flame, puffs, selRing } from "./pixel/effects.js";
import { Img } from "./pixel/image.js";
import type { TeamId } from "./pixel/palette.js";
import { factory, flag, fort, turret } from "./pixel/structures.js";
import { scorch } from "./pixel/terrain.js";
import { BRICK, GRUNT, TORCH, robot, tank } from "./pixel/units.js";

/** A sprite's recipe: its cache key, canvas size, the anchor drawn at the thing's position, and how to paint it. */
export interface SpriteArt {
  key: string;
  w: number;
  h: number;
  ax: number;
  ay: number;
  paint(img: Img): void;
}

export interface Sprite<S> {
  surface: S;
  ax: number;
  ay: number;
}

/** Paints each key once, on first use. `toSurface` turns the painted image into something the screen can blit. */
export class SpriteCache<S> {
  private readonly sprites = new Map<string, Sprite<S>>();
  constructor(private readonly toSurface: (img: Img) => S) {}
  get(art: SpriteArt): Sprite<S> {
    let sprite = this.sprites.get(art.key);
    if (!sprite) {
      const img = new Img(art.w, art.h);
      art.paint(img);
      sprite = { surface: this.toSurface(img), ax: art.ax, ay: art.ay };
      this.sprites.set(art.key, sprite);
    }
    return sprite;
  }
  get size(): number {
    return this.sprites.size;
  }
}

/** A view team (0, 1, or −1 for neutral) as a palette team. */
export const teamId = (team: number): TeamId =>
  team === 0 ? "red" : team === 1 ? "blue" : "neutral";

/** Smoke frames a factory chimney cycles through. */
export const SMOKE_FRAMES = 4;

/** A unit, anchored at its feet (a tank at its centre); `dir` 1 faces east, −1 west. */
export function unitArt(kind: UnitKind, team: number, dir: number): SpriteArt {
  const key = ["unit", kind, team, dir];
  if (kind === "lightTank")
    return {
      key: key.join(":"),
      w: 22,
      h: 16,
      ax: 10,
      ay: 8,
      paint: (img) => tank(img, 1, 1, teamId(team), { dir }),
    };
  const rows = kind === "torch" ? TORCH : GRUNT;
  return {
    key: key.join(":"),
    w: 12,
    h: 12,
    ax: 6,
    ay: 10,
    paint: (img) => robot(img, rows, 1, 1, teamId(team), dir),
  };
}

/** Brick, the hero, anchored at his feet. */
export const heroArt = (team: number, dir: number): SpriteArt => ({
  key: ["hero", team, dir].join(":"),
  w: 16,
  h: 17,
  ax: 8,
  ay: 15,
  paint: (img) => robot(img, BRICK, 1, 1, teamId(team), dir),
});

/** Darken a ruined building. The original art seeds the burn with its centre. */
function burn(img: Img, mark: Parameters<typeof scorch>[1]) {
  const [cx, cy] = mark;
  scorch(img, mark, cx + cy);
}

/**
 * A building anchored at the bottom centre of its tile (a turret at the tile's centre), burnt out over a scorch mark
 * once ruined. Only a standing factory uses `frame` (its chimney smoke) and only a standing turret `dir`.
 */
export function buildingArt(
  kind: BuildingKind,
  team: number,
  ruined: boolean,
  frame: number,
  dir: number,
): SpriteArt {
  const tm: TeamId = ruined ? "wreck" : teamId(team);
  const smoke = kind.endsWith("Factory") && !ruined ? frame % SMOKE_FRAMES : 0;
  const turned = kind === "turret" && !ruined ? dir : 1;
  const key = ["building", kind, ruined ? "ruin" : team, smoke, turned];
  if (kind === "fort")
    return {
      key: key.join(":"),
      w: 72,
      h: 58,
      ax: 33,
      ay: 52,
      paint: (img) => {
        fort(img, 4, 2, tm);
        if (ruined) burn(img, [33, 40, 26, 13]);
      },
    };
  if (kind === "turret")
    return {
      key: key.join(":"),
      w: 24,
      h: 16,
      ax: 12,
      ay: 9,
      paint: (img) => {
        turret(img, 12, 9, tm, turned);
        if (ruined) burn(img, [12, 10, 7, 4]);
      },
    };
  const W = kind === "vehicleFactory" ? 48 : 40;
  return {
    key: key.join(":"),
    w: W + 8,
    h: 64,
    ax: 2 + W / 2,
    ay: 60,
    paint: (img) => {
      // The chimney's puffs are seeded by where the factory is drawn, so each frame paints it shifted and slides back.
      const layer = new Img(W + 8 + SMOKE_FRAMES, 64);
      factory(layer, 2 + smoke, 28, tm, W === 48 ? "vehicle" : "robot");
      img.blit(layer, -smoke, 0);
      if (ruined) {
        const center = 2 + W / 2;
        burn(img, [center, 48, W / 2, Math.ceil(W / 4)]);
        puffs(img, { x: center, y: 40, count: 3, seed: 7 });
      }
    },
  };
}

/** A capture flag, its pole's foot at the anchor. */
export const flagArt = (team: number): SpriteArt => ({
  key: ["flag", team].join(":"),
  w: 14,
  h: 20,
  ax: 2,
  ay: 18,
  paint: (img) => flag(img, 2, 18, teamId(team)),
});

// The effects below are centred, a flame on its nozzle.
export const boomArt = (
  r: number,
  seed: number,
  half = Math.ceil(r * 2.4) + 2,
): SpriteArt => ({
  key: ["boom", r, seed].join(":"),
  w: half * 2,
  h: half * 2,
  ax: half,
  ay: half,
  paint: (img) => boom(img, { cx: half, cy: half, radius: r, seed }),
});
export const flameArt = (
  len: number,
  dir: number,
  w = Math.ceil(1 + len * 0.35) + 1,
): SpriteArt => ({
  key: ["flame", len, dir].join(":"),
  w: len + 2,
  h: w * 2 + 1,
  ax: dir > 0 ? 1 : len,
  ay: w,
  paint: (img) =>
    flame(img, { x: dir > 0 ? 1 : len, y: w, direction: dir, length: len }),
});
/** A ground ring (selection or spell) of radius `r`. */
export const ringArt = (
  r: number,
  colour: string,
  cy = Math.ceil(r / 2) + 2,
): SpriteArt => ({
  key: ["ring", r, colour].join(":"),
  w: r * 2 + 4,
  h: r + 5,
  ax: r + 2,
  ay: cy,
  paint: (img) => selRing(img, { cx: r + 2, cy, rx: r, ry: r / 2 }, colour),
});
export const scorchArt = (
  r: number,
  seed: number,
  ry = Math.ceil(r / 2),
): SpriteArt => ({
  key: ["scorch", r, seed].join(":"),
  w: r * 2 + 2,
  h: r + 2,
  ax: r + 1,
  ay: ry + 1,
  paint: (img) => scorch(img, [r + 1, ry + 1, r, ry], seed),
});

/** The marker over a stunned (twinkling stars, two frames) or rallied (a green chevron) unit. */
export const markArt = (mark: "stun" | "rally", frame: number): SpriteArt => ({
  key: ["mark", mark, frame % 2].join(":"),
  w: 9,
  h: 5,
  ax: 4,
  ay: 2,
  paint: (img) => {
    if (mark === "rally")
      for (let i = 0; i < 4; i++) {
        img.px(4 - i, 1 + i, "#7cfc5a");
        img.px(4 + i, 1 + i, "#7cfc5a");
      }
    else
      for (const x of [1, 4, 7]) {
        const y = (x === 4) === (frame % 2 === 0) ? 1 : 3;
        img.rect(x - 1, y, 3, 1, "#a07010");
        img.px(x, y, "#f8d030");
      }
  },
});
