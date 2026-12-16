import {
  constructionDispatchAvailability,
  constructionQueueAvailability,
  constructionUpgradeSource,
} from "./catalog.js";
import { neighbors } from "./map.js";
import { territoryOwners } from "./territory.js";
import type { BuildKind, Structure } from "./types.js";
import { type Decision } from "./ai-board.js";

export interface Site {
  kind: BuildKind;
  cell: number;
}
export type BuildPlan = ReturnType<typeof planSites>;
export function planSites(board: Decision, fighting: readonly Structure[]) {
  const { world, player, playerId, own } = board;
  const sites = [...new Set(own.flatMap((s) => neighbors(world.map, s.cell)))];
  const eligibleCache = new Map<string, boolean>();
  const eligible = (kind: BuildKind, cell: number) => {
    const key = `${kind}:${cell}`;
    let value = eligibleCache.get(key);
    if (value === undefined) {
      value =
        constructionQueueAvailability(world, player, kind, cell).allowed &&
        // Queue the intended investment while saving. Falling back to cheap
        // conduits on every decision otherwise prevents specialists ever
        // starting.
        constructionDispatchAvailability(world, player, {
          kind,
          cell,
          upgradeFrom: constructionUpgradeSource(world, player, kind, cell)?.id,
        }).missing.every((requirement) => requirement.kind === "resource");
      eligibleCache.set(key, value);
    }
    return value;
  };
  const deposits = (cell: number) =>
    neighbors(world.map, cell).filter(
      (n) => world.map.cells[n]?.terrain === "deposit",
    );
  // Cells a neuron here would newly claim for this player.
  const owners = territoryOwners(world);
  const freshTerritory = (cell: number) =>
    [cell, ...neighbors(world.map, cell)].filter(
      (n) =>
        world.map.cells[n]?.terrain !== "blocked" && owners.get(n) !== playerId,
    ).length;
  return { ...board, fighting, sites, eligible, deposits, freshTerritory };
}
