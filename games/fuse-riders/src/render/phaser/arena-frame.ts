import Phaser from "phaser";
import type { WorldView } from "../../engine/view.js";
import type { RiderPoses } from "../time/reconcile.js";
import { type ThemeDefinition } from "../themes.js";
import { mapGround } from "../arena-maps.js";
import { edgeGhosts } from "../arena-views.js";
import { sampleGunPresentation } from "./gun-animation.js";

export const color = (value: string): number =>
  /^#[0-9a-f]{6}$/i.test(value) ? parseInt(value.slice(1), 16) : 0xffffff;
export const clamp = Phaser.Math.Clamp;
export function cross(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
): void {
  g.fillRect(x - 2, y - 8, 4, 16).fillRect(x - 8, y - 2, 16, 4);
}

/** What every draw step of one frame reads: the view, the clock, the two dynamic layers and the board's shape. */
export interface Frame {
  riderPoses?: RiderPoses;
  s: WorldView;
  gun: ReturnType<typeof sampleGunPresentation>;
  now: number;
  theme: ThemeDefinition;
  matchId: string;
  selfId: string | undefined;
  replay: boolean;
  /** Under the riders' rings and labels. */
  g: Phaser.GameObjects.Graphics;
  /** Over the sprites. */
  f: Phaser.GameObjects.Graphics;
  w: number;
  h: number;
  b: number;
  ground: ReturnType<typeof mapGround>;
  open: boolean;
  /** Every place something within `reach` of an open edge has to be drawn, its own first. */
  ghosts(
    x: number,
    y: number,
    reach: number,
  ): readonly { dx: number; dy: number }[];
  backgroundKey: string;
}
export interface ArenaArt {
  readonly rotated: boolean;
  readonly textures: Phaser.Textures.TextureManager;
  sprite(
    texture: string,
    x: number,
    y: number,
    size: number,
    rotation?: number,
    frame?: string,
  ): Phaser.GameObjects.Image;
  label(
    text: string,
    x: number,
    y: number,
    tint: string,
    size?: number,
    depth?: number,
  ): Phaser.GameObjects.Text;
}

export interface ArenaPicture {
  s: WorldView;
  now: number;
  theme: ThemeDefinition;
  matchId: string;
  selfId?: string;
  replay?: boolean;
  riderPoses?: RiderPoses;
}
export const NO_GHOSTS = [{ dx: 0, dy: 0 }] as const;
export function composeFrame(
  { s, now, theme, matchId, selfId, replay = false, riderPoses }: ArenaPicture,
  dynamic: Frame["g"],
  front: Frame["f"],
): Frame {
  const { width: w, height: h, boundaryInset: b } = s;
  const open = s.openEdges;
  return {
    riderPoses,
    s,
    gun: sampleGunPresentation(s),
    now,
    theme,
    matchId,
    selfId,
    replay,
    g: dynamic.clear(),
    f: front.clear(),
    w,
    h,
    b,
    ground: mapGround(s.map, theme),
    open,
    ghosts: (x, y, reach) => (open ? edgeGhosts(w, h, x, y, reach) : NO_GHOSTS),
    backgroundKey: `${w}:${h}:${theme.id}:${s.map}`,
  };
}
