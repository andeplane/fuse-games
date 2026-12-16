import * as THREE from "three";
import type { WorldView } from "../engine/view.js";
import { buildProps } from "./props.js";
import {
  WATER_Y,
  DECK_Y,
  hash,
  distanceTo,
  heightAt,
  wet,
  terrainBuffers,
  terrainChunks,
  BIG_MAP,
  type HeightField,
} from "./terrain.js";

interface GroundContext {
  world: WorldView;
  field: HeightField;
  matchGroup: THREE.Group;
  sandNormal: THREE.DataTexture;
  waterNormal: THREE.DataTexture;
  own<T extends { dispose(): void }>(thing: T): T;
}
/** Build the shared terrain and fixed scenery for one match, returning the surfaces for picking. */
export function addGround(ctx: GroundContext): THREE.Mesh[] {
  const { world, field } = ctx;
  const buffers = terrainBuffers(field, 7, world);
  const geo = ctx.own(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(buffers.positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(buffers.colors, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(buffers.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
  geo.computeVertexNormals();
  const sand = ctx.own(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap: ctx.sandNormal,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.95,
      metalness: 0,
    }),
  );
  // One mesh per chunk over the shared vertices and normals, each boxed by its own extent so it culls alone.
  const ground = terrainChunks(field).map((chunk) => {
    const part = ctx.own(new THREE.BufferGeometry());
    for (const name of ["position", "color", "uv", "normal"])
      part.setAttribute(name, geo.getAttribute(name));
    part.setIndex(new THREE.BufferAttribute(chunk.indices, 1));
    part.boundingBox = new THREE.Box3(
      new THREE.Vector3(chunk.x0, -3, chunk.z0),
      new THREE.Vector3(chunk.x1, 3, chunk.z1),
    );
    part.boundingSphere = part.boundingBox.getBoundingSphere(
      new THREE.Sphere(),
    );
    const mesh = new THREE.Mesh(part, sand);
    mesh.receiveShadow = mesh.castShadow = true;
    return mesh;
  });
  const W = world.width,
    H = world.height;
  // The river reflects the sky; foam lightens and thickens it within half a tile of a bank.
  // Two water cells a tile on a small map, one on a big one (the foam is per vertex).
  const per = W * H > BIG_MAP ? 1 : 2;
  const waterGeo = ctx.own(
    new THREE.PlaneGeometry(W, H, W * per, H * per)
      .rotateX(-Math.PI / 2)
      .translate(W / 2, WATER_Y, H / 2),
  );
  const wp = waterGeo.getAttribute("position"),
    foam = new Float32Array(wp.count * 4);
  for (let i = 0; i < wp.count; i++) {
    const f =
      Math.max(
        0,
        1 -
          distanceTo(world, wp.getX(i), wp.getZ(i), (c) => !wet(c), 0.6) / 0.6,
      ) ** 2;
    foam.set(
      [0.11 + 0.75 * f, 0.24 + 0.66 * f, 0.27 + 0.6 * f, 0.8 + 0.18 * f],
      i * 4,
    );
  }
  waterGeo.setAttribute("color", new THREE.BufferAttribute(foam, 4));
  const water = new THREE.Mesh(
    waterGeo,
    ctx.own(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.06,
        metalness: 0.1,
        normalMap: ctx.waterNormal,
        normalScale: new THREE.Vector2(0.4, 0.4),
        transparent: true,
        envMapIntensity: 1.6,
      }),
    ),
  );
  water.receiveShadow = true;
  ctx.waterNormal.repeat.set(W / 4, H / 4);
  // An apron of plain desert around the map, so a camera at the edge sees ground rather than haze.
  const outer = new THREE.Shape(
    [
      [-80, -80],
      [W + 80, -80],
      [W + 80, H + 80],
      [-80, H + 80],
    ].map(([x, z]) => new THREE.Vector2(x, z)),
  );
  outer.holes.push(
    new THREE.Path(
      [
        [0, 0],
        [0, H],
        [W, H],
        [W, 0],
      ].map(([x, z]) => new THREE.Vector2(x, z)),
    ),
  );
  const apron = new THREE.Mesh(
    ctx.own(
      new THREE.ShapeGeometry(outer).rotateX(Math.PI / 2).translate(0, 0.1, 0),
    ),
    ctx.own(
      new THREE.MeshStandardMaterial({
        color: 0xb89466,
        roughness: 1,
        side: THREE.DoubleSide,
      }),
    ),
  );
  apron.receiveShadow = true;
  ctx.matchGroup.add(...ground, water, apron);
  addScenery(ctx);
  return ground;
}
function addScenery(ctx: GroundContext) {
  const { world, field } = ctx;
  const { rocks, pebbles, planks } = scatter(world);
  const stone = ctx.own(
    new THREE.MeshStandardMaterial({
      color: 0x8a7866,
      roughness: 0.9,
      flatShading: true,
    }),
  );
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    s = new THREE.Vector3();
  const stones = (list: [number, number, number][], detail: number) => {
    const geo = ctx.own(new THREE.IcosahedronGeometry(0.55, detail));
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const k =
        0.75 +
        0.5 *
          hash(
            Math.round(pos.getX(i) * 50),
            Math.round(pos.getY(i) * 50 + pos.getZ(i) * 7),
            3,
          );
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k);
    }
    geo.computeVertexNormals();
    const mesh = ctx.own(new THREE.InstancedMesh(geo, stone, list.length));
    list.forEach(([x, z, size], i) => {
      q.setFromAxisAngle(v.set(0, 1, 0), size * 40);
      m.compose(
        v.set(
          x,
          size < 0.5 ? heightAt(field, x, z) : 0.1 + (size - 0.8) / 3,
          z,
        ),
        q,
        s.setScalar(size),
      );
      mesh.setMatrixAt(i, m);
    });
    mesh.receiveShadow = true;
    return mesh;
  };
  const rockMesh = stones(rocks, 1),
    pebbleMesh = stones(pebbles, 0);
  const plankMesh = ctx.own(
    new THREE.InstancedMesh(
      ctx.own(new THREE.BoxGeometry(1, 0.06, 0.2)),
      ctx.own(
        new THREE.MeshStandardMaterial({ color: 0x7a5432, roughness: 0.85 }),
      ),
      planks.length * 4,
    ),
  );
  planks.forEach(([x, y, across], i) => {
    q.setFromAxisAngle(v.set(0, 1, 0), across ? Math.PI / 2 : 0);
    for (let k = 0; k < 4; k++) {
      const o = (k + 0.5) / 4;
      m.compose(
        v.set(
          across ? x + o : x + 0.5,
          DECK_Y - 0.03,
          across ? y + 0.5 : y + o,
        ),
        q,
        s.setScalar(1),
      );
      plankMesh.setMatrixAt(i * 4 + k, m);
    }
  });
  rockMesh.castShadow = plankMesh.castShadow = plankMesh.receiveShadow = true;
  const props = ctx.own(
    buildProps(world.terrain, (x, z) => heightAt(field, x, z)),
  );
  ctx.matchGroup.add(rockMesh, pebbleMesh, plankMesh, props.group);
}

function scatter(world: WorldView) {
  // Rocks, pebbles and bridge planks: one instanced mesh each, filled once.
  // Pebbles strewn over a fifth of the open sand, a few to a tile: thousands on a big map, so they take a coarser
  // stone than the rocks and cast no shadow (too small to see), each of which would multiply their triangles.
  const rocks: [number, number, number][] = [],
    pebbles: [number, number, number][] = [],
    planks: [number, number, boolean][] = [];
  world.terrain.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === "#") rocks.push([x + 0.5, y + 0.5, 0.8 + hash(x, y, 9) * 0.6]);
      if (c === "." && hash(x, y, 4) < 0.12)
        for (let k = 0; k < 2; k++)
          pebbles.push([
            x + hash(x, y, 20 + k),
            y + hash(x, y, 30 + k),
            0.08 + hash(x, y, 40 + k) * 0.14,
          ]);
      if (c === "=")
        planks.push([x, y, row[x - 1] !== "~" && row[x + 1] !== "~"]);
    }),
  );
  return { rocks, pebbles, planks };
}
