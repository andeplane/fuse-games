import {
  applyManagementTick,
  roomManager,
  type LifecycleHooks,
  type ManagedRoom,
  type SeatRecord,
  type Stage,
  type StreamEntries,
  entriesForGeneration,
} from "fuse-netcode";
import type { CyberfuseStats } from "./stats.js";
import type { HistoryReceipt } from "fuse-platform/history-api";
import {
  botControl,
  createMission,
  SIM_HZ,
  stepMission,
  type MissionState,
} from "../sim/index.js";
import { CAMPAIGNS, DOGFIGHTS, defaultLoadout } from "../campaign/index.js";
import {
  CAPACITY,
  MAX_WATCHERS,
  UP,
  DOWN,
  LEFT,
  RIGHT,
  FIRE,
  SPECIAL,
  parseSettings,
  type CyberfuseSettings,
} from "./basics.js";
import { finishRound } from "./result.js";

import { PLAY, ADVANCE, EQUIP, type CyberfuseEntry } from "./entries.js";
export * from "./entries.js";

export type CyberfuseEvent = never;
export interface Operative {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
}
export interface CyberfuseRoom extends ManagedRoom<CyberfuseSettings> {
  tick: number;
  matchId: string;
  round: number;
  stage: Stage;
  world: MissionState | null;
  roster: Operative[];
  held: Record<string, { bits: number; generation: number }>;
  mode: CyberfuseSettings["mode"];
  campaign: number;
  firstRound: number;
  loadouts: Record<string, number[]>;
  armoryKey: string;
  history: HistoryReceipt<CyberfuseStats>[];
}
export const bySlot = (
  a: { id: string; slot: number },
  b: { id: string; slot: number },
) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const players = (room: CyberfuseRoom) =>
  [...room.seats.values()].filter((s) => !s.watcher).sort(bySlot);

export function armory(
  room: Pick<
    CyberfuseRoom,
    "stage" | "settings" | "campaign" | "mode" | "round"
  >,
) {
  if (room.stage !== "lobby" && room.stage !== "between") return;
  const { mode, campaign = 0 } = room.stage === "lobby" ? room.settings : room;
  const mission =
    mode === "dogfight"
      ? campaign
      : room.stage === "between"
        ? room.round
        : (room.settings.startMission ?? 0);
  const spec =
    mode === "dogfight"
      ? DOGFIGHTS[mission]
      : CAMPAIGNS[campaign]?.missions[mission];
  return spec
    ? { key: mode + "/" + campaign + "/" + mission, spec }
    : undefined;
}
export function seedFor(match: string, round: number): number {
  let hash = 2166136261;
  for (const char of match + "#" + round)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}
export function createRoom(
  matchId: string,
  settings: CyberfuseSettings,
): CyberfuseRoom {
  return {
    tick: 0,
    matchId,
    settings: { ...settings },
    stage: "lobby",
    round: 0,
    seats: new Map(),
    world: null,
    held: {},
    roster: [],
    mode: settings.mode,
    campaign: settings.campaign ?? 0,
    armoryKey: "",
    loadouts: {},
    firstRound: 1,
    history: [],
  };
}
function roundLoadouts(room: CyberfuseRoom, index: number) {
  const mission =
    room.mode === "campaign"
      ? CAMPAIGNS[room.campaign]!.missions[index]!
      : DOGFIGHTS[index]!;
  const selected = (room.settings.loadout ?? []).filter((id) =>
    mission.allowedWeapons.includes(id),
  );
  return Object.fromEntries(
    room.roster.map((p, i) => [
      p.id,
      room.armoryKey === room.mode + "/" + room.campaign + "/" + index &&
      room.loadouts[p.id]?.length
        ? room.loadouts[p.id]!
        : selected.length
          ? selected
          : defaultLoadout(i, mission),
    ]),
  );
}

function begin(room: CyberfuseRoom): void {
  const index = room.mode === "campaign" ? room.round - 1 : room.campaign;
  const loadouts = roundLoadouts(room, index);
  room.held = {};
  room.loadouts = {};
  room.armoryKey = "";
  room.world = createMission(
    seedFor(room.matchId, room.round),
    room.roster.map((p) => p.id),
    room.mode,
    index,
    { campaign: room.campaign, loadouts, gameplay: room.settings.gameplay },
  );
  room.stage = "running";
}
function start(room: CyberfuseRoom, matchId: string) {
  const roster: Operative[] = players(room)
    .filter((s) => s.connected || s.bot)
    .map(({ id, name, bot, slot }) => ({ id, name, bot, slot }));
  if (!roster.length || room.history.some((h) => h.result.matchId === matchId))
    return;
  room.mode = room.settings.mode;
  room.campaign = room.settings.campaign ?? 0;
  if (room.mode === "dogfight" && roster.length === 1) {
    let n = 1;
    while (room.seats.has("bot:" + n)) n++;
    roster.push({
      id: "bot:" + n,
      name: "Sparring drone",
      bot: true,
      slot: (roster[0]!.slot + 1) % CAPACITY,
    });
    roster.sort(bySlot);
  }
  room.roster = roster;
  room.matchId = matchId;
  room.firstRound =
    room.mode === "campaign" ? (room.settings.startMission ?? 0) + 1 : 1;
  room.round = room.firstRound;
  begin(room);
}
const lifecycle: LifecycleHooks<CyberfuseRoom, CyberfuseSettings> = {
  stage: (r) => r.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  start,
  rematch: start,
  lobby(room, matchId) {
    Object.assign(room, {
      matchId,
      round: 0,
      firstRound: 1,
      loadouts: {},
      armoryKey: "",
      stage: "lobby",
      world: null,
      held: {},
      roster: [],
    });
  },
};
/** DPMI timer interrupts drive 70 game updates per second. Deriving the phase from the log tick also restores it on rollback. */
export const clockAt = (logTick: number) => Math.floor((logTick * SIM_HZ) / 20);
const controls = (bits: number) => ({
  dx: Number(!!(bits & RIGHT)) - Number(!!(bits & LEFT)),
  dy: Number(!!(bits & DOWN)) - Number(!!(bits & UP)),
  fire: !!(bits & FIRE),
  special: !!(bits & SPECIAL),
});
function ownEntries(
  id: string,
  seat: SeatRecord | undefined,
  streams: ReadonlyMap<string, StreamEntries<CyberfuseEntry>>,
  tick: number,
) {
  const stream = streams.get(id);
  const entries = entriesForGeneration(stream, seat?.generation);
  return entries.filter((e) => e[1] === tick);
}
type InputStreams = ReadonlyMap<string, StreamEntries<CyberfuseEntry>>;

