import { buildingFoot } from "./board-structures.js";
import { neighbors } from "../engine/map.js";
import { networkPath } from "./network-path.js";
import { hexCenter, boardSize } from "./projection.js";
import { type NeuronVisual } from "./neuron-art.js";
import { TEAM_PALETTES } from "./creep.js";
import { SPORE_POD } from "./spore-art.js";
import { buildingRoots } from "./building-roots.js";
import { POWERUP_STYLE } from "./powerup-art.js";
import { rgb, type Rgb } from "./light-field.js";
import type { BoardScene } from "./board-state.js";
/** A stable identity for a decorative light, so thinning keeps the same ones. */
export const decorKey = (kind: number, index: number) =>
  kind * 0x1000000 + (index & 0xffffff);

function lightSources({ width, world }: BoardScene) {
  // Emissive light for this render: glows, axon signals and drifting spores.
  type Glow = {
    x: number;
    y: number;
    size: number;
    color: Rgb;
    alpha: number;
    sharpness: number;
    period: number;
    phase: number;
    swing: number;
  };
  const glows: Glow[] = [];
  const arena = boardSize(width, world.map.height);
  const pools: {
    x: number;
    y: number;
    size: number;
    color: Rgb;
    alpha: number;
  }[] = [];
  /** Buildings feed the creep: light pulses run out along their roots. */
  const rootPulses: {
    spine: readonly (readonly [number, number])[];
    color: Rgb;
    phase: number;
    key: number;
  }[] = [];
  const deposits: { x: number; y: number; biomass: boolean; index: number }[] =
    [];
  const mining: {
    from: readonly [number, number];
    to: readonly [number, number];
    color: Rgb;
    phase: number;
  }[] = [];
  const signals: {
    path: ReturnType<typeof networkPath>;
    color: Rgb;
    phase: number;
    key: number;
  }[] = [];
  return { arena, glows, pools, rootPulses, deposits, mining, signals };
}
export type LightSources = ReturnType<typeof lightSources>;
function structureLights(
  { world, width, slotOf }: BoardScene,
  { rootPulses, pools, glows }: LightSources,
  neuronVisuals: ReadonlyMap<number, NeuronVisual>,
) {
  for (const s of world.structures) {
    const slot = slotOf(s.ownerId);
    const p = TEAM_PALETTES[slot]!;
    const { x, y } = hexCenter(width, s.cell);
    if (s.connected && s.kind !== "neuron")
      buildingRoots(
        x,
        y + buildingFoot,
        slot,
        s.cell * 7 + 3,
        s.kind === "brain" ? 1.3 : 1,
      ).spines.forEach((spine, i) =>
        rootPulses.push({
          spine,
          color: rgb(p.light),
          phase: (s.cell * 0.37 + i * 0.29) % 1,
          key: decorKey(3, s.cell * 16 + i),
        }),
      );
    if (s.connected)
      pools.push({
        x,
        y,
        size: s.kind === "brain" ? 170 : 80,
        color: rgb(p.glow),
        alpha: s.kind === "brain" ? 0.09 : 0.045,
      });
    addStructureGlow(glows, s, { x, y, slot }, neuronVisuals.get(s.cell));
  }
}
function addStructureGlow(
  glows: LightSources["glows"],
  s: BoardScene["world"]["structures"][number],
  { x, y, slot }: { x: number; y: number; slot: number },
  visual: NeuronVisual | undefined,
) {
  const p = TEAM_PALETTES[slot]!;
  const phase = (s.cell * 0.618) % (Math.PI * 2);
  const dim = s.connected ? 1 : 0.25;
  if (visual) {
    const n = visual.form.nucleus;
    glows.push({
      x: x + n.dx,
      y: y - 4 + n.dy,
      size: visual.form.radius * 2.6,
      color: rgb(p.mid),
      alpha: 0.26 * dim,
      sharpness: 3,
      period: 620,
      phase: visual.form.phase,
      swing: 0.35,
    });
  } else if (s.kind === "brain")
    glows.push({
      x,
      y: y - 44,
      size: 62,
      color: rgb(p.glow),
      alpha: 0.5 * dim,
      sharpness: 2.2,
      period: 1600,
      phase,
      swing: 0.3,
    });
  else {
    const isSpore = s.kind === "spore";
    glows.push({
      x,
      y: isSpore ? y + SPORE_POD.dy : y - 30,
      size: isSpore ? 26 : 30,
      color: rgb(p.glow),
      alpha: (isSpore ? 0.4 : 0.32) * dim,
      sharpness: 2.5,
      period: isSpore ? 520 : 1100,
      phase,
      swing: isSpore ? 0.45 : 0.25,
    });
  }
}
function mapLights(
  { world, width }: BoardScene,
  { glows, deposits, mining }: LightSources,
) {
  for (const p of world.powerups) {
    const { x, y } = hexCenter(width, p.cell);
    glows.push({
      x,
      y: y - 16,
      size: 34,
      color: rgb(POWERUP_STYLE[p.kind].color),
      alpha: 0.55,
      sharpness: 2.4,
      period: 380,
      phase: p.id,
      swing: 0.35,
    });
  }
  world.map.cells.forEach((cell, index) => {
    if (cell.terrain !== "deposit") return;
    const { x, y } = hexCenter(width, index);
    glows.push({
      x,
      y: y - 8,
      size: 30,
      color: rgb(cell.resourceKind === "biomass" ? "#b6f25c" : "#c48cff"),
      alpha: 0.2,
      sharpness: 2.2,
      period: 2300,
      phase: index,
      swing: 0.4,
    });
    deposits.push({ x, y, biomass: cell.resourceKind === "biomass", index });
    // Every connected neighbour mines this deposit; show the harvest flowing in.
    for (const n of neighbors(world.map, index)) {
      const miner = world.structures.find((s) => s.cell === n && s.connected);
      if (!miner) continue;
      const to = hexCenter(width, n);
      mining.push({
        from: [x, y - 10],
        to: [to.x, to.y - 6],
        color: rgb(cell.resourceKind === "biomass" ? "#c8ff6a" : "#d9a8ff"),
        phase: ((index * 31 + n * 17) % 100) / 100,
      });
    }
  });
}
function networkLights(
  { world, width, cache, slotOf }: BoardScene,
  { glows, signals }: LightSources,
) {
  for (const p of world.players)
    for (const q of p.queue)
      if (q.paid) {
        const { x, y } = hexCenter(width, q.cell);
        glows.push({
          x,
          y: y - 10,
          size: 26,
          color: rgb(TEAM_PALETTES[p.slot]!.light),
          alpha: 0.35,
          sharpness: 2.5,
          period: q.kind === "neuron" ? 420 : 900,
          phase: q.cell,
          swing: 0.45,
        });
      }
  for (const link of cache.links.querySelectorAll(
    ".network-link:not(.disconnected-link)",
  )) {
    const from = Number(link.getAttribute("data-from")),
      to = Number(link.getAttribute("data-to"));
    const owner = world.structures.find((s) => s.cell === from)?.ownerId;
    signals.push({
      path: networkPath(width, from, to),
      color: rgb(TEAM_PALETTES[owner ? slotOf(owner) : 0]!.light),
      phase: ((from * 7919 + to * 104729) % 1000) / 1000,
      key: decorKey(1, from * 1024 + to),
    });
  }
}
export function prepareLights(
  scene: BoardScene,
  neuronVisuals: Map<number, NeuronVisual>,
) {
  const sources = lightSources(scene);
  if (scene.light) {
    structureLights(scene, sources, neuronVisuals);
    mapLights(scene, sources);
    networkLights(scene, sources);
  }
  return sources;
}
