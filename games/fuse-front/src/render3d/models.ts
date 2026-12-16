/**
 * Procedural models in Z's chunky style, built once from three.js primitives: a model is a list of parts, one merged
 * geometry per paint, so a unit kind draws as a few instanced meshes. Team colour goes on the large `team` surfaces
 * (white here, tinted per instance); trims are dark metal and visors glow. Every part carries baked vertex colour —
 * dirt toward the feet, shade under overhangs, worn bright edges — and the metal paints share one procedural panel
 * map (grooves, seams, rivets, grime streaks) for their normals, roughness and colour. The robot units and heroes are
 * built from the concept kit in `kit/`, and walk on its shared leg so each instance can swing them. Models face
 * +z and stand on y = 0, one tile is one unit of length.
 * Presentation only: nothing here reads or writes the simulation.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BuildingKind, HeroView, UnitKind } from "../engine/view.js";
import { conceptBuilding } from "./kit/buildings.js";
import { heroModel } from "./kit/heroes.js";
import type { Detail, V3 } from "./kit/rig.js";
import type { Paint } from "./paints.js";
import { bakePaintGroups, type Model } from "./geometry.js";

export {
  approachAngle,
  bob,
  legSwing,
  recoil,
  treadPhase,
  waveCloth,
} from "./model-motion.js";
export {
  PAINTS,
  type Paint,
  detailMaps,
  paintMaterials,
  panelHeights,
  patchTread,
  setDetail,
} from "./paints.js";
export {
  bakePaintGroups,
  mergeOwnedParts,
  shade,
  type Model,
  type Part,
} from "./geometry.js";

export const HERO_KINDS = ["brick", "vix", "rivet", "tally"] as const;
export type HeroKind = (typeof HERO_KINDS)[number];
export type ModelKind = UnitKind | "tankTurret" | HeroKind;
/** Shared parts drawn per instance: a mine. Walkers' legs are `kit/units`' robot leg. */
export type PartKind = "mine";
/** Collects primitives by paint and merges each paint into one shaded geometry. */
class Kit {
  private readonly groups = new Map<Paint, THREE.BufferGeometry[]>();
  constructor(
    private readonly floor = 0,
    private readonly span = 0.35,
  ) {}
  add(paint: Paint, ...geometries: THREE.BufferGeometry[]): this {
    const list = this.groups.get(paint);
    if (list) list.push(...geometries);
    else this.groups.set(paint, geometries);
    return this;
  }
  build(): Model {
    return bakePaintGroups(this.groups, this.floor, this.span);
  }
}

const ORIGIN: V3 = [0, 0, 0];
type Tilt = readonly [aroundX: number, aroundZ: number];

function at(
  geometry: THREE.BufferGeometry,
  position: V3,
  [aroundX, aroundZ]: Tilt = [0, 0],
): THREE.BufferGeometry {
  return geometry
    .rotateX(aroundX)
    .rotateZ(aroundZ)
    .translate(...position);
}

/** Rounded floor plate with its bevel limited by the thinnest dimension. */
function floorPlate(
  w: number,
  h: number,
  d: number,
  bevel: number,
): THREE.BufferGeometry {
  return new RoundedBoxGeometry(
    w,
    h,
    d,
    2,
    Math.min(bevel, w / 2.2, h / 2.2, d / 2.2),
  );
}

interface RodShape {
  topRadius: number;
  bottomRadius?: number;
  height: number;
  segments?: number;
}

/** A straight or tapered cylinder along +y before placement. */
function rod(
  { topRadius, bottomRadius = topRadius, height, segments = 12 }: RodShape,
  position: V3,
  tilt?: Tilt,
): THREE.BufferGeometry {
  return at(
    new THREE.CylinderGeometry(topRadius, bottomRadius, height, segments),
    position,
    tilt,
  );
}

/** Vix's sticky mine: a dark puck with a team band and three prongs; its light blinks on its own. */
// prettier-ignore
function mine(): Model {
  return new Kit().add("dark", rod({ topRadius: 0.11, bottomRadius: 0.13, height: 0.05, segments: 14 }, [0, 0.025, 0]))
    .add("team", rod({ topRadius: 0.115, height: 0.02, segments: 14 }, [0, 0.045, 0]))
    .add("steel", ...[0, 2.1, 4.2].map((a) => rod({ topRadius: 0.012, height: 0.09 }, [Math.sin(a) * 0.1, 0.06, Math.cos(a) * 0.1], [0.5, 0])))
    .build();
}

/** Which hero model a hero wears: its `kind`'s (Brick for one without a model). */
export function heroKindOf(hero: HeroView): HeroKind {
  return HERO_KINDS.find((k) => k === hero.kind) ?? "brick";
}

/** A hero's model (built by `kit/heroes`); its legs stand still in it unless `moving` parts are left out. */
export function unitModel(
  kind: HeroKind,
  moving = true,
  detail: Detail = "near",
): Model {
  return heroModel(kind, detail, moving);
}

export function partModel(kind: PartKind): Model {
  return { mine }[kind]();
}

/** The ground ring's outer radius under a body, in tiles: bigger bodies, bigger rings. */
export const RING: Record<UnitKind | "hero", number> = {
  grunt: 0.27,
  torch: 0.33,
  lightTank: 0.46,
  sentry: 0.3,
  hero: 0.56,
};

export interface BuildingModel {
  body: Model;
  /** A part on a pivot above the roof: the fort's radar dish spins, the turret's head aims. */
  pivot?: { model: Model; x: number; y: number; z: number; aims: boolean };
  /** Where smoke leaves the chimney. */
  smoke?: [number, number, number];
  /** The roof's height, for the health bar. */
  height: number;
}

/** A building's model at a level of detail (built by `kit/buildings`). */
export function buildingModel(
  kind: BuildingKind,
  detail: Detail = "near",
): BuildingModel {
  return conceptBuilding(kind, detail);
}

/** A burnt-out ruin over a `w` × `d` footprint: a charred floor, broken wall stumps and bent rebar. */
// prettier-ignore
export function ruinModel(w: number, d: number, seed: number): Model {
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const kit = new Kit().add("char", at(floorPlate(w * 0.95, 0.08, d * 0.95, 0.02), [0, 0.04, 0]));
  for (let i = 0; i < 7; i++) {
    const cw = 0.15 + r() * w * 0.3, ch = 0.12 + r() * 0.4, cd = 0.15 + r() * d * 0.25;
    const chunk = at(new THREE.BoxGeometry(cw, ch, cd), ORIGIN, [(r() - 0.5) * 0.6, 0]).rotateY(r() * 3).translate((r() - 0.5) * w * 0.75, ch / 2, (r() - 0.5) * d * 0.75);
    kit.add(i % 3 ? "concrete" : "char", chunk);
  }
  for (let i = 0; i < 4; i++)
    kit.add("steel", rod({ topRadius: 0.012, height: 0.35 }, [(r() - 0.5) * w * 0.7, 0.16, (r() - 0.5) * d * 0.7], [(r() - 0.5) * 1.2, (r() - 0.5) * 1.2]));
  return kit.build();
}
