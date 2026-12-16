import * as THREE from "three";
import { normalMap, tileNoise } from "./terrain.js";
import { decalAtlas } from "./kit/decals.js";

// prettier-ignore
export const PAINTS = {
  team: { color: 0xffffff, roughness: 0.42, metalness: 0.25 },
  steel: { color: 0x7d838a, roughness: 0.3, metalness: 0.85 },
  /** The radar dish is an open shell, seen from inside as often as from behind. */
  dish: { color: 0x9aa0a6, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide },
  dark: { color: 0x26282c, roughness: 0.65, metalness: 0.55 },
  orange: { color: 0xe0701c, roughness: 0.5, metalness: 0.3 },
  gold: { color: 0xe8b828, roughness: 0.45, metalness: 0.45 },
  visor: { color: 0x082028, emissive: 0x38e8ff, emissiveIntensity: 2.2, roughness: 0.15, metalness: 0.2 },
  flame: { color: 0x301008, emissive: 0xff7a1c, emissiveIntensity: 2.4, roughness: 0.4, metalness: 0 },
  amber: { color: 0x302008, emissive: 0xffd028, emissiveIntensity: 2.2, roughness: 0.15, metalness: 0.2 },
  eye: { color: 0x300808, emissive: 0xff2a2a, emissiveIntensity: 3, roughness: 0.2, metalness: 0 },
  concrete: { color: 0xb4ab9a, roughness: 0.92, metalness: 0 },
  glass: { color: 0x9fd4e4, roughness: 0.08, metalness: 0.7 },
  hazard: { color: 0xffffff, roughness: 0.6, metalness: 0.2 },
  char: { color: 0x2a2420, roughness: 1, metalness: 0 },
  /** Sandbags round the turrets' pads and the flags' bases. */
  sand: { color: 0xc4a46c, roughness: 0.95, metalness: 0 },
  /** Track rubber: links scroll along z by the instance colour's red channel (`treadPhase`), so it is never tinted. */
  tread: { color: 0x2c2a28, roughness: 0.9, metalness: 0.2 },
  /** Near-black gunmetal for weapons. */
  gun: { color: 0x1f2124, roughness: 0.45, metalness: 0.7 },
  /** Stencilled squad numbers: cut out of the shared atlas (`decalAtlas`) and drawn just over the plate under them. */
  decal: { color: 0xffffff, roughness: 0.7, metalness: 0, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
} as const;
export type Paint = keyof typeof PAINTS;
/** The paints the panel map details. */
const DETAILED: readonly Paint[] = [
  "team",
  "steel",
  "dark",
  "orange",
  "gold",
  "gun",
];

function texture(data: Uint8Array, n: number, srgb = false): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, n, n);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

/** Yellow and black diagonal stripes for doors, 16 × 16 texels. */
function hazardTexture(): THREE.DataTexture {
  const n = 16,
    data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const on = ((i % n) + Math.floor(i / n)) % 8 < 4;
    data.set(on ? [240, 196, 32, 255] : [24, 22, 20, 255], i * 4);
  }
  const tex = texture(data, n, true);
  tex.magFilter = THREE.NearestFilter;
  tex.repeat.set(2, 1);
  return tex;
}

const PANEL = {
  border: 0.035,
  borderGroove: 0.022,
  rim: 0.04,
  seams: { left: 0.18, right: 0.82, lower: 0.62, upper: 0.94, width: 0.012 },
  rivets: { inset: 0.09, outer: 0.91, waist: 0.35, radius: 0.03 },
} as const;

/** One armour panel per face: a rounded rim, a boxed-in seam, rivets and hammered grain. */
export function panelHeights(n: number): Float32Array {
  const grain = tileNoise(n, 6, 21);
  const heights = new Float32Array(n * n);
  const { seams, rivets } = PANEL;
  const bump = (distance: number, radius: number) =>
    Math.max(0, 1 - (distance / radius) ** 2);
  const columns = Array.from({ length: Math.ceil(n) }, (_, x) => {
    const u = (x + 0.5) / n;
    return {
      edge: Math.min(u, 1 - u),
      insideSeam: u > seams.left && u < seams.right,
      seam: bump(
        Math.min(Math.abs(u - seams.left), Math.abs(u - seams.right)),
        seams.width,
      ),
      rivet: Math.min(Math.abs(u - rivets.inset), Math.abs(u - rivets.outer)),
    };
  });
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) / n;
    const rowEdge = Math.min(v, 1 - v);
    const inUpperPanel = v > seams.lower && v < seams.upper;
    const rowSeam = bump(Math.abs(v - seams.lower), seams.width);
    const rowRivet = Math.min(
      Math.abs(v - rivets.inset),
      Math.abs(v - rivets.outer),
      Math.abs(v - rivets.waist),
    );
    for (let x = 0; x < n; x++) {
      const column = columns[x]!;
      const edge = Math.min(column.edge, rowEdge);
      const seam =
        (inUpperPanel ? column.seam : 0) + (column.insideSeam ? rowSeam : 0);
      const rivet = bump(Math.hypot(column.rivet, rowRivet), rivets.radius);
      const index = y * n + x;
      heights[index] =
        -bump(edge - PANEL.border, PANEL.borderGroove) -
        0.6 * Math.min(1, seam) +
        0.8 * Math.sqrt(rivet) +
        (grain[index]! - 0.3) * 0.12 +
        Math.min(edge, PANEL.rim) * 3;
    }
  }
  return heights;
}

