import { STRUCTURES, canAttack, protectionCells } from "./catalog.js";
import { neighbors } from "./map.js";
import type { Action } from "./types.js";
import { type Decision } from "./ai-board.js";

function repairSupport(board: Decision) {
  const { world, playerId, own, reach, isolated, armed, cellOrder } = board;
  const gaps = new Set(
    own
      .flatMap((s) => neighbors(world.map, s.cell))
      .filter(
        (cell) =>
          world.map.cells[cell]?.terrain === "open" &&
          !world.structures.some((s) => s.cell === cell) &&
          neighbors(world.map, cell).some((n) =>
            isolated.some((s) => s.cell === n),
          ),
      ),
  );
  const dormantRepairGuns = world.structures.filter(
    (s) =>
      s.ownerId !== playerId &&
      !s.connected &&
      canAttack(s.kind) &&
      [...gaps].some((cell) => reach.get(s.cell)!.has(cell)),
  );
  // Reserve one of the finite supply destinations for clearing a repair gap,
  // even when four frontline guns are closer to the connected enemy army.
  const counterbattery = armed
    .filter(
      (s) =>
        s.kind === "siege" &&
        dormantRepairGuns.some((target) => reach.get(s.cell)!.has(target.cell)),
    )
    .sort((a, b) => cellOrder(a.cell, b.cell))[0];
  return counterbattery;
}
// Active guns receive ammunition before reserves; economic conduits never do.
export function updatePriorities(board: Decision, actions: Action[]) {
  const { world, player, armed, own, firing, distance, threats, cellOrder } =
    board;
  const counterbattery = repairSupport(board);
  const fighting = armed.filter(
    (s) =>
      firing(s.cell) ||
      [...protectionCells(world, s.kind, s.cell)].some(
        (cell) =>
          (own.some((target) => target.cell === cell) ||
            player.queue.some((job) => job.paid && job.cell === cell)) &&
          threats(cell).length > 0,
      ),
  );
  const targets = (fighting.length ? fighting : armed)
    .sort(
      (a, b) =>
        Number(b === counterbattery) - Number(a === counterbattery) ||
        distance(a.cell) -
          STRUCTURES[a.kind].range -
          (distance(b.cell) - STRUCTURES[b.kind].range) ||
        STRUCTURES[b.kind].volley - STRUCTURES[a.kind].volley ||
        cellOrder(a.cell, b.cell),
    )
    .slice(0, 4);
  // A protective anchor must be stocked before the first incoming salvo;
  // waiting until its neighbor is hit is too late for distant supply lines.
  const reserve = armed
    .filter(
      (s) =>
        STRUCTURES[s.kind].protection &&
        !targets.some((t) => t.cell === s.cell),
    )
    .sort(
      (a, b) =>
        distance(a.cell) - distance(b.cell) || cellOrder(a.cell, b.cell),
    )[0];
  if (reserve) {
    if (targets.length === 4) targets.pop();
    targets.push(reserve);
  }
  for (const cell of Object.keys(player.priorities).map(Number))
    if (!targets.some((s) => s.cell === cell))
      actions.push({ type: "setPriority", cell, weight: 0 });
  for (const target of targets) {
    const weight = target === reserve ? 1 : 3;
    if (player.priorities[target.cell] !== weight)
      actions.push({ type: "setPriority", cell: target.cell, weight });
  }
  return fighting;
}
