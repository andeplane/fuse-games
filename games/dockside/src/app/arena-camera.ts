import * as THREE from "three";
import { headingAngle, type World } from "../game/canal.js";
import type { Vector } from "./arena-materials.js";

export function createCamera(overview: boolean) {
  const wide = new THREE.OrthographicCamera(-40, 40, 24, -24, 0.1, 220),
    chase = new THREE.PerspectiveCamera(48, 1, 0.1, 220);
  let camera: THREE.Camera = wide;
  const position = (node: HTMLElement, [x, y, z]: Vector) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    node.style.left = `${Math.max(6, Math.min(94, (v.x + 1) * 50))}%`;
    node.style.top = `${Math.max(4, Math.min(94, (1 - v.y) * 50))}%`;
    node.hidden = Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || Math.abs(v.z) > 1;
  };
  let yaw = 0,
    lastTick = -1,
    lastMe = -1;

  function updateCamera(
    w: World,
    me: number,
    { ratio, far }: { ratio: number; far: boolean },
  ) {
    const pilot = w.rigs[me];
    if (pilot && !overview) {
      const desired = headingAngle(pilot.heading);
      if (lastMe !== me || w.tick < lastTick || lastTick < 0) yaw = desired;
      else if (w.tick !== lastTick)
        yaw +=
          Math.atan2(Math.sin(desired - yaw), Math.cos(desired - yaw)) *
          (1 - Math.pow(0.5, w.tick - lastTick));
      lastTick = w.tick;
      lastMe = me;
      const fx = Math.cos(yaw),
        fz = Math.sin(yaw),
        x = pilot.x / 100,
        z = pilot.z / 100;
      const distance = far ? 15 : 10.5,
        elevation = far ? 17 : 11;
      chase.position.set(x - fx * distance, elevation, z - fz * distance);
      chase.lookAt(x + fx * 4.1, 0.8, z + fz * 4.1);
      chase.aspect = ratio;
      chase.updateProjectionMatrix();
      camera = chase;
    } else {
      const halfW = Math.max(39, ratio * 22);
      wide.left = -halfW;
      wide.right = halfW;
      wide.top = halfW / ratio;
      wide.bottom = -wide.top;
      wide.position.set(0, 70, 39);
      wide.lookAt(0, 0, 0);
      wide.updateProjectionMatrix();
      camera = wide;
    }
    camera.updateMatrixWorld();

    return pilot;
  }

  return {
    updateCamera,
    position,
    get active() {
      return camera;
    },
  };
}