/**
 * The shared panel maps: normals from `panelHeights`; roughness (green) dirtier in the grooves and smoother on
 * scuffs; and a grime colour map (multiplied into the paint) darker in the grooves, streaked down each face.
 */
// prettier-ignore
export function detailMaps(n = 64): { normal: THREE.DataTexture; rough: THREE.DataTexture; grime: THREE.DataTexture } {
  const h = panelHeights(n), streaks = tileNoise(n, 12, 23), mottle = tileNoise(n, 4, 25);
  const rough = new Uint8Array(n * n * 4), grime = new Uint8Array(n * n * 4);
  const pixel = new Uint8Array([0, 0, 0, 255]);
  for (let i = 0; i < n * n; i++) {
    const groove = Math.max(0, -h[i]!), streak = Math.max(0, streaks[i % n]! - 0.45);
    const g = Math.min(255, Math.max(0, Math.round(215 + h[i]! * -90 - (mottle[i]! > 0.62 ? 50 : 0))));
    pixel[0] = pixel[1] = pixel[2] = g;
    rough.set(pixel, i * 4);
    const k = Math.round(255 * Math.min(1, Math.max(0.4, 0.97 + (mottle[i]! - 0.4) * 0.15 - groove * 0.3 - streak * 0.6)));
    pixel[0] = k;
    pixel[1] = Math.round(k * 0.985);
    pixel[2] = Math.round(k * 0.96);
    grime.set(pixel, i * 4);
  }
  const map = texture(grime, n, true);
  return { normal: texture(normalMap(h, n, 2.2), n), rough: texture(rough, n), grime: map };
}

/** Puts the panel maps on the metal paints, or takes them off (`maps` undefined: low quality). */
export function setDetail(
  paints: Record<Paint, THREE.MeshStandardMaterial>,
  maps?: { normal: THREE.Texture; rough: THREE.Texture; grime?: THREE.Texture },
): void {
  for (const paint of DETAILED) {
    paints[paint].normalMap = maps?.normal ?? null;
    paints[paint].roughnessMap = maps?.rough ?? null;
    paints[paint].map = maps?.grime ?? null;
    paints[paint].normalScale.setScalar(0.7);
    paints[paint].needsUpdate = true;
  }
}

/**
 * Track links: the tread paint's rubber darkens between links that run along z with the instance's phase, which
 * arrives as the instance colour's red channel and so is never applied as a tint.
 */
export function patchTread(shader: {
  vertexShader: string;
  fragmentShader: string;
}): void {
  const head = "varying float vTread;\n";
  shader.vertexShader =
    head +
    shader.vertexShader.replace(
      "#include <color_vertex>",
      "vTread = position.z * 16.0 + instanceColor.r;",
    );
  shader.fragmentShader =
    head +
    shader.fragmentShader.replace(
      "#include <color_fragment>",
      "diffuseColor.rgb *= 0.4 + 0.6 * smoothstep(0.25, 0.4, fract(vTread));",
    );
}

/** One PBR material per paint; dispose each (and the hazard map) when done. Detail maps go on with `setDetail`. */
export function paintMaterials(): Record<Paint, THREE.MeshStandardMaterial> {
  const out = {} as Record<Paint, THREE.MeshStandardMaterial>;
  for (const [paint, spec] of Object.entries(PAINTS) as [Paint, object][])
    out[paint] = new THREE.MeshStandardMaterial({
      ...spec,
      vertexColors: paint !== "tread",
    });
  out.hazard.map = hazardTexture();
  out.decal.map = decalAtlas();
  out.tread.onBeforeCompile = patchTread;
  out.tread.customProgramCacheKey = () => "tread";
  return out;
}
