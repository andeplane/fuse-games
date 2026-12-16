import * as THREE from "three";
import { frame, type Vec3, type Window } from "../stage-kit.js";
import { ARCH_X } from "./set.js";

const FOV = 40,
  /** The camera looks from the front, a little above and from the pit's side. */
  YAW = 0.3,
  PITCH = 0.52,
  TARGET: Vec3 = [4.6, 0.6, 0];
/** What the picture must always hold: the deck from the pit to the arch, and the height of a jump. */
const HOLD: readonly Vec3[] = [
  [-1.1, 0, 2.9],
  [-1.1, 0, -2.9],
  [-0.2, -0.5, 2.9],
  [ARCH_X + 0.3, 0, 2.9],
  [ARCH_X + 0.3, 0, -2.9],
  [ARCH_X, 2.5, -2.9],
  // A double jump lifts a rider's feet to about 2.6 and its head a body higher.
  [0.4, 3.3, -2.6],
  [6.2, 3.3, -2.6],
];
const WITH_BOARD: Window = { left: -0.97, right: 0.97, bottom: -0.7, top: 0.8 },
  BARE: Window = { left: -0.8, right: 0.8, bottom: -0.75, top: 0.75 };

/** Fixed boundaries keep the deck and jump apex in view at every aspect ratio. */
export function createCamera(
  board: boolean,
  { random, calm }: { random: () => number; calm: boolean },
) {
  const window_ = board ? WITH_BOARD : BARE;
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 400);
  const back: Vec3 = [
    -Math.sin(YAW) * Math.cos(PITCH),
    Math.sin(PITCH),
    Math.cos(YAW) * Math.cos(PITCH),
  ];
  const side = Math.hypot(back[2], back[0]);
  const right: Vec3 = [back[2] / side, 0, -back[0] / side];
  const up: Vec3 = [
    back[1] * right[2] - back[2] * right[1],
    back[2] * right[0] - back[0] * right[2],
    back[0] * right[1] - back[1] * right[0],
  ];
  const held = HOLD.map((point): Vec3 => [
    point[0] - TARGET[0],
    point[1] - TARGET[1],
    point[2] - TARGET[2],
  ]);
  const eye = new THREE.Vector3(),
    aim = new THREE.Vector3();

  function fitCamera({ w, h }: { w: number; h: number }) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const fit = frame(
      held,
      { right, up, back },
      Math.tan((FOV * Math.PI) / 360),
      camera.aspect,
      window_,
    );
    aim.set(
      TARGET[0] + right[0] * fit.right + up[0] * fit.up,
      TARGET[1] + right[1] * fit.right + up[1] * fit.up,
      TARGET[2] + right[2] * fit.right + up[2] * fit.up,
    );
    eye.set(
      aim.x + back[0] * fit.distance,
      aim.y + back[1] * fit.distance,
      aim.z + back[2] * fit.distance,
    );
  }
  let shake = 0;
  const spot = new THREE.Vector3();
  function bump(amount: number) {
    if (!calm) shake = Math.max(shake, amount);
  }
  function aimCamera({ nowMs, dtMs }: { nowMs: number; dtMs: number }) {
    // The camera: where the fit put it, shaken by a hit and breathing a little.
    shake = Math.max(0, shake - dtMs / 1400);
    camera.position.copy(eye);
    if (shake > 0)
      camera.position.add(
        spot.set(
          (random() - 0.5) * shake,
          (random() - 0.5) * shake,
          (random() - 0.5) * shake,
        ),
      );
    if (!calm) camera.position.y += Math.sin(nowMs / 2300) * 0.04;
    camera.lookAt(aim);
  }
  return { camera, fitCamera, aimCamera, bump };
}
