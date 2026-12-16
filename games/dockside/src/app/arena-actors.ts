import * as THREE from "three";
import {
  TURRETS,
  teamSign,
  jumpHeight,
  headingAngle,
  type World,
} from "../game/canal.js";
import { COLORS } from "./canal-scenery.js";
import type { MaterialLibrary } from "./arena-materials.js";
const neutral = "#c9c6b5";

function buildRig({ scene, part, cylinder }: MaterialLibrary, c: string) {
  const group = new THREE.Group();
  scene.add(group);
  const body = new THREE.Group();
  group.add(body);
  part(body, c, [0, 0, 0], [1.7, 1.1, 1.5]);
  part(body, "#25414d", [0.13, 0.68, 0], [1.15, 0.45, 1.15]);
  part(body, "#a1f4eb", [0.71, 0.67, 0], [0.09, 0.18, 0.87]);
  part(body, "#354954", [-0.89, 0.08, 0], [0.28, 0.76, 1.1]);
  for (const side of [-1, 1]) {
    part(body, "#fcce79", [-1.04, 0.25, side * 0.37], [0.07, 0.2, 0.17]);
    part(body, "#273e48", [-0.16, 0.56, side * 0.57], [0.6, 0.12, 0.18]);
  }
  const barrels = [-1, 1].map((side) => {
    part(body, c, [-0.05, 0.17, side * 1.05], [1.3, 0.69, 0.69]);
    return part(body, "#263942", [0.71, 0.18, side * 1.03], [1.18, 0.33, 0.36]);
  });
  const legs = [-1, 1].map((side) =>
    part(group, "#364b52", [0, 0.53, side * 0.6], [0.88, 1.04, 0.59]),
  );
  const tread = [-1, 1].map((side) =>
    part(group, "#283d43", [0, 0.3, side * 0.6], [2.25, 0.54, 0.45]),
  );
  const shadow = part(
    scene,
    "#495755",
    [0, 0.035, 0],
    [2.45, 0.035, 2.78],
    cylinder,
  );
  return { group, body, legs, tread, barrels, shadow };
}

export function createActors(library: MaterialLibrary) {
  const { scene, part, cylinder } = library;
  const turrets = TURRETS.map((p) => {
    const g = new THREE.Group();
    scene.add(g);
    g.position.set(p.x / 100, 0, p.z / 100);
    part(g, "#384a50", [0, 0.28, 0], [2.9, 0.56, 2.9], cylinder);
    const head = part(g, neutral, [0, 1.02, 0], [1.8, 1.2, 1.8], cylinder);
    part(g, "#344653", [0.78, 1.35, 0], [1.75, 0.38, 0.4]);
    return head;
  });

  const rigs = COLORS.map((color) => buildRig(library, color));
  const drones = new Map<string, THREE.Group>();
  return { turrets, rigs, drones, library };
}
type Actors = ReturnType<typeof createActors>;
export function updateRigs({ rigs }: Actors, w: World) {
  for (const [t, r] of w.rigs.entries()) {
    const v = rigs[t]!;
    v.group.position.set(r.x / 100, jumpHeight(r.jump), r.z / 100);
    v.group.rotation.y = -headingAngle(r.heading);
    v.group.visible = r.hp > 0;
    v.shadow.visible = v.group.visible;
    v.shadow.position.set(r.x / 100, 0.036, r.z / 100);
    v.shadow.rotation.y = v.group.rotation.y;
    v.body.position.y = r.travel ? 0.65 : r.crouched ? 0.92 : 1.48;
    v.barrels.forEach((barrel, i) => {
      const s = r.shots[i]!;
      barrel.position.x = s.tick && w.tick - s.tick < 2 ? 0.48 : 0.71;
    });
    v.legs.forEach((obj) => (obj.visible = !r.travel));
    v.tread.forEach((obj) => (obj.visible = r.travel));
  }
}
export function updatePostsAndDrones(
  { turrets, drones, library: { scene, part, material } }: Actors,
  w: World,
) {
  for (const [i, t] of w.turrets.entries())
    turrets[i]!.material = material(COLORS[t.owner] ?? neutral);
  for (const d of w.drones) {
    const key = `${d.team}:${d.id}`;
    let g = drones.get(key);
    if (!g) {
      g = new THREE.Group();
      scene.add(g);
      drones.set(key, g);
      part(g, "#22383f", [0, 0.28, 0], [1.8, 0.5, 1.2]);
      part(g, COLORS[d.team]!, [0, 0.66, 0], [1.5, 0.48, 1]);
      part(
        g,
        "#fff2b0",
        [teamSign(d.team) * 0.75, 0.65, 0],
        [0.12, 0.25, 0.65],
      );
    }
    g.position.set(d.x / 100, 0, d.z / 100);
  }
  for (const [id, g] of drones)
    if (!w.drones.some((d) => `${d.team}:${d.id}` === id)) {
      scene.remove(g);
      drones.delete(id);
    }
}
