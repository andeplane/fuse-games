import {
  buildingFoot,
  shadowMarkup,
  structureArtwork,
  structureItems,
} from "./board-structures.js";
import { attackCells, planSupport } from "../engine/catalog.js";
import { addTickEffects, weaponKey } from "./tick-effects.js";
import { hexCenter, hexPoints } from "./projection.js";
import { type NeuronVisual } from "./neuron-art.js";
import { CREEP_RADIUS, TEAM_PALETTES, veinMarkup } from "./creep.js";
import { type CreepSource } from "./creep-layer.js";
import { arrangeChildren } from "./keyed-layer.js";
import { powerupMarkup } from "./powerup-art.js";
import { colors, ns, type BoardScene } from "./board-state.js";
import { linkMarkup, constructionItems } from "./board-construction.js";
function setMarkup(element: SVGElement, markup: string): void {
  if (element.getAttribute("data-markup") === markup) return;
  element.innerHTML = markup;
  element.setAttribute("data-markup", markup);
}
export function trackGrowth({ cache, now }: BoardScene) {
  // Anything present when the board is built is already grown; later arrivals grow in.
  const initial = cache.fresh;
  cache.fresh = false;
  const seen = new Set<string>();
  const bornAt = (key: string) => {
    seen.add(key);
    let born = cache.born.get(key);
    if (born === undefined) {
      born = initial ? Number.NEGATIVE_INFINITY : now;
      cache.born.set(key, born);
    }
    return born;
  };
  return {
    bornAt,
    initial,
    prune() {
      for (const key of cache.born.keys())
        if (!seen.has(key)) cache.born.delete(key);
    },
  };
}
export type Growth = ReturnType<typeof trackGrowth>;
export function paintTerritory(
  { world, cache, width, slotOf, now }: BoardScene,
  { initial, bornAt }: Growth,
) {
  const creepSources: CreepSource[] = [];
  const creepDetails = new Map<number, string>(
    world.players.map((p) => [p.slot, ""]),
  );
  const veins = new Map<string, string>();
  for (const s of world.structures) {
    const slot = slotOf(s.ownerId);
    const { x, y } = hexCenter(width, s.cell);
    const radius = CREEP_RADIUS[s.kind] * (s.connected ? 1 : 0.55);
    bornAt(`s${s.id}`);
    creepSources.push({ key: `s${s.id}`, slot, x, y, radius });
    if (!s.connected) continue;
    const key = `${s.id}:${s.cell}:${slot}:${s.kind}`;
    const detail =
      cache.veins.get(key) ??
      `<ellipse class="creep-sheen" cx="${x - radius * 0.12}" cy="${y - 2}" rx="${radius * 0.78}" ry="${radius * 0.5}" fill="url(#nd-creep-sheen-${slot})"/>` +
        `<g class="creep-veins">${veinMarkup(x, y, radius, s.id * 31 + slot)}</g>` +
        (s.kind === "brain"
          ? `<ellipse class="creep-ripple" cx="${x}" cy="${y + 2}" data-reach="${radius * 2.2}" fill="none" stroke="${TEAM_PALETTES[slot]?.light}" opacity="0"/>`
          : "");
    veins.set(key, detail);
    creepDetails.set(slot, creepDetails.get(slot) + detail);
  }
  cache.veins = veins;
  for (const p of world.players)
    for (const q of p.queue)
      if (q.paid) {
        const { x, y } = hexCenter(width, q.cell);
        creepSources.push({
          key: `q${p.slot}:${q.cell}`,
          slot: p.slot,
          x,
          y,
          radius:
            CREEP_RADIUS.site *
            (0.45 + 0.55 * (q.progress / Math.max(1, q.duration))),
        });
      }
  cache.creep.update(creepSources, creepDetails, initial, now);
}
export function markSelection({
  svg,
  cache,
  reducedMotion,
  world,
  selected,
  width,
  height,
}: BoardScene) {
  svg.setAttribute("data-reduced-motion", String(reducedMotion));
  svg.setAttribute(
    "aria-label",
    `${width} by ${height} hex map. Selected hex ${selected ?? "none"}.`,
  );
  cache.selection.setAttribute(
    "points",
    selected === null ? "" : hexPoints(width, selected),
  );
  const selectedWeapon = world.structures.find((s) => s.cell === selected);
  setMarkup(
    cache.firingRange,
    selectedWeapon
      ? [...attackCells(world.map, selectedWeapon.cell, selectedWeapon.kind)]
          .filter(
            (cell) =>
              cell !== selected && world.map.cells[cell]?.terrain === "open",
          )
          .sort((a, b) => a - b)
          .map(
            (cell) =>
              `<polygon class="firing-range-cell" data-range-cell="${cell}" points="${hexPoints(width, cell)}"/>`,
          )
          .join("")
      : "",
  );
  setMarkup(cache.links, linkMarkup(world));
}
function queueMarkers({ cache, world, width }: BoardScene) {
  setMarkup(
    cache.queues,
    world.players
      .flatMap((p) => {
        // A plan nothing built or queued reaches would wait forever; mark it
        // apart from a line that grows plan by plan.
        const support = p.queue.some((q) => !q.paid)
          ? planSupport(world, p)
          : null;
        return p.queue.map((q, i) => {
          const { x, y } = hexCenter(width, q.cell);
          const unsupported = !q.paid && support?.get(q.cell) === "unsupported";
          return `<g class="queue-mark${unsupported ? " queue-unsupported" : ""}" data-cell="${q.cell}" style="--team:${colors[p.slot]}">${unsupported ? "<title>Not connected: waits until the network reaches a neighbouring hex</title>" : ""}${q.paid ? `<circle class="site-progress" cx="${x}" cy="${y}" r="24" pathLength="1" stroke-dasharray="${q.progress / Math.max(1, q.duration)} 1"/>` : ""}<circle cx="${x}" cy="${y}" r="24"/><text x="${x}" y="${y + 5}" text-anchor="middle">${i + 1}</text></g>`;
        });
      })
      .join(""),
  );
  setMarkup(
    cache.powerups,
    world.powerups
      .map((p) => {
        const { x, y } = hexCenter(width, p.cell);
        // Blink through the last five seconds before it fades away.
        return powerupMarkup(
          p.kind,
          p.cell,
          x,
          y,
          p.expiresAt - world.tick <= 100,
        );
      })
      .join(""),
  );
}
function arrangeStructures({ cache }: BoardScene, items: Element[]) {
  // Solid silhouettes (structures, sites, terrain objects and persistent
  // wrecks) share ground-depth ordering; smoke/sparks remain above it. Other
  // items (cocoons) sit beneath them. Only out-of-place elements move, since
  // moving a node restarts its animations.
  const isBody = (element: Element) =>
    element.classList.contains("structure") ||
    element.classList.contains("construction-body");
  const bodies = [
    ...items.filter(isBody),
    ...cache.terrainObjects,
    ...cache.pulses.flatMap((p) => (p.body ? [p.body] : [])),
  ]
    .map((element) => ({
      element,
      depth: Number(
        element.getAttribute("data-cell") ?? element.getAttribute("data-depth"),
      ),
    }))
    .sort((a, b) => a.depth - b.depth)
    .map((body) => body.element);
  arrangeChildren(cache.structures, [
    ...items.filter((element) => !isBody(element)),
    ...bodies,
  ]);
}
export function updateStructures(scene: BoardScene, scale: number | null) {
  const {
    cache,
    svg,
    world,
    buildingSprites,
    light,
    now,
    reducedMotion,
    width,
  } = scene;
  let { sprites } = scene;
  if (scale !== null && buildingSprites)
    sprites = buildingSprites.resolve(
      scale,
      world.players.map((player) => player.slot),
    );
  setMarkup(cache.castShadows, shadowMarkup(world, sprites));
  const neuronVisuals = new Map<number, NeuronVisual>();
  // Only structures and sites whose markup changed are re-parsed.
  const items = cache.structureItems.sync([
    ...structureItems(world, sprites, neuronVisuals, cache.memo),
    ...constructionItems(world, sprites),
  ]);
  queueMarkers(scene);
  const currentKinds = new Map(
    world.structures.map(({ ownerId, cell, kind }) => [
      weaponKey(ownerId, cell),
      kind,
    ]),
  );
  if (world.tick !== cache.tick && !reducedMotion) {
    const document = svg.ownerDocument;
    addTickEffects(cache, {
      document,
      world,
      currentKinds,
      now,
      light: light ? cache.light : undefined,
      wreck(kind, cell, slot, { x, y }) {
        const artwork = document.createElementNS(ns, "g");
        artwork.innerHTML = structureArtwork(width, cell, kind, slot, sprites);
        return { artwork, foot: { x, y: y + buildingFoot } };
      },
    });
  }
  arrangeStructures(scene, items);
  cache.prior = new Map(
    world.particles
      .filter((p) => p.mode === "transit")
      .map((p) => [p.id, p.to]),
  );
  cache.tick = world.tick;
  cache.weaponKinds = currentKinds;
  return { sprites, neuronVisuals };
}
