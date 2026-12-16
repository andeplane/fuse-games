import { animatePulses } from "./board-animation.js";
import { type Sprites } from "./svg-sprite.js";
import { refreshSpriteImages } from "./sprite-raster.js";
import { type LightTransform } from "./light-field.js";
import type { World } from "../engine/types.js";
import {
  boardScene,
  type BoardScene,
  type BoardOptions,
} from "./board-state.js";
import {
  trackGrowth,
  paintTerritory,
  markSelection,
  updateStructures,
} from "./board-surface.js";
import { prepareTravel } from "./board-travel.js";
import { brainShapes, prepareGrowth } from "./board-growth.js";
import { prepareLights } from "./board-lights.js";
import { drawLight } from "./board-atmosphere.js";

export type { BoardOptions } from "./board-state.js";
export {
  neuronArtwork,
  neuronPortraitUrl,
  structureArtwork,
} from "./board-structures.js";
export { hexCenter, hexPoints } from "./projection.js";
export interface BoardAnimation {
  animate(now: number): void;
}

function spriteUpdates({ world, buildingSprites, svg }: BoardScene) {
  let displayedSprites: Sprites | null = null;
  return (view: Measurement) => {
    // Camera/DPR and async raster changes also matter after authoritative
    // frames stop (for example at the result screen). Use the existing RAF.
    if (view.scale !== null && buildingSprites) {
      const resolved = buildingSprites.resolve(
        view.scale,
        world.players.map((player) => player.slot),
      );
      if (resolved !== displayedSprites) {
        refreshSpriteImages(svg, resolved);
        displayedSprites = resolved;
      }
    }
  };
}
/** Render exact simulation journeys. RAF only interpolates one tick; it never launches or resolves a particle. */

export function renderBoard(
  svg: SVGSVGElement,
  world: Readonly<World>,
  options: BoardOptions,
): BoardAnimation {
  const scene = boardScene(svg, world, options);
  const { cache, light, buildingSprites, now, reducedMotion } = scene;
  // Measure once, before this render writes to the DOM: reading layout after
  // a write forces a synchronous layout.
  const measured = measure(svg, !!light, !!buildingSprites);

  const growth = trackGrowth(scene);
  paintTerritory(scene, growth);
  markSelection(scene);
  const { sprites, neuronVisuals } = updateStructures(scene, measured.scale);
  const travel = prepareTravel(scene, sprites);
  const animateStructures = prepareGrowth(scene, growth, neuronVisuals);
  const lighting = prepareLights(scene, neuronVisuals);
  const brains = brainShapes(scene);
  const updateSprites = spriteUpdates(scene);
  const frame = (frameNow: number, view: Measurement) => {
    // `view` was measured before this frame wrote to the DOM, so drawing
    // light never forces a synchronous layout.
    const lightView = view.light;
    if (light) cache.light.begin(lightView ?? undefined);

    updateSprites(view);
    animateStructures(frameNow, brains);
    travel(frameNow);
    cache.pulses = animatePulses(cache.pulses, frameNow, reducedMotion);
    if (light && lightView) drawLight(scene, lighting, frameNow, lightView);
    else if (light) cache.light.step(frameNow, reducedMotion);
  };
  // The render above wrote to the DOM; reuse its earlier measurement.
  frame(now, measured);
  return {
    animate: (frameNow: number) =>
      frame(frameNow, measure(svg, !!light, !!buildingSprites)),
  };
}

interface Measurement {
  /** Board units to canvas pixels, for the light layer. */
  light: LightTransform | null;
  /** Screen pixels per board unit, for sprite resolution. */
  scale: number | null;
}
/** Read the board's screen transform once; the canvas shares the board's box. */
function measure(
  svg: SVGSVGElement,
  light: boolean,
  sprites: boolean,
): Measurement {
  if (!light && !sprites) return { light: null, scale: null };
  const m = svg.getScreenCTM();
  if (!m) return { light: null, scale: null };
  const box = light ? svg.getBoundingClientRect() : null;
  return {
    light: box
      ? {
          a: m.a,
          b: m.b,
          c: m.c,
          d: m.d,
          e: m.e - box.left,
          f: m.f - box.top,
          width: box.width,
          height: box.height,
        }
      : null,
    scale: Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)),
  };
}
