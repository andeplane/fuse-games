import * as THREE from "three";
import { createStrategicMarkerCache } from "./field-markers.js";
import { type BuildingKind, type WorldView } from "../engine/view.js";
import type { Quality } from "./fx.js";
import {
  buildingModel,
  ruinModel,
  waveCloth,
  type BuildingModel,
  type Model,
  type Paint,
} from "./models.js";
import type { Detail } from "./kit/rig.js";
import { FLAG_CLOTH, conceptRuin, flagModel } from "./kit/buildings.js";
import { bannerTexture } from "./kit/decals.js";
import { standY, type HeightField } from "./terrain.js";
import {
  type Frame,
  type BuildingNode,
  type FieldActors,
  MARK,
  teamRgb,
  rgb,
} from "./field-actors.js";
import type { FieldSlots } from "./field-slots.js";

/** Strategic marks of the lanes' paths and the jungle camps, guarded or waiting. */
const LANE_RGB = rgb(0xd6c496), CAMP_RGB = rgb(0xf0c83c), CAMP_DOWN_RGB = rgb(0x786846); // prettier-ignore
interface StructuresContext {
  world: WorldView;
  field: HeightField;
  quality: Quality;
  paints: Record<Paint, THREE.MeshStandardMaterial>;
  neutralMat: THREE.MeshStandardMaterial;
  own<T extends { dispose(): void }>(thing: T): T;
}

