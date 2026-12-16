import {
  checkpointEntries,
  hashCheckpointJson,
  createSeatListDecoder,
  createHeldInputDecoder,
  uint32,
  type Stage,
} from "fuse-netcode";
import {
  CAPACITY,
  HERO_KINDS,
  decodeWorld,
  encodeWorld,
  isInput,
  type HeroKind,
} from "../engine/index.js";
import {
  BOT_AVATAR,
  isHero,
  playerKey,
  validMatchId,
  validName,
} from "./names.js";
import { parseHistoryResult } from "fuse-platform/history-api";
import {
  isHistoryBot,
  parseAxeHistoryPlayer,
  type AxeHistoryReceipt,
} from "./activity.js";
import {
  MAX_WATCHERS,
  LAST_STAGE,
  OUTCOMES,
  parseSettings,
  bySlot,
  type Room,
  type Tally,
  type Outcome,
} from "./room.js";
import { consistent } from "./room-stages.js";

// ---- checkpoint ----
export const FIELDS = 12;
const STAGES: readonly Stage[] = ["lobby", "running", "between", "over"];
const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.round,
    room.stage,
    { ...room.settings },
    [...room.seats.values()].sort(bySlot).map((seat) => ({ ...seat })),
    checkpointEntries(room.held),
    room.world ? encodeWorld(room.world) : null,
    room.until,
    room.continued,
    room.outcome,
    room.tally.map((row) => [row.seat, row.kind, row.damage, row.knockdowns]),
    structuredClone(room.history),
  ];
}

/** One tally row, `[seat, kind, damage, knockdowns]`. */
function decodeTally(raw: unknown): Tally | undefined {
  if (
    !Array.isArray(raw) ||
    raw.length !== 4 ||
    !uint32(raw[0]) ||
    raw[0] >= CAPACITY ||
    !HERO_KINDS.includes(raw[1] as HeroKind) ||
    !uint32(raw[2]) ||
    !uint32(raw[3])
  )
    return;
  return {
    seat: raw[0],
    kind: raw[1] as HeroKind,
    damage: raw[2],
    knockdowns: raw[3],
  };
}

const decodeHeld = createHeldInputDecoder({
  capacity: CAPACITY,
  playerKey,
  isInput,
});

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  playerKey,
  validName,
  validAvatar: (avatar, bot): avatar is string =>
    bot ? avatar === BOT_AVATAR : isHero(avatar),
});

function decodeReceipt(raw: unknown, tick: number) {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 2 ||
    !uint32(raw.tick) ||
    raw.tick > tick
  )
    return;
  const at = raw.tick;
  const result = parseHistoryResult(
    raw.result,
    parseAxeHistoryPlayer,
    playerKey,
    isHistoryBot,
  );
  if (!result || (result.round !== undefined && result.round > LAST_STAGE))
    return;
  return { tick: at, result };
}

function decodeHistory(rawHistory: unknown, tick: number) {
  if (!Array.isArray(rawHistory) || rawHistory.length > 45) return;
  const history: AxeHistoryReceipt[] = [];
  for (const raw of rawHistory) {
    const receipt = decodeReceipt(raw, tick);
    if (!receipt) return;
    const { tick: at, result } = receipt;
    if (history.some((receipt) => receipt.tick > at)) return;
    if (
      history.some(
        (receipt) =>
          receipt.result.matchId === result.matchId &&
          receipt.result.round === result.round,
      )
    )
      return;
    history.push(receipt);
  }
  return history;
}

function parseCountdown(until: unknown, continued: unknown, outcome: unknown) {
  if (
    !uint32(until) ||
    typeof continued !== "boolean" ||
    !OUTCOMES.includes(outcome as Outcome)
  )
    return;
  return { until, continued, outcome: outcome as Outcome };
}

function readFrame(fields: readonly unknown[], tick: number) {
  if (fields.length !== FIELDS || !uint32(tick)) return;
  const [
    matchId,
    round,
    stage,
    rawSettings,
    rawSeats,
    rawHeld,
    rawWorld,
    until,
    continued,
    outcome,
    rawTally,
    rawHistory,
  ] = fields;
  const settings = parseSettings(rawSettings);
  const history = decodeHistory(rawHistory, tick);
  if (!history) return;
  if (
    !validMatchId(matchId) ||
    !uint32(round) ||
    round > LAST_STAGE ||
    !STAGES.includes(stage as Stage) ||
    !settings
  )
    return;
  const clock = parseCountdown(until, continued, outcome);
  if (!clock) return;
  return {
    matchId,
    round,
    stage: stage as Stage,
    settings,
    rawSeats,
    rawHeld,
    rawWorld,
    ...clock,
    rawTally,
    history,
  };
}

function decodeRows(rawTally: unknown) {
  if (!Array.isArray(rawTally) || rawTally.length > CAPACITY) return;
  const tally: Tally[] = [];
  for (const raw of rawTally) {
    const row = decodeTally(raw);
    if (!row) return;
    tally.push(row);
  }
  return tally;
}

export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  const frame = readFrame(fields, tick);
  if (!frame) return;
  const {
    matchId,
    round,
    stage,
    settings,
    rawSeats,
    rawHeld,
    rawWorld,
    until,
    continued,
    outcome,
    rawTally,
    history,
  } = frame;
  const tally = decodeRows(rawTally);
  if (!tally) return;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const held = decodeHeld(rawHeld);
  if (!held) return;
  const world = rawWorld === null ? null : decodeWorld(rawWorld);
  if (world === undefined) return;
  const room: Room = {
    tick,
    matchId,
    round,
    stage,
    seats,
    settings,
    held,
    world,
    until,
    continued,
    outcome,
    tally,
    history,
  };
  return consistent(room) ? room : undefined;
}

/** Two FNV-1a lanes over the whole room, keys sorted: 16 hex characters. */
export function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}
