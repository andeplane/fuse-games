import {
  hashCheckpointJson,
  uint32,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import {
  BETWEEN_TICKS,
  CAPACITY,
  MAX_POINTS,
  MAX_ROUNDS,
  MAX_TURN_TICKS,
  MAX_WATCHERS,
  MIN_TURN_TICKS,
  WINS_NEEDED,
  isAvatar,
  parseSettings,
  playerKey,
  players,
  validMatchId,
  validName,
  type DiceRoom,
} from "./rules.js";
import { readTallies } from "./checkpoint-tallies.js";

/**
 * The room as snapshot fields, and back. `decode` checks every field and how the fields fit together, and builds a
 * fresh room only once all of them pass: a corrupt or hostile snapshot yields `undefined`, never part of a room.
 */
const STAGES: readonly Stage[] = ["lobby", "running", "between", "over"];
/** The most a bot waits between entries (`botDelay`). */
const MAX_BOT_DELAY = 20;

export function encodeRoom(room: DiceRoom): unknown[] {
  return [
    [
      room.matchId,
      room.round,
      room.stage,
      room.rng,
      room.turnNo,
      room.rolls,
      room.turnTicks,
    ],
    players(room)
      .concat([...room.seats.values()].filter((seat) => seat.watcher))
      .map((seat) => [
        seat.id,
        seat.name,
        seat.slot,
        seat.avatarId,
        seat.connected,
        seat.watcher === true ? "watcher" : seat.bot,
        seat.generation ?? null,
      ]),
    { ...room.settings },
    [
      room.turn,
      room.turnTotal,
      room.deadline,
      room.nextAct,
      room.lastRoll,
      room.lastRoller,
      room.roundWinner,
      room.winner,
      room.resumeAt,
      room.roundStartTick,
    ],
    [
      room.scores,
      room.wins,
      room.played,
      Object.entries(room.roster).map(([id, entry]) => [
        id,
        entry.name,
        entry.slot,
      ]),
      room.history.map((record) => [
        record.round,
        record.winnerId,
        record.scores,
        record.tick,
        record.present,
        record.finishers,
        record.durationTicks,
      ]),
      Object.entries(room.stats).map(([id, stats]) => [
        id,
        stats.rolls,
        stats.holds,
        stats.busts,
        stats.bestTurn,
      ]),
    ],
  ];
}

const optionalId = (value: unknown): value is string =>
  value === "" || playerKey(value);

function validPosition(watcher: boolean, slot: unknown, avatarId: unknown) {
  return watcher
    ? slot === -1 && avatarId === ""
    : uint32(slot) && slot < CAPACITY && isAvatar(avatarId);
}

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (!Array.isArray(raw) || raw.length !== 7) return;
  const [id, name, slot, avatarId, connected, role, generation] = raw;
  const watcher = role === "watcher";
  if (
    !playerKey(id) ||
    !validName(name) ||
    !validPosition(watcher, slot, avatarId) ||
    typeof connected !== "boolean" ||
    (!watcher && typeof role !== "boolean") ||
    // A bot follows no stream; every human seat and watcher follows one.
    (role === true ? generation !== null : !uint32(generation))
  )
    return;
  return {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot: role === true,
    ...(watcher ? { watcher } : {}),
    ...(generation === null ? {} : { generation }),
  };
}
function readHeader(header: readonly unknown[], rawSettings: unknown) {
  const [matchId, round, stage, rng, turnNo, rolls, turnTicks] = header;
  const settings = parseSettings(rawSettings);
  if (
    !validMatchId(matchId) ||
    !uint32(round) ||
    round < 1 ||
    round > MAX_ROUNDS ||
    !STAGES.includes(stage as Stage) ||
    !uint32(rng) ||
    !uint32(turnNo) ||
    !uint32(rolls) ||
    !uint32(turnTicks) ||
    turnTicks < MIN_TURN_TICKS ||
    turnTicks > MAX_TURN_TICKS ||
    !settings
  )
    return;
  return {
    matchId,
    round,
    stage: stage as Stage,
    rng,
    turnNo,
    rolls,
    turnTicks,
    settings,
  };
}

function readSeats(rawSeats: readonly unknown[]) {
  const seats = new Map<string, SeatRecord>(),
    slots = new Set<number>();
  let watchers = 0;
  for (const raw of rawSeats) {
    const seat = decodeSeat(raw);
    if (!seat || seats.has(seat.id)) return;
    if (seat.watcher) watchers++;
    else if (slots.has(seat.slot)) return;
    else slots.add(seat.slot);
    seats.set(seat.id, seat);
  }
  if (watchers > MAX_WATCHERS) return;
  return seats;
}

type Tallies = NonNullable<ReturnType<typeof readTallies>>;
type Header = NonNullable<ReturnType<typeof readHeader>>;

