import {
  buildingSize,
  neuronNeighbours,
  structureArtwork,
} from "./board-structures.js";
import { type Sprites } from "./svg-sprite.js";
import { STRUCTURES } from "../engine/catalog.js";
import { neighbors } from "../engine/map.js";
import { networkPath, networkPathMarkup } from "./network-path.js";
import { constructionMarkup } from "./construction-effects.js";
import { hexCenter } from "./projection.js";
import { cocoonMarkup, neuronVisual } from "./neuron-art.js";
import { TEAM_PALETTES } from "./creep.js";
import { type KeyedItem } from "./keyed-layer.js";
import type { World } from "../engine/types.js";
import { colors } from "./board-state.js";
export function linkMarkup(world: Readonly<World>): string {
  const nodes = new Map(world.structures.map((s) => [s.cell, s]));
  const lines: string[] = [];
  for (const s of nodes.values()) {
    if (s.connected && STRUCTURES[s.kind].miningBonus) {
      const to = hexCenter(world.map.width, s.cell);
      for (const cell of neighbors(world.map, s.cell)) {
        const deposit = world.map.cells[cell];
        if (deposit?.terrain !== "deposit") continue;
        const from = hexCenter(world.map.width, cell);
        lines.push(
          `<path class="extraction-flow extraction-${deposit.resourceKind}" d="M${from.x} ${from.y}L${to.x} ${to.y}"/>`,
        );
      }
    }
    const row = Math.floor(s.cell / world.map.width),
      col = s.cell % world.map.width;
    const candidates: readonly (readonly [number, number])[] = [
      [col + 1, row],
      [col + (row & 1), row + 1],
      [col - 1 + (row & 1), row + 1],
    ];
    for (const [c, r] of candidates) {
      if (c < 0 || r < 0 || c >= world.map.width || r >= world.map.height)
        continue;
      const peer = nodes.get(r * world.map.width + c);
      if (!peer || peer.ownerId !== s.ownerId) continue;
      const slot = world.players.find((p) => p.id === s.ownerId)?.slot ?? 0;
      const connected = s.connected && peer.connected;
      const curve = networkPathMarkup(
        networkPath(world.map.width, s.cell, peer.cell),
      );
      lines.push(
        `<g class="network-link${connected ? "" : " disconnected-link"}" data-from="${s.cell}" data-to="${peer.cell}" style="--team:${TEAM_PALETTES[slot]?.mid};--glow:${TEAM_PALETTES[slot]?.light};--flesh:${TEAM_PALETTES[slot]?.dark}"><path class="axon-shadow" d="${curve}"/><path class="axon-sheath" d="${curve}"/><path class="axon-rim" d="${curve}"/><path class="axon" d="${curve}"/></g>`,
      );
    }
  }
  return lines.join("");
}
export function constructionItems(
  world: Readonly<World>,
  sprites: Sprites,
): KeyedItem[] {
  return world.players.flatMap((p) =>
    p.queue
      .filter((q) => q.paid)
      .map((q) => ({
        key: `c${p.slot}:${q.cell}:${q.kind}`,
        markup: constructionBody(world, sprites, p, q),
      })),
  );
}
function constructionBody(
  world: Readonly<World>,
  sprites: Sprites,
  p: World["players"][number],
  q: World["players"][number]["queue"][number],
): string {
  const at = hexCenter(world.map.width, q.cell);
  const progress = q.progress / Math.max(1, q.duration);
  if (q.kind === "neuron")
    return cocoonMarkup(
      neuronVisual(at.x, at.y, q.cell, neuronNeighbours(world, q.cell, p.id)),
      p.slot,
      progress,
      p.worker.mode === "building",
    );
  return constructionMarkup({
    cell: q.cell,
    slot: p.slot,
    ...at,
    height: buildingSize(q.kind),
    progress,
    active: p.worker.mode === "building",
    color: colors[p.slot]!,
    artwork: structureArtwork(world.map.width, q.cell, q.kind, p.slot, sprites),
  });
}
