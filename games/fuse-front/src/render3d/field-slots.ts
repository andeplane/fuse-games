import * as THREE from "three";
import * as rig from "./rig.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Batch } from "./instances.js";
import { FX_LAYER, uploadLive } from "./effects3d.js";
import {
  HERO_KINDS,
  partModel,
  unitModel,
  type Model,
  type Paint,
} from "./models.js";
import type { Detail } from "./kit/rig.js";
import { robotModel, robotPart, type RobotKind } from "./kit/units.js";

const ROBOTS: readonly RobotKind[] = [
  "grunt",
  "torch",
  "lightTank",
  "sentry",
  "tankTurret",
];
const LOD_PARTS = [...ROBOTS, ...HERO_KINDS, "robotLeg", "treads"] as const;
/** A robot's or hero's (or its moving part's) slot at a level of detail: its kind near, `kind:far` far away. */
export const LOD_KEY = Object.fromEntries((["near", "far"] as const).map((d) => [d, Object.fromEntries(LOD_PARTS.map((k) => [k, d === "near" ? k : `${k}:far`]))])) as Record<Detail, Record<(typeof LOD_PARTS)[number], string>>; // prettier-ignore

/** One mesh of a slot: a part of its model; only team-painted parts take the per-instance colour. */
interface SlotPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  tinted: boolean;
  mesh?: THREE.InstancedMesh;
}

/** One batch of instances drawn by every part of a model, all sharing the batch's matrices and colours. */
interface Slot {
  batch: Batch;
  parts: SlotPart[];
  shadow: boolean;
  order: number;
  matrices?: THREE.InstancedBufferAttribute;
  colors?: THREE.InstancedBufferAttribute;
}

export class FieldSlots {
  private readonly slots = new Map<string, Slot>();
  private readonly slotList: Slot[] = [];
  readonly markMat: THREE.MeshBasicMaterial;

