import { type CellIndex } from "./routes.js";
import { STRUCTURES } from "./catalog.js";
import { type Player, type Structure, type World } from "./types.ts";

export const hp = (kind: Structure["kind"]) => STRUCTURES[kind].hp;
export const structure = (w: World, cell: number) =>
  w.structures.find((s) => s.cell === cell);
export const brain = (w: World, p: Player) =>
  w.structures.find((s) => s.ownerId === p.id && s.kind === "brain");
export function connectedAt(
  index: CellIndex,
  cell: number,
  ownerId: string,
): boolean {
  const structure = index.get(cell);
  return structure?.connected === true && structure.ownerId === ownerId;
}

export function emit(
  w: World,
  p: Player,
  type: World["outcomes"][number]["type"],
  extra: Partial<World["outcomes"][number]> = {},
) {
  w.outcomes.push({ tick: w.tick, playerId: p.id, type, ...extra });
}
