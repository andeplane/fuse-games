import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { Theme } from "../looks.js";

/** The renderer persists between themes. Its render passes belong to one theme. */
export function createPipeline(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  let composer: EffectComposer | undefined;
  /** The post chain's passes: the composer frees its own targets, not theirs. */
  let passes: (RenderPass | UnrealBloomPass | OutputPass)[] = [];
  const dropComposer = () => {
    for (const pass of passes) pass.dispose();
    passes = [];
    composer?.dispose();
    composer = undefined;
  };

  function configure(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    theme: Theme,
  ) {
    renderer.toneMapping =
      theme.tone === "aces"
        ? THREE.ACESFilmicToneMapping
        : THREE.NeutralToneMapping;
    renderer.toneMappingExposure = theme.exposure;
    dropComposer();
    if (theme.bloom > 0) {
      const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: 4,
      });
      composer = new EffectComposer(renderer, target);
      passes = [
        new RenderPass(scene, camera),
        new UnrealBloomPass(new THREE.Vector2(1, 1), theme.bloom, 0.45, 1),
        new OutputPass(),
      ];
      for (const pass of passes) composer.addPass(pass);
    }
  }
  function resize({ r, w, h }: { r: number; w: number; h: number }) {
    renderer.setPixelRatio(r);
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(r);
    composer?.setSize(w, h);
  }
  function render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }
  function capture(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // Copy the framebuffer in the same turn as the redraw. Capture leaves the
    // match, presentation clock, particles and camera untouched.
    if (composer) composer.render(0);
    else renderer.render(scene, camera);
    return new Map([[canvas, canvas.toDataURL("image/png")]]);
  }
  function dispose() {
    dropComposer();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return {
    configure,
    render,
    capture,
    resize,
    dispose,
    contextLost: () => renderer.getContext().isContextLost(),
  };
}
