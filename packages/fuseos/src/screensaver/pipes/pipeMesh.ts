import {
  Color,
  CylinderGeometry,
  Material,
  Mesh,
  MeshPhongMaterial,
  Object3D,
  Quaternion,
  Scene,
  SphereGeometry,
  Texture,
  Vector3,
} from "three";
import { TeapotGeometry } from "three/examples/jsm/geometries/TeapotGeometry.js";
import type { JointChances, PipeState, Random, Vec3 } from "./pipesModel";
import {
  createPipeState,
  PipeGrid,
  random,
  randomCell,
  randomInteger,
  stepPipe,
} from "./pipesModel";
const PIPE_RADIUS = 0.2;
const BALL_RADIUS = PIPE_RADIUS * 1.5;
const TEAPOT_SIZE = BALL_RADIUS;
const UP = new Vector3(0, 1, 0);
/** One pipe: its material, its meshes under one Object3D and the cell it is growing from. */
export class Pipe {
  readonly object3d = new Object3D();
  meshes = 0;
  teapots = 0;
  private readonly material: Material;
  private readonly state: PipeState;
  private readonly geometries: { dispose(): void }[] = [];

  constructor(
    scene: Scene,
    private readonly grid: PipeGrid,
    private readonly rng: Random,
    private readonly chances: JointChances,
    texture: Texture | undefined,
  ) {
    const color = randomInteger(rng, 0, 0xffffff);
    this.material = texture
      ? new MeshPhongMaterial({
          map: texture,
          specular: 0xa9fcff,
          shininess: 100,
        })
      : new MeshPhongMaterial({
          specular: 0xa9fcff,
          color,
          emissive: new Color(color).multiplyScalar(0.3),
          shininess: 100,
        });
    scene.add(this.object3d);
    const start = randomCell(rng);
    this.state = createPipeState(start);
    grid.take(start);
    this.ball(start);
  }

  update(): void {
    const step = stepPipe(this.rng, this.state, this.grid, this.chances);
    if (!step) return;
    if (step.joint === "teapot") this.teapot(step.from);
    else if (step.joint === "ball") this.ball(step.from);
    else if (step.joint === "elbow") this.elbow(step.from);
    this.segment(step.from, step.to);
  }

  private add(mesh: Mesh): void {
    this.geometries.push(mesh.geometry);
    this.object3d.add(mesh);
    this.meshes += 1;
  }

  private segment(from: Vec3, to: Vec3): void {
    const start = new Vector3(...from);
    const delta = new Vector3(...to).sub(start);
    const geometry = new CylinderGeometry(
      PIPE_RADIUS,
      PIPE_RADIUS,
      delta.length(),
      10,
      4,
      true,
    );
    const mesh = new Mesh(geometry, this.material);
    mesh.quaternion.copy(
      new Quaternion().setFromUnitVectors(UP, delta.clone().normalize()),
    );
    mesh.position.copy(start).add(delta.multiplyScalar(0.5));
    this.add(mesh);
  }

  private ball(at: Vec3): void {
    const mesh = new Mesh(new SphereGeometry(BALL_RADIUS, 8, 8), this.material);
    mesh.position.set(...at);
    this.add(mesh);
  }

  /** Not a true elbow: a sphere the pipe's own radius, so it rounds the corner without sticking out (as upstream). */
  private elbow(at: Vec3): void {
    const mesh = new Mesh(new SphereGeometry(PIPE_RADIUS, 8, 8), this.material);
    mesh.position.set(...at);
    this.add(mesh);
  }

  private teapot(at: Vec3): void {
    const mesh = new Mesh(
      new TeapotGeometry(TEAPOT_SIZE, 6, true, true, true, true, true),
      this.material,
    );
    mesh.position.set(...at);
    mesh.rotation.set(
      (Math.floor(random(this.rng, 0, 50)) * Math.PI) / 2,
      (Math.floor(random(this.rng, 0, 50)) * Math.PI) / 2,
      (Math.floor(random(this.rng, 0, 50)) * Math.PI) / 2,
    );
    this.teapots += 1;
    this.add(mesh);
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.material.dispose();
  }
}
