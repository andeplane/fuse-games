import type { WorldView } from "../engine/view.js";
import {
  CAMERA_END_PX,
  VIEW_H,
  VIEW_W,
  cameraEndPx,
} from "../engine/view-kit.js";
import {
  createBackdrop,
  createCampBackdrop,
  hasBackdrop,
  type Backdrop,
  type StageNumber,
} from "./backdrop/backdrop.js";
import { type Pen } from "./pen.js";
import { UNLIT } from "./pixel/palette.js";
import { shakeOf } from "./spells/index.js";
import { shifted } from "./spells/kit.js";
import type { MakeSurface } from "./surface.js";

/**
 * The backdrop a stage draws on, and where its camera stands: the stage's own art at the camera, or for a stage with
 * none Stage 1's, its camera scaled from the stage's road onto the village's so the scenery runs out at the same end.
 * On a longer road than the village's the layers scroll the slower for it, the floor-speed ones too: a placeholder
 * until the stage has its own art, which takes the camera as it is.
 */
export function scenery(
  stage: number,
  camX: number,
): { art: StageNumber; camX: number } {
  if (hasBackdrop(stage)) return { art: stage, camX };
  return { art: 1, camX: (camX * CAMERA_END_PX) / cameraEndPx(stage) };
}

export function createStages<Image>(make: MakeSurface<Image>) {
  // Every stage's backdrop is baked now, not as its stage is first drawn: a long road's takes long enough to stall the
  // frame the stage begins on. `satisfies` has a new stage's art added here.
  const backdrops = {
    1: createBackdrop(make, 1),
    2: createBackdrop(make, 2),
    3: createBackdrop(make, 3),
    4: createBackdrop(make, 4),
  } satisfies Record<StageNumber, Backdrop<Image>>;
  const backdropOf = (art: StageNumber) => backdrops[art];
  const camp = createCampBackdrop(make);
  return (
    pen: Pen<Image>,
    view: WorldView,
    frame: number,
    viewport?: { gutterX: number; gutterY: number },
  ) => {
    const camX = view.camX;
    const { gutterX = 0, gutterY = 0 } = viewport ?? {};
    // A spell's blow shakes the field, never the HUD: the strip it leaves bare at an edge is ink.
    const [dx, dy] = shakeOf(view);
    const field = dx || dy ? shifted(pen, dx, dy) : pen;
    if (field !== pen || gutterX || gutterY) {
      pen.fillStyle = UNLIT.k!;
      pen.fillRect(
        0 - gutterX,
        0 - gutterY,
        VIEW_W + 2 * gutterX,
        VIEW_H + 2 * gutterY,
      );
    }
    // Camp has its own night clearing, one screen that never scrolls, whatever stage it follows; a stage has its own
    // backdrop at its camera.
    let backdrop = camp,
      backX = 0;
    if (!view.camp) {
      const back = scenery(view.stage, camX);
      backdrop = backdropOf(back.art);
      backX = back.camX;
    }
    backdrop.draw(field, backX, frame, gutterX, gutterY);
    return { field, backdrop, backX, gutterX, camX };
  };
}
