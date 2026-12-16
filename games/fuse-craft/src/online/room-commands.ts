import { entriesForGeneration, type StreamEntries } from "fuse-netcode";
import { type Command } from "../engine/index.js";
import { labCommands } from "./combat-lab.js";
import { aiCommands, randomOpening } from "../engine/ai.js";
import { type AiStrategy } from "../engine/types.js";
import { type NeuralSettings } from "./room-settings.js";
import { type NeuralEntry, type NeuralRoom } from "./room.js";

/** The opening a room bot plays: the room's choice, or a seeded random one. */
export function botOpening(
  settings: Readonly<NeuralSettings>,
  matchId: string,
  slot: number,
): AiStrategy {
  return settings.engine.aiStrategy ?? randomOpening(matchId, slot);
}
/**
 * Commands one seat may issue in a tick. A player issues a handful at most;
 * the cap keeps a flooding peer from pushing the tick past the engine's limit
 * of 256 commands, which would stop the match for everyone.
 */
export const COMMANDS_PER_SEAT = 16;
export function playerCommands(
  room: NeuralRoom,
  streams: ReadonlyMap<string, StreamEntries<NeuralEntry>>,
  tick: number,
) {
  const commands: Command[] = [];
  for (const seat of [...room.seats.values()].sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )) {
    if (!seat.connected || seat.watcher || room.settings.mode === "watch")
      continue;
    const stream = streams.get(seat.id);
    const entries = entriesForGeneration(stream, seat.generation);
    commands.push(...seatCommands(room, seat.id, tick, entries));
  }
  return commands;
}
function seatCommands(
  room: NeuralRoom,
  playerId: string,
  tick: number,
  entries: readonly NeuralEntry[],
) {
  const commands: Command[] = [];
  let sequence =
    room.world.players.find((p) => p.id === playerId)?.sequence ?? 0;
  let taken = 0;
  for (const entry of entries)
    if (
      entry[1] === tick &&
      entry[2] === 1 &&
      entry[3] === room.matchId &&
      taken++ < COMMANDS_PER_SEAT
    )
      commands.push({
        playerId,
        sequence: ++sequence,
        matchId: room.matchId,
        action: entry[4],
      });
  return commands;
}
export function appendBotCommands(room: NeuralRoom, commands: Command[]) {
  if (room.settings.mode === "versus")
    for (const seat of [...room.seats.values()].sort((a, b) => a.slot - b.slot))
      if (seat.bot && !seat.watcher)
        commands.push(
          ...aiCommands(
            room.world,
            seat.id,
            botOpening(room.settings, room.matchId, seat.slot),
          ),
        );
  if (room.settings.mode === "combat-lab")
    commands.push(...labCommands(room.world));
  if (room.settings.mode === "skirmish")
    commands.push(
      ...aiCommands(room.world, "ai-opponent", room.world.settings.aiStrategy),
    );
  if (room.settings.mode === "watch") {
    const strategies = room.settings.watchStrategies!;
    const first = room.world.players.find((p) => p.id !== "ai-opponent")!;
    commands.push(
      ...aiCommands(room.world, first.id, strategies[0]),
      ...aiCommands(room.world, "ai-opponent", strategies[1]),
    );
  }
}
