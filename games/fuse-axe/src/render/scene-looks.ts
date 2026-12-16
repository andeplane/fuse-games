import type { HeroView } from "../engine/view.js";
import { HEROES } from "./art/heroes.js";
import type { Figure } from "./pixel/kit.js";
import { type Palette } from "./pixel/palette.js";
import { cropSprite } from "./pixel/sprite.js";

/** How a hero looks: its figure and its palette. */
export interface HeroLook {
  readonly figure: Figure;
  readonly swap: Palette | undefined;
}

/**
 * Every hero's look, by id. Heroes of one kind each get a palette of their own, its figure's palettes taken from the
 * first (its own colours) in seat order. A pure function of the view, the same on every device.
 */
export function heroLooks(heroes: readonly HeroView[]): Map<number, HeroLook> {
  const looks = new Map<number, HeroLook>();
  const bySeat = [...heroes].sort((a, b) => a.seat - b.seat);
  for (const kind of new Set(bySeat.map((hero) => hero.kind))) {
    const { figure } = HEROES[kind];
    const palettes = [undefined, ...Object.values(figure.swaps)];
    bySeat
      .filter((hero) => hero.kind === kind)
      .forEach((hero, i) =>
        looks.set(hero.id, { figure, swap: palettes[i % palettes.length] }),
      );
  }
  return looks;
}

/**
 * `heroLooks` kept for as long as the roster (each hero's id, seat and kind) is the same, which is the whole run: a
 * frame reads the one map back instead of sorting, filtering and allocating a new one sixty times a second. A hero's
 * position, anim or hit points do not enter into it, so a look never changes mid-fight.
 */
export function createLooks(): (
  heroes: readonly HeroView[],
) => ReadonlyMap<number, HeroLook> {
  let roster: readonly Pick<HeroView, "id" | "seat" | "kind">[] = [];
  let looks = new Map<number, HeroLook>();
  const same = (heroes: readonly HeroView[]) => {
    if (heroes.length !== roster.length) return false;
    for (let i = 0; i < heroes.length; i++) {
      const hero = heroes[i]!;
      const known = roster[i]!;
      if (
        hero.id !== known.id ||
        hero.seat !== known.seat ||
        hero.kind !== known.kind
      )
        return false;
    }
    return true;
  };
  return (heroes) => {
    if (!same(heroes)) {
      roster = heroes.map(({ id, seat, kind }) => ({ id, seat, kind }));
      looks = heroLooks(heroes);
    }
    return looks;
  };
}
export function crownHeight() {
  const crowns = new Map<Figure, Map<string, number>>();
  /** The rows from the top of a figure's `frame` (its idle one) down to its feet. */
  const crown = (figure: Figure, frame = "idle0") => {
    const known = crowns.get(figure) ?? new Map<string, number>();
    const rows = known.get(frame) ?? cropSprite(figure.sprite(frame)).ay;
    crowns.set(figure, known.set(frame, rows));
    return rows;
  };
  return crown;
}
