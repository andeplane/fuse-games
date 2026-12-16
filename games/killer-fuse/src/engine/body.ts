import { WIDTH, wrapX, type Arena, type Rect } from "./maps.js";
import { uprightOf, type Collider } from "./shapes.js";
import type { Input, UnitKind } from "./types.js";

export const NEUTRAL: Input = {
  left: false,
  right: false,
  down: false,
  held: false,
  pressed: false,
  attack: false,
};

/** Half the width and the height of a kind's upright movement box. */
export const halfOf = (kind: UnitKind): number => uprightOf(kind).half;
export const heightOf = (kind: UnitKind): number => uprightOf(kind).height;

/** `value` moved toward `target` by at most `by`. */
export function approach(value: number, target: number, by: number): number {
  if (value < target) return Math.min(target, value + by);
  return Math.max(target, value - by);
}

export const dirOf = (input: Input): -1 | 0 | 1 =>
  input.right === input.left ? 0 : input.right ? 1 : -1;

/** A box by its centre x and bottom y against one solid shifted by `shift` for the wrap. Touching is not overlap. */
function hits(
  x: number,
  y: number,
  half: number,
  height: number,
  solid: Rect,
  shift: number,
): boolean {
  const left = solid.x + shift;
  return (
    x + half > left &&
    x - half < left + solid.w &&
    y > solid.y &&
    y - height < solid.y + solid.h
  );
}

const SHIFTS = [0, -WIDTH, WIDTH] as const;

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** What a move ran into: a wall (the solid's index, or -1), the ceiling or a platform top (`ground`, its index). */
export interface Contact {
  wall: number;
  ceiling: boolean;
  ground: number;
}

/** Whether a body at (x, feet y) facing `facing` is below the top of the screen and clear of every platform. */
export function fits(
  arena: Arena,
  x: number,
  y: number,
  box: Collider,
  facing: number,
): boolean {
  const cx = x + box.shift * facing,
    bottom = y - box.lift;
  if (bottom - box.height < 0) return false;
  for (const solid of arena.solids)
    for (const shift of SHIFTS)
      if (hits(cx, bottom, box.half, box.height, solid, shift)) return false;
  return true;
}

/**
 * Moves a body by its velocity, horizontally and then vertically, stopping it at the first solid on each axis. Every
 * speed is below the thinnest platform, so nothing tunnels.
 */
export function moveBody(
  body: Body,
  box: Collider,
  facing: number,
  arena: Arena,
): Contact {
  const contact: Contact = { wall: -1, ceiling: false, ground: -1 };
  const off = box.shift * facing;
  const feet = body.y - box.lift;
  let x = body.x + off + body.vx;
  for (let i = 0; i < arena.solids.length; i += 1) {
    const solid = arena.solids[i]!;
    for (const shift of SHIFTS)
      if (hits(x, feet, box.half, box.height, solid, shift)) {
        x =
          body.vx > 0
            ? solid.x + shift - box.half
            : solid.x + shift + solid.w + box.half;
        contact.wall = i;
      }
  }
  let y = feet + body.vy;
  for (let i = 0; i < arena.solids.length; i += 1) {
    const solid = arena.solids[i]!;
    for (const shift of SHIFTS)
      if (hits(x, y, box.half, box.height, solid, shift)) {
        if (body.vy > 0) {
          y = solid.y;
          contact.ground = i;
        } else {
          y = solid.y + solid.h + box.height;
          contact.ceiling = true;
        }
      }
  }
  if (y - box.height < 0) {
    y = box.height;
    contact.ceiling = true;
  }
  body.x = wrapX(x - off);
  body.y = y + box.lift;
  return contact;
}
