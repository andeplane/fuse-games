import type { RoomFrame } from "./play-history.js";
import { createArena, COLORS } from "./arena.js";
import { COST, laneAtFactory, type Rig } from "../game/canal.js";
import type { GameRoom } from "./dockside-room.js";

export function createPilotHud(game: GameRoom) {
  function drawArena(w: NonNullable<RoomFrame["world"]>, slot: number) {
    game.table.controls.poll();
    const rig = w.rigs[slot],
      controller = game.access.viewer.shared && game.table.playing;
    game.table.stage.hidden = controller;
    game.table.controllerMap.hidden = !controller;
    const padHost = controller ? game.table.element : game.table.stage;
    if (game.table.controls.pad.parentElement !== padHost) {
      game.table.controls.release();
      padHost.append(game.table.controls.pad);
    }
    game.table.controls.pad.classList.toggle("controller-only", controller);
    const center = rig ? game.table.controls.map.frame(rig, w.tick) : undefined;
    const expandedMap = game.table.playing && game.table.controls.map.open;
    if (controller)
      game.table.controllerRadar.draw(w, slot, expandedMap, center);
    else {
      game.table.arena ??= createArena(game.table.stage);
      game.table.arena.draw(
        w,
        game.access.display ? -1 : slot,
        game.table.farCamera,
        expandedMap,
        center,
      );
    }
    return { rig, expandedMap };
  }

  function showRigStatus(
    w: NonNullable<RoomFrame["world"]>,
    slot: number,
    rig: Rig | undefined,
  ) {
    game.table.identity.textContent = pilotLabel(rig, slot);
    game.table.identity.style.color = COLORS[slot] ?? "";
    game.table.statusLine.textContent = pilotStatus(rig);
    game.table.objective.textContent = objective(w, slot, rig);
  }
  function showPilotHint(rig: Rig | undefined, options: PilotHint) {
    game.table.hint.textContent = pilotHint(rig, options);
  }
  return { drawArena, showRigStatus, showPilotHint };
}

function pilotLabel(rig: Rig | undefined, slot: number) {
  if (!rig) return "CANAL LOCK";
  return slot === 0 ? "WEST · YOU" : "EAST · YOU";
}

function pilotStatus(rig: Rig | undefined) {
  if (!rig) return "Gate race";
  if (rig.respawn) return `Repair ${Math.ceil(rig.respawn / 20)}s`;
  return `${rig.travel ? "Travel" : "Walker"} · ${rig.hp}/5 HP`;
}

function objective(
  w: NonNullable<RoomFrame["world"]>,
  slot: number,
  rig: Rig | undefined,
) {
  if (!rig) return "First convoy through the enemy gate wins";
  return `${rig.credits} ${rig.credits === 1 ? "credit" : "credits"} · ${w.drones.filter((d) => d.team === slot).length}/2 convoys`;
}
interface PilotHint {
  slot: number;
  expandedMap: boolean;
  touch: boolean;
}
function pilotHint(
  rig: Rig | undefined,
  { slot, expandedMap, touch }: PilotHint,
) {
  const lane = rig ? laneAtFactory(rig, slot) : -1;
  if (expandedMap)
    return "Directions pan · Action centers on your rig · Map returns to play";
  if (!rig) return "";
  if (lane >= 0)
    return `${lane === 0 ? "North" : "South"} pad · ${rig.credits >= COST ? "Launch ready" : "Drone costs 6 credits"}`;
  return touch
    ? "Touch a turret to capture it."
    : "W/S drive · A/D turn · Q/E jink · J/K/L fire · R lock · F action";
}
