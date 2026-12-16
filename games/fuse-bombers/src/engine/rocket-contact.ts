import { integrate, isOffscreen } from "./geometry.js";
import { segmentHit } from "./grid.js";
import type { CastleView, Rocket, RoundView } from "./types.js";

type Contact<C> =
  | { kind: "offscreen" | "terrain"; castle: null }
  | { kind: "castle" | "shield"; castle: C };

/** One physical sub-step, shared by predictions and the live round. Castles have priority over terrain.
 * Only the projectile's position and velocity change here. The caller decides which effects to apply.
 */
export function advanceRocket<C extends CastleView>(
  state: Pick<RoundView, "terrain" | "tuning"> & { castles: readonly C[] },
  r: Pick<Rocket, "x" | "y" | "vx" | "vy">,
  owner: number,
): Contact<C> | undefined {
  const { terrain, tuning: t } = state;
  const [px, py] = [r.x, r.y];
  integrate(r, t.gravity);
  if (isOffscreen(r.x, r.y, terrain.width, terrain.height))
    return { kind: "offscreen", castle: null };
  const shieldR = t.shieldRadius + t.rocketRadius;
  const castleR = t.castleRadius + t.rocketRadius;
  for (const c of state.castles) {
    if (!c.alive || c.id === owner) continue;
    const dx = r.x - c.x;
    const dy = r.y - c.y;
    const d2 = dx * dx + dy * dy;
    if (c.shieldHp > 0 && d2 < shieldR * shieldR)
      return { kind: "shield", castle: c };
    if (d2 < castleR * castleR) return { kind: "castle", castle: c };
  }
  const rock = segmentHit(terrain, px, py, r.x, r.y);
  if (!rock) return;
  r.x = rock.x;
  r.y = rock.y;
  return { kind: "terrain", castle: null };
}
