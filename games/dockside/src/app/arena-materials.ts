import * as THREE from "three";
export type Vector = readonly [x: number, y: number, z: number];
type ScenicPart = (
  parent: THREE.Object3D,
  c: string,
  position: Vector,
  scale: Vector,
) => THREE.Mesh;
export interface SetDesign {
  scene: THREE.Scene;
  part: ScenicPart;
}

export function createMaterialLibrary(scene: THREE.Scene) {
  const cube = new THREE.BoxGeometry(1, 1, 1),
    cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  function material(c: string) {
    let m = materials.get(c);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 });
      materials.set(c, m);
    }
    return m;
  }
  function part(
    parent: THREE.Object3D,
    c: string,
    [x, y, z]: Vector,
    [sx, sy, sz]: Vector,
    geo: THREE.BufferGeometry = cube,
  ) {
    const mesh = new THREE.Mesh(geo, material(c));
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  }

  return {
    scene,
    part,
    cube,
    cylinder,
    material,
    disposeGeometry() {
      cube.dispose();
      cylinder.dispose();
    },
    disposeMaterials() {
      for (const m of materials.values()) m.dispose();
    },
  };
}

export type MaterialLibrary = ReturnType<typeof createMaterialLibrary>;
