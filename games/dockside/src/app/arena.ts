import * as THREE from "three";
import { createRadar } from "./radar.js";
import {
  LANES,
  factoryX,
  lockedUnit,
  type World,
  type Point,
} from "../game/canal.js";
import { createCamera } from "./arena-camera.js";
import { buildCanal, COLORS } from "./canal-scenery.js";
import { createMaterialLibrary } from "./arena-materials.js";
import {
  createActors,
  updateRigs,
  updatePostsAndDrones,
} from "./arena-actors.js";
import { createLights, updateBeams, updateEffects } from "./arena-effects.js";
export { COLORS } from "./canal-scenery.js";

export function createArena(host: HTMLElement, overview = false) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "Canal Lock arena");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setClearColor(0x142935);

  const scene = new THREE.Scene();
  const camera = createCamera(overview);
  const { updateCamera, position } = camera;
  scene.add(new THREE.HemisphereLight(0xfff3db, 0x506779, 1.9));
  const sun = new THREE.DirectionalLight(0xffebc8, 2);
  sun.position.set(-30, 60, 16);
  scene.add(sun);

  const library = createMaterialLibrary(scene);
  function label(text: string, css: string) {
    const node = document.createElement("span");
    node.className = "dockside-map-label " + css;
    node.textContent = text;
    host.append(node);
    return node;
  }
  host.append(canvas);

  buildCanal(library);
  const actors = createActors(library);
  const lights = createLights(library);
  const self = label("LOCK", "dockside-lock");
  const radar = overview ? null : createRadar(host, COLORS);
  const labels = overview
    ? []
    : [
        { node: label("NORTH", "dockside-lane"), x: 0, z: LANES[0] / 100 - 2 },
        { node: label("SOUTH", "dockside-lane"), x: 0, z: LANES[1] / 100 + 2 },
        ...([0, 1] as const).map((t) => ({
          node: label("FACTORY", "dockside-lane"),
          x: factoryX(t) / 100,
          z: 5.8,
        })),
      ];
  let lastW = 0,
    lastH = 0;
  return {
    draw(w: World, me: number, far = false, expanded = false, center?: Point) {
      const width = host.clientWidth,
        height = host.clientHeight;
      if (!width || !height) return;
      if (width !== lastW || height !== lastH) {
        lastW = width;
        lastH = height;
        renderer.setSize(width, height, false);
      }
      const pilot = updateCamera(w, me, { ratio: width / height, far });
      updateRigs(actors, w);
      updatePostsAndDrones(actors, w);
      updateBeams(lights, w);
      updateEffects(lights, w);
      const lock = pilot && lockedUnit(w, me);
      self.hidden = !lock;
      if (lock) position(self, [lock.x / 100, 2.4, lock.z / 100]);
      radar?.draw(w, me, expanded, center);
      for (const l of labels) position(l.node, [l.x, 0.5, l.z]);
      renderer.render(scene, camera.active);
    },
    dispose() {
      renderer.dispose();
      library.disposeGeometry();
      lights.dispose();
      library.disposeMaterials();
      host.replaceChildren();
    },
  };
}
