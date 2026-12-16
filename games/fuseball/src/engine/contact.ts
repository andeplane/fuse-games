import { type Body } from "./collide.js";
import { SUB, toward } from "./math.js";

import * as T from "./tuning.js";
export const count = (value: number): number => (value + 1) % T.COUNTER;

/**
 * After something other than its own flight has moved a body (a rider, a bubble) from `(fromX, fromY)`, where the
 * solids had left it: the shove is held to less than the body's radius, so its centre cannot be carried into or
 * through a solid in one step. The solids then have the last word (`resolveSolids`), and whatever is left of an
 * overlap with the thing that shoved is taken up on later steps.
 */
export function hold(
  body: Body,
  radius: number,
  { x: fromX, y: fromY }: { x: number; y: number },
): void {
  const mx = body.x - fromX,
    my = body.y - fromY,
    most = radius - SUB;
  if (mx * mx + my * my <= most * most) return;
  const held = toward(mx, my, most);
  body.x = fromX + held.x;
  body.y = fromY + held.y;
}
