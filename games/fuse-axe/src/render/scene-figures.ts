import type {
  EnemyView,
  HeroView,
  ItemKind,
  ItemView,
  MountView,
  WorldView,
} from "../engine/view.js";
import { DEAD_STEPS } from "../engine/view-kit.js";
import {
  enemyFrame,
  enemyRiderFrame,
  heroFrame,
  mountFrame,
  riderFrame,
} from "./art/animate.js";
import { MEAT } from "./art/meat.js";
import { POT } from "./art/pot.js";
import { blinksOn } from "./hud.js";
import { pillarSprite } from "./vorhal-fx.js";
import type { Figure } from "./pixel/kit.js";
import type { Point } from "./pixel/rig.js";
import { type Sprite } from "./pixel/sprite.js";
import { type BakeOptions } from "./pixel/surface.js";
import type { HeroLook } from "./scene-looks.js";
import { ENEMY_ART } from "./scene-enemies.js";
import { mountArt, mountUnder, winding, saddleDip } from "./scene-mounts.js";
import { shadowRadius } from "./scene-shadows.js";

/** What each item kind draws (a kind from a build with more of them, a pot), and the half-width of its shadow. */
export const ITEM_ART: Readonly<Record<ItemKind, Sprite>> = {
  pot: POT,
  meat: MEAT,
};
export const ITEM_SHADE = 3;

/** A defeated enemy lies still for a third of `DEAD_STEPS`, then blinks every `BLINK_STEPS` until it is gone. */
export const BLINK_STEPS = 4;
export const deadShows = (animStep: number): boolean =>
  animStep < DEAD_STEPS / 3 ||
  (animStep < DEAD_STEPS && Math.floor(animStep / BLINK_STEPS) % 2 === 0);

/** A figure ready to draw: its id, floor depth, height and screen column, its sprite and how it is baked. */
export interface Standing {
  readonly id: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sprite: Sprite;
  readonly options: BakeOptions;
  /** False while an invulnerable hero blinks out: its sprite is left off, its shadow and marker stay. */
  readonly lit: boolean;
  /** A hero's seat, and the rows its figure stands above its feet, for its marker. */
  readonly marker?: { readonly seat: number; readonly crown: number };
  /**
   * The shadow's half-width, for a figure smaller or bigger than a body (0: none, a rider over its beast's); otherwise
   * it shrinks with height.
   */
  readonly shade?: number;
  /** An enraged ogre's steam, drawn with it so a figure in front of it hides the puffs: where it rises from its feet. */
  readonly steam?: { readonly enemy: EnemyView; readonly crown: Point };
  /** A beast's flame if it is a drake breathing one, drawn with it likewise, from the jaws of the frame it shows. */
  readonly flame?: { readonly mount: MountView; readonly frame: string };
  /** A pillar of fire: drawn after every figure on its row, a jumping one too, for it burns all that is over it. */
  readonly pillar?: boolean;
}

