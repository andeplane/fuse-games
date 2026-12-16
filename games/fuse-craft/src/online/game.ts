import {
  applyManagementTick,
  defaultText,
  type RollbackGame,
  type SeatRecord,
} from "fuse-netcode";
import { step, encodeState, type World } from "../engine/index.js";
import { RULES } from "../engine/types.js";
import { ROOM_MAPS } from "./maps.js";
import { craftDecision, type CraftDecision, craftResults } from "./result.js";
import { type HistoryReceipt } from "fuse-platform/history-api";
import { parseSettings, type NeuralSettings } from "./room-settings.js";
import {
  name,
  avatar,
  MAX_WATCHERS,
  isEntry,
  type NeuralEntry,
  type NeuralRoom,
} from "./room.js";
import { roomHash, decodeRoom } from "./room-checkpoint.js";
import { fitTable, start, initial } from "./room-start.js";
import { appendBotCommands, playerCommands } from "./room-commands.js";

export { botOpening, COMMANDS_PER_SEAT } from "./room-commands.js";
export {
  isEntry,
  type NeuralRoom,
  type PlayEntry,
  type NeuralEntry,
} from "./room.js";
export {
  settingsMap,
  parseSettings,
  type NeuralMode,
  type NeuralSettings,
} from "./room-settings.js";
/** Presentation metadata belongs to the same historical frame as its world. */
export interface NeuralView extends World {
  seats: SeatRecord[];
  decided: CraftDecision | null;
  history: HistoryReceipt[];
}
export const neuralGame: RollbackGame<
  NeuralRoom,
  NeuralEntry,
  NeuralView,
  never,
  NeuralSettings
> = {
  id: "fuse-craft",
  rules: "fuse-craft-13-watch-10",
  isEntry,
  createRoom: (matchId, settings) => ({
    tick: 0,
    matchId,
    stage: "lobby",
    seats: new Map(),
    settings,
    world: initial(settings, matchId),
    decided: null,
    history: [],
  }),
  createTicker: () => (room, creator, streams) => {
    const tick = room.tick + 1;
    const previousSettings = room.settings;
    applyManagementTick(room, tick, creator, streams, {
      stage: (r) => r.stage,
      maxWatchers: MAX_WATCHERS,
      parseSettings: (value) =>
        room.stage === "lobby" ? parseSettings(value) : undefined,
      botAvatar: "brain",
      start,
      rematch: start,
      lobby: (r, id) => {
        r.stage = "lobby";
        r.matchId = id;
        r.world = initial(r.settings, id);
        r.decided = null;
      },
    });
    if (room.stage === "lobby") fitTable(room);
    if (room.stage === "lobby" && room.settings !== previousSettings)
      room.world = initial(room.settings, room.matchId);
    if (room.stage === "running") {
      const commands = playerCommands(room, streams, tick);
      appendBotCommands(room, commands);
      room.world = step(room.world, commands.slice(0, 256));
      if (room.world.finished) {
        room.decided = craftDecision(room.world, room.seats, tick);
        room.history.push(...craftResults(room.world, room.decided));
        room.history = room.history.slice(-64);
        room.stage = "over";
      }
    }
    room.tick = tick;
    return [];
  },
  scope: (r) => ({ matchId: r.matchId, round: 1 }),
  clock: (r) => r.world.tick,
  steps: () => 1,
  maxSteps: 1,
  view: (r) => ({
    ...r.world,
    seats: [...r.seats.values()].map((seat) => ({ ...seat })),
    decided: r.decided && structuredClone(r.decided),
    history: structuredClone(r.history),
  }),
  hash: roomHash,
  checkpoint: {
    leading: 1,
    encode: (r) => [
      JSON.stringify({
        tick: r.tick,
        matchId: r.matchId,
        stage: r.stage,
        seats: [...r.seats.values()],
        settings: r.settings,
        world: encodeState(r.world),
        decided: r.decided,
        history: r.history,
      }),
    ],
    decode: decodeRoom,
  },
  members: (r) => [...r.seats.values()].sort((a, b) => a.slot - b.slot),
  seat: (r, id) => r.seats.get(id),
  stage: (r) => r.stage,
  settings: (r) => r.settings,
  seating: {
    capacity: RULES.maxPlayers,
    capacityFor: (room) =>
      room.settings.mode === "versus"
        ? (ROOM_MAPS.find((map) => map.id === room.settings.mapId)?.seats ??
          RULES.maxPlayers)
        : RULES.maxPlayers,
    maxWatchers: MAX_WATCHERS,
    minPlayers: 1,
    seatName: name,
    isAvatar: avatar,
    defaultAvatar: "brain",
    parseSettings,
    soloSettings: (s) => s,
    sharedScreen: () => false,
    // Room bots play Versus through the same AI as the single-player opponent.
    botId: (room, pending) => {
      for (let n = 1; ; n++) {
        const id = `bot-${n}`;
        if (!room.seats.has(id) && !pending.has(id)) return id;
      }
    },
    botName: (slot) => `Bot ${slot + 1}`,
    solo: { name: "You", bots: 0 },
  },
  text: defaultText,
};