export class FieldStructures {
  // The banner hangs from the pole just under its finial, out along +x so `waveCloth` keeps its pole edge still.
  readonly cloth = new THREE.PlaneGeometry(FLAG_CLOTH.w, FLAG_CLOTH.h, 10, 1).translate(FLAG_CLOTH.w / 2, FLAG_CLOTH.y - FLAG_CLOTH.h / 2, 0); // prettier-ignore
  private readonly clothBase = Float32Array.from(
    this.cloth.getAttribute("position").array,
  );
  private readonly strategicMarkers = createStrategicMarkerCache();
  private flags: THREE.Mesh[] = [];
  private buildings: BuildingNode[] = [];
  private readonly buildingModels = new Map<
    BuildingKind,
    Record<Detail, BuildingModel> & { ruins: Model[] }
  >();
  readonly puffGeo = new THREE.IcosahedronGeometry(0.12, 1);
  readonly puffMat = new THREE.MeshStandardMaterial({
    color: 0x4a4440,
    roughness: 1,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  constructor(private readonly matchGroup: THREE.Group) {}
  private bannerMat: THREE.MeshStandardMaterial[] = [];

  prepare(
    materials: THREE.MeshStandardMaterial[],
    keep: <T extends { dispose(): void }>(thing: T) => T,
  ): void {
    const parts = (model: Model) => model.map((p) => keep(p.geometry) && p);
    for (const [i, kind] of (
      ["fort", "robotFactory", "vehicleFactory", "turret"] as const
    ).entries()) {
      const near = buildingModel(kind),
        far = buildingModel(kind, "far");
      const size = near.body
        .reduce((b, p) => b.union(p.geometry.boundingBox!), new THREE.Box3())
        .getSize(new THREE.Vector3());
      for (const model of [near, far])
        parts([...model.body, ...(model.pivot?.model ?? [])]);
      // The fort and the turret leave their own ruins; a factory falls to rubble.
      const ruins =
        kind === "fort" || kind === "turret"
          ? [conceptRuin(kind)]
          : [0, 1].map((v) => ruinModel(size.x, size.z, i * 2 + v + 1));
      this.buildingModels.set(kind, { near, far, ruins: ruins.map(parts) });
    }
    // Flags wave a team banner with the emblem on it, grey while neutral.
    const banner = keep(bannerTexture());
    this.bannerMat = materials.map((m) =>
      keep(Object.assign(m.clone(), { map: banner })),
    );
  }
  /** A building's live model (team parts swapped per frame, a spinning or aiming pivot, chimney smoke) and its ruin. */
  private building(
    { world, field, paints, neutralMat }: StructuresContext,
    site: WorldView["buildings"][number],
  ): BuildingNode {
    const { kind, id } = site,
      x = site.x + 0.5,
      z = site.y + 0.5,
      y = standY(world, field, x, z);
    const { near: model, far, ruins } = this.buildingModels.get(kind)!;
    const team: THREE.Mesh[] = [],
      lods: Record<Detail, THREE.Mesh[]> = { near: [], far: [] };
    const meshes = (parts: Model, detail?: Detail) =>
      parts.map((p) => {
        const mesh = new THREE.Mesh(
          p.geometry,
          p.paint === "team" ? neutralMat : paints[p.paint],
        );
        mesh.castShadow = mesh.receiveShadow = true;
        if (p.paint === "team") team.push(mesh);
        if (detail) lods[detail].push(mesh);
        mesh.visible = detail !== "far";
        return mesh;
      });
    const alive = new THREE.Group().add(
      ...meshes(model.body, "near"),
      ...meshes(far.body, "far"),
    );
    let pivot: THREE.Group | undefined;
    if (model.pivot) {
      pivot = new THREE.Group().add(
        ...meshes(model.pivot.model, "near"),
        ...meshes(far.pivot!.model, "far"),
      );
      pivot.position.set(model.pivot.x, model.pivot.y, model.pivot.z);
      alive.add(pivot);
    }
    const puffs: THREE.Mesh[] = [];
    if (model.smoke) {
      const stack = new THREE.Group();
      stack.position.set(...model.smoke);
      for (let k = 0; k < 4; k++)
        puffs.push(new THREE.Mesh(this.puffGeo, this.puffMat));
      alive.add(stack.add(...puffs));
    }
    const ruin = new THREE.Group().add(...meshes(ruins[id % ruins.length]!));
    ruin.visible = false;
    for (const g of [alive, ruin]) g.position.set(x, y, z);
    this.matchGroup.add(alive, ruin);
    return {
      alive,
      lods,
      detail: "near",
      ruin,
      team,
      pivot,
      aims: model.pivot?.aims ?? false,
      puffs,
      height: model.height,
    };
  }
  clear(): void {
    this.flags = [];
    this.buildings = [];
  }
  build(ctx: StructuresContext): void {
    const { world, field, quality, paints, own } = ctx;
    this.buildings = world.buildings.map((site) => this.building(ctx, site));
    // Every flag's base and pole: one instanced mesh per paint, at the detail the match starts with (they are small).
    const stand = flagModel(quality === "low" ? "far" : "near"),
      at = new THREE.Matrix4();
    for (const part of stand) {
      const mesh = new THREE.InstancedMesh(
        own(part.geometry),
        paints[part.paint],
        Math.max(1, world.flags.length),
      );
      world.flags.forEach((f, i) =>
        mesh.setMatrixAt(
          i,
          at.makeTranslation(
            f.x + 0.5,
            standY(world, field, f.x + 0.5, f.y + 0.5),
            f.y + 0.5,
          ),
        ),
      );
      mesh.count = world.flags.length;
      mesh.castShadow = mesh.receiveShadow = true;
      this.matchGroup.add(own(mesh));
    }
    this.flags = world.flags.map((f) => {
      const x = f.x + 0.5,
        z = f.y + 0.5;
      const cloth = new THREE.Mesh(this.cloth, this.bannerMat.at(-1));
      cloth.position.set(x, standY(world, field, x, z), z);
      cloth.castShadow = true;
      this.matchGroup.add(cloth);
      return cloth;
    });
  }

  draw(frame: Frame, slots: FieldSlots, actors: FieldActors): void {
    const { world, field, now, mark, fade } = frame;
    for (let i = 0; i < world.buildings.length; i++)
      actors.building(frame, i, this.buildings[i]);
    if (this.flags.length) {
      waveCloth(
        this.clothBase,
        this.cloth.getAttribute("position") as THREE.BufferAttribute,
        now,
      );
      this.cloth.getAttribute("position").needsUpdate = true;
      this.cloth.computeVertexNormals();
    }
    for (let i = 0; i < world.flags.length; i++) {
      const f = world.flags[i]!;
      const cloth = this.flags[i];
      if (!cloth) continue;
      cloth.material = this.bannerMat[f.team] ?? this.bannerMat.at(-1)!;
      cloth.rotation.y = Math.sin(now / 1300 + i) * 0.25;
      if (fade > 0)
        slots
          .batch("flagMark")
          .flat(
            cloth.position.x,
            cloth.position.y,
            cloth.position.z,
            0,
            mark * MARK.flag,
            mark * MARK.flag,
            teamRgb(f.team),
          );
    }
    if (fade > 0) {
      const { lanes, camps } = this.strategicMarkers(world, field);
      const laneBatch = slots.batch("unitMark"),
        laneSize = mark * MARK.unit * 0.8;
      for (const { x, y, z } of lanes)
        laneBatch.flat(x, y, z, 0, laneSize, laneSize, LANE_RGB);
      const campBatch = slots.batch("flagMark"),
        campSize = mark * MARK.flag;
      for (let i = 0; i < camps.length; i++) {
        const { x, y, z } = camps[i]!,
          down = (world.campRespawn[i] ?? 0) > 0;
        campBatch.flat(
          x,
          y,
          z,
          Math.PI / 4,
          campSize,
          campSize,
          down ? CAMP_DOWN_RGB : CAMP_RGB,
        );
      }
    }
  }
}
