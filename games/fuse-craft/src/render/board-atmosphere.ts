import { sampleNetworkPath } from "./network-path.js";
import { pointAlong } from "./neuron-art.js";
import { bloodTravel, heartbeat, vesselPoint } from "./vessels.js";
import {
  type LightField,
  type LightTransform,
  type Rgb,
} from "./light-field.js";
import type { BoardScene } from "./board-state.js";
import { decorKey, type LightSources } from "./board-lights.js";
type Ambient = { field: LightField; frameNow: number };
function roots({ field, frameNow }: Ambient, { rootPulses }: LightSources) {
  for (const root of rootPulses) {
    const t = (frameNow / 2200 + root.phase) % 1;
    if (t > 0.6) continue;
    const u = t / 0.6;
    const [x, y] = pointAlong(root.spine, u);
    field.addDecor(
      root.key,
      x,
      y,
      3.4,
      root.color,
      0.55 * Math.sin(u * Math.PI),
      6,
    );
  }
}
function bloodFlow({ field, frameNow }: Ambient, { cache }: BoardScene) {
  const beat = heartbeat(frameNow);
  const travel = bloodTravel(frameNow, 34);
  const blood: Rgb = [0.8, 0.1, 0.16];
  cache.vessels.forEach((v, i) => {
    const length = v.lengths[v.lengths.length - 1]!;
    const spacing = v.width > 3 ? 28 : 40;
    const count = Math.floor(length / spacing);
    const offset = (travel * (v.width > 3 ? 1 : 0.7) + i * 13) % spacing;
    const size = v.width + 1.2;
    for (let c = 0; c < count; c++) {
      const [x, y] = vesselPoint(v, c * spacing + offset);
      field.addDecor(
        decorKey(4, i * 1024 + c),
        x,
        y,
        size,
        blood,
        0.05 + 0.14 * beat,
        3,
      );
    }
  });
}
function resources({ field, frameNow }: Ambient, { deposits }: LightSources) {
  for (const d of deposits) {
    const t = frameNow / 1000 + d.index * 1.37;
    if (d.biomass) {
      // Three spores rise and drift from the pods, each on its own cycle.
      for (let k = 0; k < 3; k++) {
        const cycle = (t / 3.1 + k / 3) % 1;
        const x = d.x + Math.sin(t * 0.9 + k * 2.1) * 10 + (k - 1) * 8;
        const y = d.y - 16 - cycle * 34;
        const fade = Math.sin(cycle * Math.PI);
        field.addDecor(
          decorKey(5, d.index * 8 + k),
          x,
          y,
          2.4,
          [0.8, 1, 0.45],
          0.55 * fade,
          6,
        );
      }
    } else {
      // Sparkles blink at the crystal tips.
      for (let k = 0; k < 4; k++) {
        const blink = Math.max(0, Math.sin(t * (1.3 + k * 0.37) + k * 1.9));
        const sharp = blink ** 12;
        const angle = k * 1.6 + d.index;
        field.addDecor(
          decorKey(5, d.index * 8 + k),
          d.x + Math.cos(angle) * 12,
          d.y - 20 + Math.sin(angle) * 7,
          4.5,
          [1, 0.9, 1],
          0.9 * sharp,
          10,
        );
      }
    }
  }
}
function harvest({ field, frameNow }: Ambient, { mining }: LightSources) {
  for (const [i, m] of mining.entries()) {
    // A mote every ~0.9 s travels from the deposit into its miner.
    for (let k = 0; k < 2; k++) {
      const u = (frameNow / 1800 + m.phase + k / 2) % 1;
      const lift = Math.sin(u * Math.PI) * 10;
      const x = m.from[0] + (m.to[0] - m.from[0]) * u,
        y = m.from[1] + (m.to[1] - m.from[1]) * u - lift;
      field.addDecor(
        decorKey(6, i * 2 + k),
        x,
        y,
        3,
        m.color,
        0.7 * Math.sin(u * Math.PI),
        6,
      );
    }
  }
}
function drift(
  { field, frameNow }: Ambient,
  { cache }: BoardScene,
  { signals }: LightSources,
) {
  // A signal runs along every live axon, a spark with a soft halo.
  for (const signal of signals) {
    const t = (frameNow / 1500 + signal.phase) % 1;
    const { x, y } = sampleNetworkPath(signal.path, t);
    const fade = Math.sin(t * Math.PI);
    field.addDecor(signal.key, x, y, 9, signal.color, 0.3 * fade, 2.5);
    field.addDecor(signal.key, x, y, 2.6, [1, 1, 1], 0.85 * fade, 8);
  }
  for (const [i, spore] of cache.spores.entries()) {
    const t = frameNow / 1000;
    const x = spore.x + Math.sin(t * spore.speed + spore.phase) * 26;
    const y =
      spore.y +
      Math.cos(t * spore.speed * 0.7 + spore.phase) * 14 -
      ((t * spore.rise) % 60);
    const twinkle = 0.5 + 0.5 * Math.sin(t * 2.3 + spore.phase * 3);
    field.addDecor(
      decorKey(2, i),
      x,
      y,
      spore.size,
      spore.color,
      0.16 * twinkle,
      5,
    );
  }
}
export function drawLight(
  scene: BoardScene,
  sources: LightSources,
  frameNow: number,
  view: LightTransform,
) {
  const { cache, reducedMotion, light } = scene;
  const { arena, pools, glows } = sources;
  const field = cache.light;
  // Key light from the upper left (matching cast shadows) warms the arena.
  field.add(
    arena.width * 0.18,
    arena.height * 0.12,
    Math.max(arena.width, arena.height) * 0.75,
    [1, 0.82, 0.58],
    0.055,
    1,
  );
  // Each network spills its team colour onto the ground around it.
  for (const pool of pools)
    field.add(pool.x, pool.y, pool.size, pool.color, pool.alpha, 1.3);
  for (const g of glows) {
    const pulse = reducedMotion
      ? 1
      : 1 + g.swing * Math.sin(frameNow / g.period + g.phase);
    field.add(g.x, g.y, g.size, g.color, g.alpha * pulse, g.sharpness);
  }
  if (!reducedMotion) {
    const frame = { field, frameNow };
    drift(frame, scene, sources);
    roots(frame, sources);
    bloodFlow(frame, scene);
    resources(frame, sources);
    harvest(frame, sources);
  }
  field.step(frameNow, reducedMotion);
  light!.draw(field.instances, field.size, view);
}
