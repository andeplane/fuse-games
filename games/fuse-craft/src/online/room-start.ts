import {
  createMatch,
  type World,
  type MapDefinition,
  type RosterEntry,
} from "../engine/index.js";
import { prepareCombatLab } from "./combat-lab.js";
import { RULES } from "../engine/types.js";
import { ROOM_MAPS } from "./maps.js";
import { settingsMap, type NeuralSettings } from "./room-settings.js";
import { ROSTER_ID, type NeuralRoom } from "./room.js";

export function initial(settings: NeuralSettings, matchId: string): World {
  return createMatch(settingsMap(settings), { ...settings.engine, matchId }, [
    { id: "solo", slot: settings.slot },
  ]);
}
/**
 * Versus: every connected seat, human or bot, owns a network. Seats take the
 * map's spawns in seat order, so a two-spawn map seats two whatever slots the
 * room handed out.
 */
function startVersus(room: NeuralRoom, matchId: string) {
  const map = settingsMap(room.settings);
  const players = [...room.seats.values()]
    .filter((s) => s.connected && !s.watcher)
    .sort((a, b) => a.slot - b.slot);
  const spawns = [...map.spawns].sort((a, b) => a.slot - b.slot);
  if (
    players.length < 2 ||
    players.length > spawns.length ||
    players.some((p) => !ROSTER_ID.test(p.id))
  )
    return;
  try {
    room.world = createMatch(
      map,
      { ...room.settings.engine, matchId },
      players.map((p, i) => ({ id: p.id, slot: spawns[i]!.slot })),
    );
  } catch {
    return;
  }
  room.matchId = matchId;
  room.decided = null;
  room.stage = "running";
}
/**
 * A Versus table never holds more players than its map has spawns: bots beyond
 * that leave, highest seat first, whether the host added one too
 * many or switched to a smaller map. Humans are never removed; the lobby
 * explains that the table is too full to start.
 */
export function fitTable(room: NeuralRoom) {
  if (room.settings.mode !== "versus") return;
  const capacity =
    ROOM_MAPS.find((map) => map.id === room.settings.mapId)?.seats ??
    RULES.maxPlayers;
  const players = [...room.seats.values()]
    .filter((s) => !s.watcher)
    .sort((a, b) => b.slot - a.slot);
  let excess = players.length - capacity;
  for (const seat of players) {
    if (excess <= 0) return;
    if (!seat.bot) continue;
    room.seats.delete(seat.id);
    excess--;
  }
}
function localRoster(room: NeuralRoom, map: MapDefinition) {
  const players = [...room.seats.values()]
    .filter((s) => s.connected && !s.watcher)
    .sort((a, b) => a.slot - b.slot);
  if (
    !players.length ||
    (room.settings.mode !== "sandbox" &&
      (players.length !== 1 || players[0]!.bot))
  )
    return;
  const spawnSlots = new Set(map.spawns.map((spawn) => spawn.slot));
  const roster = players.map((p) => ({
    id: p.id,
    slot: players.length === 1 ? room.settings.slot : p.slot,
  }));
  if (roster.some((player) => !spawnSlots.has(player.slot))) return;
  if (room.settings.mode === "combat-lab" && room.seats.has("lab-opponent"))
    return;
  if (
    (room.settings.mode === "skirmish" || room.settings.mode === "watch") &&
    room.seats.has("ai-opponent")
  )
    return;
  return roster;
}
function furthestOpponent(map: MapDefinition, roster: RosterEntry[]) {
  const origin = map.spawns.find((s) => s.slot === roster[0]!.slot)!;
  const distance = (cell: number) => {
    const width = map.width;
    return (
      Math.abs((cell % width) - (origin.cellIndex % width)) +
      Math.abs(Math.floor(cell / width) - Math.floor(origin.cellIndex / width))
    );
  };
  const opponent = [...map.spawns]
    .filter((s) => s.slot !== origin.slot)
    .sort(
      (a, b) =>
        distance(b.cellIndex) - distance(a.cellIndex) || a.slot - b.slot,
    )[0];
  return opponent;
}
function localWorld(
  room: NeuralRoom,
  map: MapDefinition,
  roster: RosterEntry[],
  matchId: string,
) {
  if (room.settings.mode === "sandbox") {
    return createMatch(map, { ...room.settings.engine, matchId }, roster);
  } else if (
    room.settings.mode === "skirmish" ||
    room.settings.mode === "watch"
  ) {
    const opponent = furthestOpponent(map, roster);
    if (!opponent) return;
    return createMatch(map, { ...room.settings.engine, matchId }, [
      ...roster,
      { id: "ai-opponent", slot: opponent.slot },
    ]);
  } else {
    for (const spawn of map.spawns) {
      if (spawn.slot === roster[0]!.slot) continue;
      const candidate = createMatch(map, { ...room.settings.engine, matchId }, [
        ...roster,
        { id: "lab-opponent", slot: spawn.slot },
      ]);
      prepareCombatLab(candidate);
      if (
        candidate.structures.filter((structure) => structure.kind === "tower")
          .length === 1
      )
        return candidate;
    }
  }
}
export function start(room: NeuralRoom, matchId: string) {
  if (room.settings.mode === "versus") return startVersus(room, matchId);
  const map = settingsMap(room.settings);
  const roster = localRoster(room, map);
  if (!roster) return;
  let world: World | undefined;
  try {
    world = localWorld(room, map, roster, matchId);
  } catch {
    return;
  }
  if (!world) return;
  room.matchId = matchId;
  room.world = world;
  room.decided = null;
  room.stage = "running";
}
