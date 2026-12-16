import Phaser from "phaser";
import type { WorldView } from "../../engine/view.js";

import { clamp } from "./arena-frame.js";
export function gravityWells(s: WorldView) {
  // Black holes pull the grid toward their cores. The ease is quantised, so the floor only redraws while a hole opens or closes.
  const wells = s.gravityFields
    .map((field) => {
      const left = field.expiresAtTick - (s.presentationTick ?? s.tick);
      return {
        x: field.x,
        y: field.y,
        radius: field.radius,
        pull:
          (Math.round(
            clamp(left / 20, 0, 1) *
              clamp((field.durationTicks - left) / 6, 0, 1) *
              20,
          ) /
            20) *
          0.5,
      };
    })
    .filter((well) => well.pull > 0);
  return wells;
}

type Wells = ReturnType<typeof gravityWells>;
// Each point slides toward a core by pull·(1-d/R)², which keeps order along every ray, so lines bunch up without ever crossing.
function warp(
  wells: Wells,
  { x, y }: { x: number; y: number },
): [number, number] {
  let dx = 0,
    dy = 0;
  for (const well of wells) {
    const tx = well.x - x,
      ty = well.y - y,
      d = Math.hypot(tx, ty);
    if (d >= well.radius) continue;
    const k = well.pull * (1 - d / well.radius) ** 2;
    dx += tx * k;
    dy += ty * k;
  }
  return [x + dx, y + dy];
}

export function gridLine(
  floor: Phaser.GameObjects.Graphics,
  wells: Wells,
  { x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number },
) {
  if (
    !wells.some((well) =>
      x1 === x2
        ? Math.abs(well.x - x1) < well.radius
        : Math.abs(well.y - y1) < well.radius,
    )
  ) {
    return;
  }
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 6);
  // Match the pull's squared falloff: transparent at the edge, violet in the
  // visibly warped interior. Opening/closing pull also fades opacity to zero.
  for (let i = 0; i < steps; i++) {
    const ax = x1 + ((x2 - x1) * i) / steps,
      ay = y1 + ((y2 - y1) * i) / steps,
      bx = x1 + ((x2 - x1) * (i + 1)) / steps,
      by = y1 + ((y2 - y1) * (i + 1)) / steps;
    let depth = 0;
    for (const well of wells)
      depth = Math.max(
        depth,
        Math.max(
          0,
          1 -
            Math.hypot(well.x - (ax + bx) / 2, well.y - (ay + by) / 2) /
              well.radius,
        ) **
          2 *
          well.pull *
          2,
      );
    if (depth <= 0) continue;
    const [px, py] = warp(wells, { x: ax, y: ay }),
      [qx, qy] = warp(wells, { x: bx, y: by });
    floor.lineStyle(1, 0xa98bff, 0.48 * depth).lineBetween(px, py, qx, qy);
  }
}