function equipmentPick(
  entry: CyberfuseEntry,
  room: CyberfuseRoom,
  shop: NonNullable<ReturnType<typeof armory>>,
) {
  if (
    entry[2] !== EQUIP ||
    entry[3] !== room.matchId ||
    entry[4] !== room.round ||
    entry[5] !== shop.key ||
    !entry[6].every((id) => shop.spec.allowedWeapons.includes(id))
  )
    return;
  return entry[6];
}

function foldEquipment(
  room: CyberfuseRoom,
  streams: InputStreams,
  tick: number,
) {
  const shop = armory(room);
  if (!shop) return;
  if (room.armoryKey !== shop.key) {
    room.armoryKey = shop.key;
    room.loadouts = {};
  }
  for (const id of Object.keys(room.loadouts))
    if (!room.seats.has(id)) delete room.loadouts[id];
  for (const seat of room.seats.values()) {
    if (!seat.connected || seat.bot || seat.watcher) continue;
    if (room.stage === "between" && !room.roster.some((p) => p.id === seat.id))
      continue;
    for (const entry of ownEntries(seat.id, seat, streams, tick)) {
      const pick = equipmentPick(entry, room, shop);
      if (!pick) continue;
      if (pick.length) room.loadouts[seat.id] = [...pick];
      else delete room.loadouts[seat.id];
    }
  }
}

function advanceRequested(
  room: CyberfuseRoom,
  creatorId: string,
  streams: InputStreams,
  tick: number,
) {
  const manager = roomManager(room.seats.values(), creatorId);
  for (const id of new Set([creatorId, manager])) {
    const seat = room.seats.get(id);
    const stream = streams.get(id);
    const entries = seat
      ? ownEntries(id, seat, streams, tick)
      : (stream?.entries ?? []);
    if (
      entries.some(
        (e) =>
          e[1] === tick &&
          e[2] === ADVANCE &&
          e[3] === room.matchId &&
          e[4] === room.round,
      )
    ) {
      return true;
    }
  }
  return false;
}

function advanceRound(
  room: CyberfuseRoom,
  creatorId: string,
  streams: InputStreams,
  tick: number,
) {
  if (!advanceRequested(room, creatorId, streams, tick)) return;
  room.round++;
  begin(room);
}

function collectTransitions(
  room: CyberfuseRoom,
  streams: InputStreams,
  tick: number,
) {
  const transitions = new Map<string, number[]>();
  // Presence and generation changes cancel a held control before a new stream can contribute.
  for (const p of room.roster) {
    const seat = room.seats.get(p.id);
    if (
      !seat?.connected ||
      seat.bot ||
      room.held[p.id]?.generation !== seat.generation
    )
      delete room.held[p.id];
    if (!seat?.connected || seat.bot) continue;
    for (const e of ownEntries(p.id, seat, streams, tick)) {
      if (e[2] === PLAY && e[3] === room.matchId && e[4] === room.round) {
        const sequence = transitions.get(p.id) ?? [];
        if (e[5] !== (room.held[p.id]?.bits ?? 0)) sequence.push(e[5]);
        transitions.set(p.id, sequence);
        room.held[p.id] = { bits: e[5], generation: seat.generation! };
      }
    }
  }

  return transitions;
}

function playTick(room: CyberfuseRoom, streams: InputStreams, tick: number) {
  if (!room.world) return;
  const transitions = collectTransitions(room, streams, tick);
  for (let i = clockAt(room.tick); i < clockAt(tick); i++) {
    const world: MissionState = room.world;
    const inputs = Object.fromEntries(
      room.roster.map((p) => [
        p.id,
        p.bot || !room.seats.get(p.id)?.connected
          ? botControl(world, p.id)
          : controls(
              (i + 1 < clockAt(tick)
                ? transitions.get(p.id)?.shift()
                : undefined) ??
                room.held[p.id]?.bits ??
                0,
            ),
      ]),
    );
    room.world = stepMission(world, inputs);
    if (room.world.outcome !== "playing") {
      finishRound(room, tick);
      break;
    }
  }
}

export function foldTick(
  room: CyberfuseRoom,
  creatorId: string,
  streams: InputStreams,
): never[] {
  const tick = room.tick + 1;
  // Include an already-seated player's pick stamped on the same tick as launch.
  foldEquipment(room, streams, tick);
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  foldEquipment(room, streams, tick);
  if (room.stage === "between") advanceRound(room, creatorId, streams, tick);
  if (room.stage === "running") playTick(room, streams, tick);
  room.tick = tick;
  return [];
}
