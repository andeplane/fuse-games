import {
  FIELD,
  LANES,
  GATE,
  teamSign,
  factoryX,
  depotZ,
} from "../game/canal.js";
import type { SetDesign } from "./arena-materials.js";
export const COLORS = ["#49dae5", "#ff9259"];

export function buildCanal(design: SetDesign) {
  const { scene, part } = design;
  const hf = FIELD.x / 100,
    depth = FIELD.z / 100,
    water = FIELD.water / 100;
  part(scene, "#285567", [0, -1.5, 0], [hf * 2, 1, depth * 2]);
  part(scene, "#24424d", [0, -2.2, 0], [240, 1, 240]);

  buildBanks(design, hf, depth);
  for (const team of [0, 1]) buildDocks(design, { hf, depth, water }, team);
  buildBridges(design, water);
}

function buildBanks({ scene, part }: SetDesign, hf: number, depth: number) {
  for (const side of [-1, 1]) {
    part(
      scene,
      "#394f58",
      [0, 0.45, side * (depth + 0.6)],
      [hf * 2 + 2, 1.8, 1.1],
    );
    for (let k = -4; k <= 4; k++) {
      const h = 3 + (Math.abs(k * 7 + side * 3) % 5);
      part(
        scene,
        "#4b626b",
        [k * 8, h / 2 - 0.7, side * (depth + 4)],
        [6, h, 4],
      );
      part(
        scene,
        "#70838a",
        [k * 8, h - 0.6, side * (depth + 4)],
        [6.25, 0.3, 4.25],
      );
    }
    part(scene, "#384e55", [side * (hf + 1), 0.4, 0], [1.5, 1.8, depth * 2]);
  }
}

function buildDocks(
  { scene, part }: SetDesign,
  { hf, depth, water }: { hf: number; depth: number; water: number },
  t: number,
) {
  const s = teamSign(t),
    c = COLORS[t]!,
    fx = factoryX(t) / 100;
  part(
    scene,
    "#707d7c",
    [(-(hf + water) / 2) * s, -0.7, 0],
    [hf - water, 1.4, depth * 2],
  );
  part(
    scene,
    "#b5ab8d",
    [-(water + 0.24) * s, 0.09, 0],
    [0.48, 0.18, depth * 2],
  );
  for (const l of LANES) {
    part(
      scene,
      "#546467",
      [(-(hf + water) / 2) * s, 0.02, l / 100],
      [hf - water, 0.06, 3.1],
    );
    for (let k = 7; k < 33; k += 2)
      part(scene, "#c7c2a2", [-k * s, 0.09, l / 100], [0.75, 0.03, 0.09]);
  }
  const gx = (-GATE / 100) * s;
  for (const z of [-2.8, 2.8]) {
    part(scene, "#354850", [gx, 0.6, z], [0.65, 1.2, 0.65]);
    part(scene, c, [gx, 1.27, z], [0.72, 0.16, 0.72]);
  }
  part(scene, c, [gx, 0.05, 0], [0.38, 0.08, 5.6]);
  part(scene, "#3c5057", [fx - 2.2 * s, 0.85, -8.2 * s], [2.35, 1.7, 3.3]);
  part(scene, c, [fx - 2.2 * s, 1.74, -8.2 * s], [2.6, 0.18, 3.55]);
  for (let k = 0; k < 2; k++) {
    part(scene, c, [fx, 0.09, depotZ(k) / 100], [3.8, 0.16, 3.2]);
    part(scene, "#334952", [fx, 0.19, depotZ(k) / 100], [2.9, 0.05, 2.3]);
    for (const d of [-1, 1])
      part(
        scene,
        c,
        [fx + 0.27 * s, 0.24, depotZ(k) / 100 + d * 0.44],
        [1.2, 0.06, 0.17],
      ).rotation.y = d * 0.55 * s;
  }
  for (const z of [-17, 17])
    for (let k = 0; k < 3; k++) {
      const x = -(18 + k * 3) * s;
      part(scene, "#52676d", [x, 0.7, z], [2.4, 1.4, 2]);
      part(scene, "#91a09b", [x, 1.46, z], [2.36, 0.13, 1.94]);
    }
}

function buildBridges({ scene, part }: SetDesign, water: number) {
  for (const z of [...LANES, 0]) {
    const width = (z === 0 ? FIELD.catwalk : FIELD.bridge) * 0.02;
    part(
      scene,
      z ? "#999b8a" : "#b99e68",
      [0, 0.05, z / 100],
      [water * 2 + 0.8, 0.36, width],
    );
    for (let x = -5; x < 6; x++)
      part(scene, "#657477", [x, 0.25, z / 100], [0.055, 0.045, width - 0.28]);
    for (const edge of [-1, 1])
      part(
        scene,
        "#d9c68e",
        [0, 0.26, z / 100 + (edge * width) / 2],
        [water * 2 + 0.8, 0.18, 0.13],
      );
  }
}
