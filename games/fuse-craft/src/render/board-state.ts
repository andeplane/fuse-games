import { type NeuronMemo } from "./board-structures.js";
import { backdropMarkup, terrainMarkup } from "./board-terrain.js";
import { type Sprites } from "./svg-sprite.js";
import { type BuildingSprites } from "./sprite-raster.js";
import { type TickEffectState } from "./tick-effects.js";
import { hexPoints, boardSize } from "./projection.js";
import { seededRandom } from "./neuron-form.js";
import { TEAM_PALETTES } from "./creep.js";
import { CreepLayer } from "./creep-layer.js";
import { KeyedLayer } from "./keyed-layer.js";
import { vesselNetwork, type Vessel } from "./vessels.js";
import { LightField, type LightRenderer, type Rgb } from "./light-field.js";
import type { World } from "../engine/types.js";
import { addBoardDefinitions } from "./board-definitions.js";
export const ns = "http://www.w3.org/2000/svg";
export const colors = TEAM_PALETTES.map((p) => p.glow);
export interface BoardCache extends TickEffectState {
  light: LightField;
  key: string;
  particleLayer: SVGGElement;
  movers: Map<string, SVGGElement>;
  structures: SVGGElement;
  /** Structure and construction-site elements, one per item, reused when unchanged. */
  structureItems: KeyedLayer;
  castShadows: SVGGElement;
  links: SVGGElement;
  queues: SVGGElement;
  powerups: SVGGElement;
  selection: SVGPolygonElement;
  firingRange: SVGGElement;
  territory: SVGGElement;
  terrainObjects: SVGElement[];
  /** First presentation time of structures, dendrites and links; -Infinity when present at load. */
  born: Map<string, number>;
  creep: CreepLayer;
  /** Vein markup per connected structure; recomputed only when it changes. */
  veins: Map<string, string>;
  /** Neuron forms by cell, team and neighbours, reused while unchanged. */
  memo: { neurons: NeuronMemo };
  fresh: boolean;
  spores: readonly Spore[];
  vessels: readonly Vessel[];
}
function hashText(text: string): number {
  let hash = 2166136261;
  for (const c of text) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return hash >>> 0;
}
interface Spore {
  x: number;
  y: number;
  size: number;
  speed: number;
  rise: number;
  phase: number;
  color: Rgb;
}
/** Drifting motes of light over the whole arena; fixed per match. */
function sporesFor(size: { width: number; height: number }, seed: string) {
  const random = seededRandom(hashText(seed));
  return Array.from(
    { length: Math.round((size.width * size.height) / 9000) },
    () => ({
      x: random() * size.width,
      y: random() * size.height,
      size: 1.4 + random() * 2.2,
      speed: 0.15 + random() * 0.35,
      rise: 2 + random() * 5,
      phase: random() * Math.PI * 2,
      color: (random() < 0.6 ? [0.7, 0.95, 1] : [0.8, 1, 0.7]) as Rgb,
    }),
  );
}
const caches = new WeakMap<SVGSVGElement, BoardCache>();
function layer(svg: SVGSVGElement, className: string): SVGGElement {
  const element = svg.ownerDocument.createElementNS(ns, "g");
  element.setAttribute("class", className);
  svg.append(element);
  return element;
}

export interface BoardOptions {
  selected: number | null;
  debug: boolean;
  reducedMotion: boolean;
  now: number;
  sprites?: Sprites;
  buildingSprites?: BuildingSprites;
  light?: LightRenderer;
}

function buildBoard(
  svg: SVGSVGElement,
  world: Readonly<World>,
  key: string,
  debug: boolean,
  sprites: Sprites,
): BoardCache {
  const { width, height } = world.map;
  svg.replaceChildren();
  const size = boardSize(width, height);
  svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
  svg.setAttribute("role", "img");
  const backdrop = layer(svg, "backdrop-layer");
  backdrop.setAttribute("pointer-events", "none");
  const vessels = vesselNetwork(size, hashText(world.map.id));
  backdrop.innerHTML = backdropMarkup(sprites, size, vessels);
  addBoardDefinitions(backdrop, colors);
  const terrain = layer(svg, "terrain-layer");
  terrain.innerHTML = terrainMarkup(world, sprites);
  const terrainObjects = [
    ...terrain.querySelectorAll<SVGElement>(".terrain-object"),
  ];
  const territory = layer(svg, "territory-layer");
  const firingRange = layer(svg, "firing-range-layer");
  firingRange.setAttribute("aria-hidden", "true");
  const castShadows = layer(svg, "cast-shadow-layer");
  const links = layer(svg, "link-layer"),
    queues = layer(svg, "queue-layer"),
    powerups = layer(svg, "powerup-layer"),
    groundEffects = layer(svg, "ground-effect-layer"),
    particleLayer = layer(svg, "particle-layer"),
    structures = layer(svg, "structure-layer");
  const effectLayer = layer(svg, "effect-layer");
  for (const decorative of [
    territory,
    powerups,
    firingRange,
    castShadows,
    links,
    groundEffects,
    particleLayer,
    effectLayer,
  ])
    decorative.setAttribute("pointer-events", "none");
  if (debug)
    layer(svg, "debug-grid").innerHTML = world.map.cells
      .map((_, i) => `<polygon points="${hexPoints(width, i)}"/>`)
      .join("");
  const selection = svg.ownerDocument.createElementNS(ns, "polygon");
  selection.setAttribute("class", "selected-hex");
  // Selection belongs on the ground plane, below the building silhouette.
  svg.insertBefore(selection, structures);
  return {
    key,
    tick: world.tick,
    links,
    queues,
    powerups,
    structures,
    structureItems: new KeyedLayer(structures),
    castShadows,
    particleLayer,
    effectLayer,
    groundEffects,
    arrivalAt: new Map(),
    selection,
    firingRange,
    movers: new Map(),
    prior: new Map(),
    pulses: [],
    territory,
    terrainObjects,
    recoil: new Map(),
    weaponKinds: new Map(),
    born: new Map(),
    creep: new CreepLayer(territory, size),
    veins: new Map(),
    memo: { neurons: new Map() },
    fresh: true,
    light: new LightField(),
    spores: sporesFor(size, `${world.matchId}`),
    vessels,
  };
}

export function boardScene(
  svg: SVGSVGElement,
  world: Readonly<World>,
  options: BoardOptions,
) {
  const {
    debug,
    sprites = {},
    selected,
    buildingSprites,
    light,
    reducedMotion,
    now,
  } = options;
  const width = world.map.width,
    height = world.map.height;
  const key = JSON.stringify([
    world.matchId,
    world.map,
    debug,
    Object.keys(sprites),
  ]);
  let cached = caches.get(svg);
  if (!cached || cached.key !== key || world.tick < cached.tick) {
    cached = buildBoard(svg, world, key, debug, sprites);
    caches.set(svg, cached);
  }
  const cache = cached;
  const slotOf = (owner: string) =>
    world.players.find((p) => p.id === owner)?.slot ?? 0;

  return {
    svg,
    world,
    cache,
    width,
    height,
    slotOf,
    sprites,
    selected,
    buildingSprites,
    light,
    reducedMotion,
    now,
  };
}
export type BoardScene = ReturnType<typeof boardScene>;
