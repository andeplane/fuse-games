import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { hash } from "./terrain.js";
import type { Paint } from "./paints.js";

export interface Part {
  paint: Paint;
  geometry: THREE.BufferGeometry;
}
export type Model = Part[];

/**
 * Bakes grime into a geometry's vertex colour: darker toward `floor` (contact shade and dust), darker facing down,
 * a little mottled, and brighter where the normal leans off every axis — a bevel's worn edge.
 */
// prettier-ignore
export function shade(g: THREE.BufferGeometry, floor = 0, span = 0.35): THREE.BufferGeometry {
  const p = g.getAttribute("position"), n = g.getAttribute("normal"), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const edge = 1 - Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
    const ao = (0.55 + 0.45 * Math.min(1, Math.max(0, (p.getY(i) - floor) / span))) * (0.82 + 0.18 * (ny * 0.5 + 0.5));
    const mottle = 0.9 + 0.1 * hash(Math.round(p.getX(i) * 40), Math.round(p.getY(i) * 40 + p.getZ(i) * 17), 7);
    const color = ao * mottle * (1 + edge * 0.9);
    const offset = i * 3;
    c[offset] = c[offset + 1] = c[offset + 2] = color;
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}

/** Flatten and merge a builder's owned parts, then release the temporary geometry. */
export function mergeOwnedParts(
  geometries: THREE.BufferGeometry[],
  prepare: (part: THREE.BufferGeometry, index: number) => void,
): THREE.BufferGeometry {
  const owned = new Set(geometries);
  try {
    if (geometries.length === 0)
      throw new RangeError("No geometry parts to merge");
    const parts = geometries.map((geometry, index) => {
      const part = geometry.index ? geometry.toNonIndexed() : geometry;
      owned.add(part);
      prepare(part, index);
      return part;
    });
    const merged = mergeGeometries(parts);
    if (!merged) throw new Error("Geometry parts have incompatible attributes");
    return merged;
  } finally {
    for (const part of owned) part.dispose();
  }
}

/** Bake one shaded, non-indexed mesh per paint. The input parts belong to the builder. */
export function bakePaintGroups(
  groups: ReadonlyMap<Paint, THREE.BufferGeometry[]>,
  floor: number,
  span: number,
): Model {
  return [...groups].map(([paint, geometries]) => {
    const geometry = mergeOwnedParts(geometries, (part) => {
      shade(part, floor, span);
      part.clearGroups();
    });
    geometry.computeBoundingBox();
    return { paint, geometry };
  });
}