  constructor(
    private readonly scene: THREE.Scene,
    keep: <T extends { dispose(): void }>(resource: T) => T,
    paints: Record<Paint, THREE.MeshStandardMaterial>,
    ghost: THREE.MeshStandardMaterial,
  ) {
    const flat = (order: number) =>
      keep(
        new THREE.MeshBasicMaterial({
          depthTest: order === 0,
          toneMapped: false,
          fog: false,
          transparent: order > 0,
        }),
      );
    const bar = new THREE.PlaneGeometry(1, 0.08).rotateX(-rig.PITCH);
    // Rings have radius 1 and scale per body; a hero's is doubled with a thin outer band so it reads apart.
    const ring = new THREE.RingGeometry(0.78, 1, 40)
      .rotateX(-Math.PI / 2)
      .translate(0, 0.06, 0);
    const band = new THREE.RingGeometry(1.12, 1.2, 40)
      .rotateX(-Math.PI / 2)
      .translate(0, 0.06, 0);
    const heroRing = mergeGeometries([ring, band])!;
    band.dispose();
    const add = (
      key: string,
      model: {
        geometry: THREE.BufferGeometry;
        material: THREE.Material;
        tinted: boolean;
      }[],
      shadow: boolean,
      order = 0,
    ) =>
      this.slotList.push(
        this.slots
          .set(key, {
            batch: new Batch(),
            parts: model.map((p) => ({ ...p, geometry: keep(p.geometry) })),
            shadow,
            order,
          })
          .get(key)!,
      );
    // Walkers' bodies leave their legs out: one shared leg model swings under all of them. Treads take their scroll
    // phase, not a team colour, through the instance colour.
    const painted = (model: Model) =>
      model.map((p) => ({
        geometry: p.geometry,
        material: paints[p.paint],
        tinted: p.paint === "team" || p.paint === "tread",
      }));
    add("mine", painted(partModel("mine")), true);
    // Robots and heroes come at two levels of detail (`detailAt`), each its own slot; legs carry a team shin plate.
    for (const detail of ["near", "far"] as const) {
      for (const kind of ROBOTS)
        add(
          LOD_KEY[detail][kind],
          painted(robotModel(kind, detail, false)),
          true,
        );
      for (const kind of HERO_KINDS)
        add(
          LOD_KEY[detail][kind],
          painted(unitModel(kind, false, detail)),
          true,
        );
      for (const part of ["robotLeg", "treads"] as const)
        add(LOD_KEY[detail][part], painted(robotPart(part, detail)), true);
    }
    const plain = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
    ) => [{ geometry, material, tinted: true }];
    const vix = unitModel("vix");
    add(
      "ghost",
      [
        {
          geometry: mergeGeometries(vix.map((p) => p.geometry))!,
          material: ghost,
          tinted: false,
        },
      ],
      false,
      5,
    );
    for (const p of vix) p.geometry.dispose();
    const glowing = (opacity: number, wireframe = false) =>
      keep(
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity,
          wireframe,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          fog: false,
          side: THREE.DoubleSide,
        }),
      );
    const dome = new THREE.SphereGeometry(
      1,
      20,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    );
    add(
      "dome",
      [
        { geometry: dome, material: glowing(0.12), tinted: true },
        { geometry: dome.clone(), material: glowing(0.35, true), tinted: true },
      ],
      false,
      6,
    );
    add(
      "lamp",
      plain(new THREE.SphereGeometry(1, 10, 8), glowing(1)),
      false,
      7,
    );
    add(
      "mark",
      plain(new THREE.OctahedronGeometry(1).scale(0.8, 1.4, 0.8), glowing(0.9)),
      false,
      7,
    );
    add(
      "streak",
      plain(new THREE.BoxGeometry(1, 1, 1), glowing(0.55)),
      false,
      7,
    );
    add("ring", plain(ring, flat(0)), false);
    add("heroRing", plain(heroRing, flat(0)), false);
    // Targeting: thin rings (radius 1, scaled) and a line one tile long down +z, drawn over everything.
    add(
      "aimRing",
      plain(
        new THREE.RingGeometry(0.93, 1, 64)
          .rotateX(-Math.PI / 2)
          .translate(0, 0.08, 0),
        flat(9),
      ),
      false,
      9,
    );
    add(
      "aimLine",
      plain(
        new THREE.PlaneGeometry(0.06, 1)
          .rotateX(-Math.PI / 2)
          .translate(0, 0.08, 0),
        flat(9),
      ),
      false,
      9,
    );
    add("barBack", plain(bar, flat(10)), false, 10);
    add(
      "barFill",
      plain(bar.clone().translate(0, 0, 0.01), flat(11)),
      false,
      11,
    );
    // Strategic markers: flat team discs, hero badges and flag diamonds over everything, sized to the zoom.
    this.markMat = keep(
      new THREE.MeshBasicMaterial({
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        transparent: true,
        opacity: 0,
      }),
    );
    const up = (g: THREE.BufferGeometry) =>
      plain(g.rotateX(-Math.PI / 2), this.markMat);
    add("unitMark", up(new THREE.CircleGeometry(1, 16)), false, 12);
    add("flagMark", up(new THREE.CircleGeometry(1, 4)), false, 12);
    add("heroEdge", up(new THREE.RingGeometry(0.95, 1.4, 24)), false, 13);
    add("heroMark", up(new THREE.CircleGeometry(1, 24)), false, 14);
  }
  batch(key: string): Batch {
    return this.slots.get(key)!.batch;
  }

  begin(): void {
    for (const slot of this.slotList) slot.batch.begin();
  }

  upload(): void {
    for (const slot of this.slotList) this.sync(slot);
  }

  /** Points the slot's instanced meshes at its batch, rebuilding them around new arrays when the batch outgrew them. */
  // prettier-ignore
  private sync(slot: Slot): void {
    const { batch } = slot;
    if (slot.matrices?.array !== batch.matrices) {
      // Every part of the model shares the slot's two attributes, so one upload serves them all.
      const matrices = (slot.matrices = new THREE.InstancedBufferAttribute(batch.matrices, 16).setUsage(THREE.DynamicDrawUsage));
      const colors = (slot.colors = new THREE.InstancedBufferAttribute(batch.colors, 3).setUsage(THREE.DynamicDrawUsage));
      for (const part of slot.parts) {
        if (part.mesh) { this.scene.remove(part.mesh); part.mesh.dispose(); }
        const mesh = (part.mesh = new THREE.InstancedMesh(part.geometry, part.material, batch.capacity));
        mesh.instanceMatrix = matrices;
        mesh.instanceColor = part.tinted ? colors : null;
        mesh.frustumCulled = false;
        mesh.castShadow = slot.shadow;
        mesh.renderOrder = slot.order;
        // Rings and bars are markings, not things: no ambient occlusion under them.
        if (!slot.shadow) mesh.layers.set(FX_LAYER);
        this.scene.add(mesh);
      }
    }
    for (const part of slot.parts) {
      part.mesh!.count = batch.count;
      // Hero models nobody wears this match cost no draw call.
      part.mesh!.visible = batch.count > 0;
    }
    // Upload only this frame's instances, not the whole (never-shrinking) capacity.
    uploadLive(slot.matrices, batch.count);
    uploadLive(slot.colors!, batch.count);
  }
  dispose(): void {
    for (const slot of this.slotList)
      for (const part of slot.parts) part.mesh?.dispose();
  }
}