export function project(camX: number) {
  const at = (f: HeroView | EnemyView | ItemView | MountView) => ({
    id: f.id,
    y: Math.floor(f.y),
    z: Math.floor(f.z),
    sx: Math.floor(f.x - camX),
  });
  return at;
}
type Project = ReturnType<typeof project>;
type Crown = (figure: Figure, frame?: string) => number;
function enemyPose(
  enemy: EnemyView,
  mounts: WorldView["mounts"],
  at: Project,
): Standing {
  // A kind from a build with more of them draws as a ravager, and an anim with no strip stands idle, as a
  // hero's does (`enemyFrame`), rather than stopping the frame loop.
  const art = Object.hasOwn(ENEMY_ART, enemy.kind)
    ? ENEMY_ART[enemy.kind]
    : ENEMY_ART.ravager;
  // A rider does in the saddle what its beast's anim says, where its kind has a strip for it (the captain's
  // thrust: `enemyRiderFrame`); otherwise it sits in its own `ride` frame.
  const mount = enemy.mounted
    ? mountUnder(mounts, "enemy", enemy.id)
    : undefined;
  const pose =
    (mount && enemyRiderFrame(enemy.kind, mount.anim, mount.animStep)) ??
    enemyFrame(enemy.kind, enemy.anim, enemy.animStep);
  const dip = saddleDip(mount);
  // An enraged ogre burns in its rage palette and steams, unless it has fallen.
  const rage = enemy.enraged ? art.rage : undefined;
  const crown = rage?.crowns?.[pose];
  const figure = art.figures?.[enemy.tier] ?? art.figure;
  return {
    ...at(enemy),
    ...(crown && enemy.anim !== "dead" && { steam: { enemy, crown } }),
    sprite: figure.sprite(pose),
    options: {
      swap: (rage ?? art).tiers[enemy.tier],
      flash: enemy.flash,
      flip: enemy.facing < 0,
    },
    lit: true,
    ...(art.shade && {
      shade: Math.round(shadowRadius(enemy.z) * art.shade),
    }),
    // A rider sits on its beast's saddle, sinking as it dips, in its shadow.
    ...(dip !== undefined && { z: Math.floor(enemy.z) - dip, shade: 0 }),
  };
}
function addMounts(view: WorldView, standing: Standing[], at: Project) {
  // A beast stands among them, its rider on it: the rider shares its depth, higher up, so it is drawn after.
  for (const mount of view.mounts) {
    const frame = mountFrame(mount.kind, mount.anim, mount.animStep),
      art = mountArt(mount.kind);
    standing.push({
      ...at(mount),
      flame: { mount, frame },
      sprite: art.figure.sprite(frame),
      options: { flash: winding(mount), flip: mount.facing < 0 },
      lit: true,
      shade: Math.round((shadowRadius(mount.z) * 4) / 3),
    });
  }
}
function addItems(
  view: WorldView,
  standing: Standing[],
  at: Project,
  frame: number,
) {
  // Items lie among the figures, a pot in its last moments blinking as an invulnerable hero does.
  for (const item of view.items)
    standing.push({
      ...at(item),
      sprite: Object.hasOwn(ITEM_ART, item.kind) ? ITEM_ART[item.kind] : POT,
      options: {},
      lit: !item.blink || blinksOn(frame),
      shade: ITEM_SHADE,
    });
}
function addPillars(view: WorldView, standing: Standing[], frame: number) {
  const camX = view.camX;
  // A pillar of fire stands among them by its sigil's depth, engulfing every figure on that very row.
  view.sigils.forEach(({ x, y, age }, id) => {
    const sprite = pillarSprite(age, frame);
    if (sprite)
      standing.push({
        ...{ id, y: Math.floor(y), z: 0, shade: 0, pillar: true },
        ...{ sx: Math.floor(x - camX), sprite, options: {}, lit: true },
      });
  });
}
function byDepth(a: Standing, b: Standing) {
  return (
    a.y - b.y ||
    Number(a.pillar === true) - Number(b.pillar === true) ||
    a.z - b.z ||
    a.id - b.id
  );
}
interface Cast {
  looks: ReadonlyMap<number, HeroLook>;
  crown: Crown;
  at: Project;
}
export function figures(
  view: WorldView,
  frame: number,
  { looks, crown, at }: Cast,
) {
  const standing: Standing[] = view.heroes.map((hero) => {
    const { figure, swap } = looks.get(hero.id)!;
    // A rider sits astride, doing what its beast's anim says the pair does (`riderFrame`).
    const mount = hero.mounted
      ? mountUnder(view.mounts, "hero", hero.id)
      : undefined;
    const pose = mount
      ? riderFrame(mount.anim, mount.animStep)
      : heroFrame(hero.kind, hero.anim, hero.animStep);
    const dip = saddleDip(mount);
    const place = at(hero);
    return {
      ...place,
      sprite: figure.sprite(pose),
      options: { swap, flip: hero.facing < 0 },
      lit: !hero.invulnerable || blinksOn(frame),
      // Its marker over a rider's seated head, which sits higher or lower than a standing hero's.
      marker: {
        seat: hero.seat,
        crown: crown(figure, mount ? "ride" : "idle0"),
      },
      // A rider sits on its beast's saddle, sinking as it dips, in its shadow, as an enemy does.
      ...(dip !== undefined && { z: place.z - dip, shade: 0 }),
    };
  });
  for (const enemy of view.enemies) {
    if (enemy.anim === "dead" && !deadShows(enemy.animStep)) continue;
    standing.push(enemyPose(enemy, view.mounts, at));
  }
  addItems(view, standing, at, frame);
  addMounts(view, standing, at);
  addPillars(view, standing, frame);
  return standing.sort(byDepth);
}