function readActiveTurn(
  turn: unknown,
  total: unknown,
  seat: SeatRecord | undefined,
  stage: Stage,
) {
  if (
    !optionalId(turn) ||
    (turn !== "" && (stage !== "running" || !seat || seat.watcher)) ||
    !uint32(total) ||
    total > MAX_POINTS ||
    (turn === "" && total !== 0)
  )
    return;
  return { turn, turnTotal: total };
}

function readWinner(
  winner: unknown,
  roundWinner: unknown,
  stage: Stage,
  { known, wins, history }: Tallies,
) {
  if (
    !optionalId(roundWinner) ||
    (roundWinner !== "" && !known.has(roundWinner)) ||
    !optionalId(winner) ||
    // A winner exactly when the match is over: one with the round wins for it, or the leader of a match that ran to
    // `MAX_ROUNDS` (`leader` in the rules).
    (stage === "over") !== (winner !== "") ||
    (winner !== "" &&
      (!known.has(winner) ||
        ((wins[winner] ?? 0) < WINS_NEEDED && history.length !== MAX_ROUNDS)))
  )
    return;
  return { roundWinner, winner };
}

function readSchedule(
  resumeAt: unknown,
  roundStartTick: unknown,
  turn: string,
  { tick, head, data }: { tick: number; head: Header; data: Tallies },
) {
  const { round, turnNo } = head;
  const { history, wins } = data;
  if (
    !uint32(resumeAt) ||
    !uint32(roundStartTick) ||
    roundStartTick > tick ||
    resumeAt > tick + BETWEEN_TICKS ||
    (turn !== "" && turnNo === 0) ||
    // A round win is exactly one decided round.
    history.length > round ||
    Object.values(wins).reduce((sum, count) => sum + count, 0) !==
      history.length
  )
    return;
  return { resumeAt, roundStartTick };
}

function readTurn(
  rawTurn: readonly unknown[],
  {
    tick,
    seats,
    head,
    data,
  }: {
    tick: number;
    seats: Map<string, SeatRecord>;
    head: Header;
    data: Tallies;
  },
) {
  const { stage } = head;
  const [
    turn,
    turnTotal,
    deadline,
    nextAct,
    lastRoll,
    lastRoller,
    roundWinner,
    winner,
    resumeAt,
    roundStartTick,
  ] = rawTurn;
  const turnSeat = typeof turn === "string" ? seats.get(turn) : undefined;
  const active = readActiveTurn(turn, turnTotal, turnSeat, stage);
  if (!active) return;
  if (
    !uint32(deadline) ||
    deadline > tick + MAX_TURN_TICKS ||
    !uint32(nextAct) ||
    nextAct > tick + MAX_BOT_DELAY ||
    !uint32(lastRoll) ||
    lastRoll > 6 ||
    !optionalId(lastRoller) ||
    (lastRoll === 0) !== (lastRoller === "")
  )
    return;
  const winners = readWinner(winner, roundWinner, stage, data);
  if (!winners) return;
  const schedule = readSchedule(resumeAt, roundStartTick, active.turn, {
    tick,
    head,
    data,
  });
  if (!schedule) return;
  return {
    ...active,
    deadline,
    nextAct,
    lastRoll,
    lastRoller,
    ...winners,
    ...schedule,
  };
}
export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): DiceRoom | undefined {
  if (fields.length !== 5 || !uint32(tick)) return;
  const [header, rawSeats, rawSettings, rawTurn, tallies] = fields;
  if (
    !Array.isArray(header) ||
    header.length !== 7 ||
    !Array.isArray(rawSeats) ||
    rawSeats.length > CAPACITY + MAX_WATCHERS ||
    !Array.isArray(rawTurn) ||
    rawTurn.length !== 10 ||
    !Array.isArray(tallies) ||
    tallies.length !== 6
  )
    return;
  const head = readHeader(header, rawSettings);
  if (!head) return;
  const seats = readSeats(rawSeats);
  if (!seats) return;
  const data = readTallies(tallies, { round: head.round, tick }, seats);
  if (!data) return;
  const turn = readTurn(rawTurn, { tick, seats, head, data });
  if (!turn) return;
  const { scores, wins, played, roster, history, stats } = data;
  return {
    tick,
    matchId: head.matchId,
    round: head.round,
    stage: head.stage,
    seats,
    settings: head.settings,
    turnTicks: head.turnTicks,
    rng: head.rng,
    turnNo: head.turnNo,
    rolls: head.rolls,
    ...turn,
    scores,
    wins,
    played,
    roster,
    history,
    stats,
  };
}

/** Canonical JSON (sorted keys, seats in slot then id order), then FNV-1a in two lanes: 16 hex characters. */
export function hashRoom(room: DiceRoom): string {
  const seats = [...room.seats.values()].sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return hashCheckpointJson({ ...room, seats });
}
