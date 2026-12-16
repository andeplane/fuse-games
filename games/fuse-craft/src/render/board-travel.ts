import { image, type Sprites } from "./svg-sprite.js";
import {
  networkPath,
  networkPathMarkup,
  sampleNetworkPath,
} from "./network-path.js";
import { TEAM_PALETTES } from "./creep.js";
import { rgb } from "./light-field.js";
import type { World } from "../engine/types.js";
import { colors, ns, type BoardScene } from "./board-state.js";
type Moving = {
  kind?: "pulse" | "heavy" | "swift";
  key: string;
  slot: number;
  builder: boolean;
  from: number;
  to: number;
  departedAt: number;
  arrivesAt: number;
};

function journeys(world: Readonly<World>) {
  const moving: Moving[] = world.particles
    .filter((p) => p.mode === "transit")
    .map((p) => ({
      key: `p${p.id}`,
      kind: p.kind,
      slot: world.players.find((o) => o.id === p.ownerId)?.slot ?? 0,
      builder: false,
      from: p.from,
      to: p.to,
      departedAt: p.departedAt,
      arrivesAt: p.arrivesAt,
    }));
  for (const p of world.players)
    if (p.alive && p.worker.mode !== "recovering" && p.worker.mode !== "idle") {
      const w = p.worker,
        movingEdge =
          (w.mode === "outbound" || w.mode === "returning") &&
          w.arrivesAt > world.tick;
      moving.push({
        key: `w${p.id}`,
        slot: p.slot,
        builder: true,
        from: movingEdge ? w.from : w.cell,
        to: movingEdge ? w.to : w.cell,
        departedAt: w.departedAt,
        arrivesAt: w.arrivesAt,
      });
    }
  return moving;
}
function moverGlyph(svg: SVGSVGElement, sprites: Sprites, m: Moving) {
  const element = svg.ownerDocument.createElementNS(ns, "g");
  element.setAttribute(
    "class",
    m.builder ? "builder-particle" : `attack-particle particle-${m.kind}`,
  );
  element.style.setProperty("--team", colors[m.slot]!);
  element.innerHTML = `<path class="particle-trail"/><g class="moving-glyph">${image(sprites, m.builder ? "particle-builder" : "particle-attack", 0, 0, m.builder ? 24 : 16) || `<circle r="${m.builder ? 5 : 3}" fill="${colors[m.slot]}"/>`}</g>`;
  return element;
}
function syncMovers(
  svg: SVGSVGElement,
  cache: BoardScene["cache"],
  sprites: Sprites,
  moving: Moving[],
) {
  const keys = new Set(moving.map((m) => m.key));
  for (const [id, element] of cache.movers)
    if (!keys.has(id)) {
      element.remove();
      cache.movers.delete(id);
    }
  for (const m of moving)
    if (!cache.movers.has(m.key)) {
      const element = moverGlyph(svg, sprites, m);
      cache.particleLayer.append(element);
      cache.movers.set(m.key, element);
    }
}
export function prepareTravel(
  { svg, cache, world, width, now, reducedMotion, light }: BoardScene,
  sprites: Sprites,
) {
  const moving = journeys(world);
  syncMovers(svg, cache, sprites, moving);
  const elements = moving.map((m) => ({
    m,
    path: networkPath(width, m.from, m.to),
    glyph: cache.movers
      .get(m.key)!
      .querySelector<SVGGElement>(".moving-glyph")!,
    trail: cache.movers
      .get(m.key)!
      .querySelector<SVGPathElement>(".particle-trail")!,
  }));
  return (frameNow: number) => {
    const visualTick =
      world.tick +
      (reducedMotion ? 0 : Math.max(0, Math.min(1, (frameNow - now) / 50)));
    for (const { m, glyph, trail, path } of elements) {
      const fraction = Math.max(
        0,
        Math.min(
          1,
          (visualTick - m.departedAt) / Math.max(1, m.arrivesAt - m.departedAt),
        ),
      );
      const { x, y, dx, dy } = sampleNetworkPath(path, fraction);
      const direction = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (light) {
        const color = rgb(TEAM_PALETTES[m.slot]!.glow);
        cache.light.addTransient(x, y, m.builder ? 12 : 9, color, 0.45, 2.5);
        cache.light.addTransient(x, y, 3, [1, 1, 1], 0.8, 8);
      }
      glyph.setAttribute(
        "transform",
        `translate(${x} ${y}) rotate(${direction})`,
      );
      const tail = Math.max(0, fraction - 0.2);
      trail.setAttribute(
        "d",
        reducedMotion ? "" : networkPathMarkup(path, tail, fraction),
      );
    }
  };
}
