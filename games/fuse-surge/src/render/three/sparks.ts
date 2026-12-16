import * as THREE from "three";
import { box, tint } from "./kit.js";

const SPARKS = 320;
interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  ms: number;
  size: number;
  spin: number;
}
function updateSpark(p: Spark, dtMs: number, placing: THREE.Object3D) {
  const dt = dtMs / 1000;
  p.vy -= p.gravity * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  const left = 1 - p.life / p.ms;
  placing.position.set(p.x, p.y, p.z);
  placing.rotation.set(p.spin + p.life / 90, p.spin, 0);
  placing.scale.setScalar(left > 0 ? p.size * Math.min(1, left * 2) : 0);
  placing.updateMatrix();
}

interface Burst {
  x: number;
  y: number;
  z: number;
  count: number;
  color: string;
  speed: number;
  lift?: number;
  gravity?: number;
  size?: number;
}
export function createSparks(random: () => number) {
  let theme: { bloom: number };
  let sparks: THREE.InstancedMesh;
  const flying: Spark[] = [];

  /** Sparks still in the air, and whether the last frame had any (their last matrices still need sending). */
  let nextSpark = 0,
    alive = 0,
    settling = false;
  const placing = new THREE.Object3D();

  function build(scene: THREE.Scene, nextTheme: { bloom: number }) {
    theme = nextTheme;
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
    material.toneMapped = false;
    sparks = new THREE.InstancedMesh(box(1, 1, 1), material, SPARKS);
    sparks.frustumCulled = false;
    sparks.setColorAt(0, new THREE.Color(0xffffff));
    flying.length = 0;
    alive = 0;
    for (let i = 0; i < SPARKS; i++) {
      placing.scale.setScalar(0);
      placing.updateMatrix();
      sparks.setMatrixAt(i, placing.matrix);
    }
    scene.add(sparks);
  }
  function burst({
    x,
    y,
    z,
    count,
    color,
    speed,
    lift = 0,
    gravity = 9,
    size = 0.05,
  }: Burst) {
    const paint = sparkColor(color, theme.bloom);
    for (let i = 0; i < count; i++) {
      const turn = random() * Math.PI * 2,
        tilt = (random() - 0.5) * Math.PI,
        v = speed * (0.35 + random() * 0.65);
      const index = nextSpark++ % SPARKS;
      const before = flying[index];
      if (!before || before.life >= before.ms) alive++;
      flying[index] = {
        x,
        y,
        z,
        vx: Math.cos(turn) * Math.cos(tilt) * v,
        vy: Math.sin(tilt) * v + lift,
        vz: Math.sin(turn) * Math.cos(tilt) * v,
        gravity,
        life: 0,
        ms: 300 + random() * 450,
        size: size * (0.6 + random() * 0.8),
        spin: random() * 6,
      };
      sparks.setColorAt(index, paint);
    }
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  }

  function update(dtMs: number) {
    for (let index = 0; alive > 0 && index < flying.length; index++) {
      const p = flying[index];
      if (!p || p.life >= p.ms) continue;
      p.life += dtMs;
      if (p.life >= p.ms) alive--;
      updateSpark(p, dtMs, placing);
      sparks.setMatrixAt(index, placing.matrix);
    }
    if (alive > 0 || settling) sparks.instanceMatrix.needsUpdate = true;
    settling = alive > 0;
  }
  return { build, burst, update };
}
function sparkColor(color: string, bloom: number) {
  return tint(color).multiplyScalar(bloom > 0 ? 1.8 : 1);
}
