import * as THREE from "three";
import type { Theme } from "../looks.js";
import { box, lamp, mesh, surface, tint } from "./kit.js";
import { ARCH_X } from "./set.js";

// ---- the Warden ----
export interface Warden {
  group: THREE.Group;
  /** Shows it (or not) and moves it by the wall clock. */
  show(visible: boolean, nowMs: number, dtMs: number): void;
  /** It throws a volley: the hands punch forward and the eye flares. */
  hurl(): void;
}

/**
 * The boss over the arch: a hovering head with one eye, two horns, a ring and two loose hands. It is scenery with a
 * cue; what it "throws" is the bolts the rules send, which leave the arch below it.
 */
export function buildWarden(theme: Theme): Warden {
  const group = new THREE.Group();
  const shell = surface({
    color: theme.deck.side,
    rough: 0.45,
    metal: Math.max(0.2, theme.deck.metal),
  });
  const trim = surface({
    color: theme.deck.trim,
    rough: 0.4,
    metal: theme.deck.metal,
    glow: theme.deck.glow * 0.7,
  });
  const eyeLamp = lamp(theme.danger, 1.2);
  const head = new THREE.Group();
  const eye = mesh(
    new THREE.SphereGeometry(0.2, 20, 14),
    eyeLamp,
    [-0.44, 0.02, 0],
  );
  eye.scale.set(0.5, 1, 1.25);
  const brow = mesh(box(0.2, 0.09, 0.62), shell, [-0.5, 0.26, 0]);
  brow.rotation.z = -0.25;
  head.add(
    mesh(new THREE.SphereGeometry(0.56, 28, 20), shell),
    eye,
    brow,
    mesh(
      new THREE.TorusGeometry(0.57, 0.05, 8, 32).rotateX(Math.PI / 2),
      trim,
      [0, -0.12, 0],
    ),
  );
  for (const side of [-1, 1]) {
    const horn = mesh(new THREE.ConeGeometry(0.13, 0.5, 8), trim, [
      0.02,
      0.62,
      side * 0.3,
    ]);
    horn.rotation.x = side * 0.5;
    head.add(horn);
  }
  const halo = mesh(
    new THREE.TorusGeometry(0.86, 0.03, 6, 40).rotateX(Math.PI / 2),
    lamp(theme.danger, 1 + theme.deck.glow * 0.6),
    [0, 0, 0],
    "none",
  );
  const hands = [-1, 1].map((side) => {
    const hand = new THREE.Group();
    hand.add(
      mesh(new THREE.SphereGeometry(0.18, 16, 12), shell),
      mesh(new THREE.TorusGeometry(0.18, 0.04, 6, 20), trim),
    );
    hand.position.set(-0.25, -0.5, side * 0.95);
    return hand;
  });
  group.add(head, halo, ...hands);
  group.position.set(ARCH_X - 0.45, 3.0, 0);
  // Turned toward the camera, so its eye is on the riders and on you.
  group.rotation.y = 0.8;
  group.visible = false;
  const danger = tint(theme.danger);
  let punch = 0;
  return {
    group,
    show(visible, nowMs, dtMs) {
      group.visible = visible;
      if (!visible) return;
      const t = nowMs / 1000;
      punch = Math.max(0, punch - dtMs / 380);
      group.position.y = 3.0 + Math.sin(t * 1.7) * 0.08;
      head.rotation.z = Math.sin(t * 0.9) * 0.05 + punch * 0.25;
      halo.rotation.x = Math.sin(t * 0.8) * 0.35;
      halo.rotation.y = t * 1.2;
      eyeLamp.color
        .copy(danger)
        .multiplyScalar(1.1 + punch * 1.6 + 0.15 * Math.sin(t * 5));
      eye.scale.set(0.5, 1 + punch * 0.5, 1.25 + punch * 0.4);
      hands.forEach((hand, index) => {
        const side = index ? 1 : -1;
        hand.position.set(
          -0.25 - punch * 0.75,
          -0.5 + Math.sin(t * 2.1 + index * 2) * 0.07 + punch * 0.15,
          side * (0.95 - punch * 0.25),
        );
        hand.rotation.z = t * 1.5 * side;
      });
    },
    hurl() {
      punch = 1;
    },
  };
}
