import { spriteUrls } from "../render/sprites.js";
import {
  createBrowserSpriteImageLoader,
  installSpriteRecovery,
} from "../render/sprite-recovery.js";
import {
  createBuildingSprites,
  createBrowserSpriteRasterizer,
} from "../render/sprite-raster.js";
import { createCameraFactory } from "../render/camera.js";
import { createWebGlLightRenderer } from "../render/light-canvas.js";
import { createPointerSurface } from "./screen.js";
import type { AppDependencies } from "./craft-state.js";
export function prepareDisplay(root: HTMLElement) {
  installSpriteRecovery(
    root,
    createBrowserSpriteImageLoader(() => new Image()),
  );
  const buildingSprites = createBuildingSprites(
    spriteUrls,
    createBrowserSpriteRasterizer(
      document,
      () => new Image(),
      (blob) => URL.createObjectURL(blob),
    ),
  );

  return function display(): Pick<
    AppDependencies,
    "sprites" | "buildingSprites" | "createCamera" | "createLightRenderer"
  > {
    return {
      sprites: spriteUrls,
      buildingSprites: {
        resolve: (scale, slots) =>
          buildingSprites.resolve(scale * window.devicePixelRatio, slots),
      },
      createCamera: createCameraFactory({
        observeResize(element, callback) {
          const observer = new ResizeObserver(callback);
          observer.observe(element);
          return () => observer.disconnect();
        },
        requestFrame: (callback) => requestAnimationFrame(callback),
        cancelFrame: (handle) => cancelAnimationFrame(handle),
        screen: createPointerSurface(window),
        overlays(viewport) {
          if (!document.documentElement.hasAttribute("data-fui-play"))
            return { top: 12, bottom: 12 };
          const layout = viewport.closest(".game-layout");
          return {
            top:
              (layout?.querySelector<HTMLElement>(".battle-topbar")
                ?.offsetHeight ?? 0) + 12,
            bottom:
              (layout?.querySelector<HTMLElement>(".command-dock")
                ?.offsetHeight ?? 0) + 12,
          };
        },
      }),
      // Light is soft, so one canvas pixel per CSS pixel is enough; on dense
      // screens this quarters the GPU fill cost and the browser upscales smoothly.
      createLightRenderer: (canvas) =>
        createWebGlLightRenderer(canvas, () =>
          Math.min(1, window.devicePixelRatio),
        ),
    };
  };
}
