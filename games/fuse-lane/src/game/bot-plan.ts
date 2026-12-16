import { UNITS_PER_HOUR } from "./basics.js";
import { ITEMS } from "./data/items.js";
import { JOBS } from "./data/jobs.js";
import { JOBHUB, WORKPLACE, hiresAtGate } from "./data/places.js";
import { HOURS } from "./actions.js";
import { shelfPrice, shiftBonus, type Economy } from "./economy.js";
import { seedOf } from "./random.js";
import type { FuseLaneRoom } from "./room.js";
import { walkSteps } from "./streets.js";
import { hoursLeft, stats, wearing, type PlayerState } from "./state.js";

/**
 * The bot: a simplified port of the original's priority list (goals-ai notes §7): keep a job, pay the rent, keep food
 * and clothes, work, climb the ladder, study, buy goods, save and invest, then sleep. It reads only the room and returns
 * the same kind of decision a player's entry makes, so every replica decides alike and a rollback replays it.
 */
export type BotMove =
  | { kind: "walk"; place: number }
  | { kind: "act"; place: number; action: number; a: number; b: number }
  | { kind: "end" };

/** Ticks between a bot's moves, so its play reads as a person tapping. */
export const BOT_DELAY = 5;
/** A bot that has acted this often in one week calls it a week. */
export const BOT_MAX_ACTS = 60;
/**
 * What each bot level (`room.level`: easy, normal, hard) does with its week: how many moves before it calls it a
 * week, the shifts and classes it aims for, and whether it asks for raises, chases better jobs and buys comfort, and
 * whether it trades.
 */
export const BOT_LEVELS = [
  { acts: 12, shifts: 2, classes: 1, climb: false, trade: false, idle: 0 },
  { acts: 22, shifts: 3, classes: 2, climb: true, trade: true, idle: 8 },
  {
    acts: BOT_MAX_ACTS,
    shifts: 3,
    classes: 3,
    climb: true,
    trade: true,
    idle: 0,
  },
] as const;

/**
 * How each bot likes to live, so rivals play differently: shifts and classes a week at full skill, the share of a
 * surplus it invests rather than saves, and how much of a cushion it keeps before buying comfort. Every match deals
 * them out from its seed (`botStyle`), so the same match always has the same rivals.
 */
export const BOT_STYLES = [
  {
    name: "Steady",
    shifts: 3,
    classes: 3,
    invest: 0.5,
    comfort: 900,
    scratch: 1,
    borrow: false,
  },
  {
    name: "Hustler",
    shifts: 5,
    classes: 3,
    invest: 0.3,
    comfort: 1400,
    scratch: 3,
    borrow: false,
  },
  {
    name: "Scholar",
    shifts: 2,
    classes: 5,
    invest: 0.3,
    comfort: 900,
    scratch: 0,
    borrow: true,
  },
  {
    name: "Investor",
    shifts: 3,
    classes: 3,
    invest: 0.9,
    comfort: 1200,
    scratch: 0,
    borrow: true,
  },
] as const;
/** A bot's style: dealt from the match seed and the bot's slot, so every replica agrees and no state is kept. */
export function botStyle(room: FuseLaneRoom, id: string) {
  const slot = room.roster[id]?.slot ?? 0;
  return BOT_STYLES[(seedOf(room.matchId) + slot) % BOT_STYLES.length]!;
}

export const itemAt = (
  place: number,
  test: (index: number) => boolean,
): number =>
  ITEMS.findIndex((item, index) => item.place === place && test(index));

/** The goal (`GOAL_NAMES` index) furthest from done, as a share of its target; -1 when all are met. */
function laggingGoal(player: PlayerState, economy: Economy): number {
  let worst = -1,
    least = 1;
  stats(player, economy).forEach((value, index) => {
    const goal = player.goals[index]!;
    const share = value / Math.max(1, goal);
    if (value < goal && share < least) {
      least = share;
      worst = index;
    }
  });
  return worst;
}

export function planWeek(room: FuseLaneRoom, id: string) {
  const player = room.players[id]!,
    economy = room.economy,
    left = hoursLeft(player),
    cash = player.cash;
  const level = BOT_LEVELS[room.level] ?? BOT_LEVELS[2],
    style = botStyle(room, id),
    // A bot leans into whichever goal lags furthest behind: a hard one by two more shifts or classes, a normal one by
    // one, an easy one not at all.
    lean = room.level,
    lag = lean > 0 ? laggingGoal(player, economy) : -1,
    // An easy bot works and studies less than its style would.
    baseShifts = Math.max(
      level.shifts - 1,
      style.shifts - (room.level ? 0 : 1),
    ),
    baseClasses = Math.max(1, style.classes - (room.level ? 0 : 2)),
    // ...and makes room for it by easing off the other.
    shifts =
      lag === 0
        ? baseShifts + lean
        : lag === 2
          ? Math.min(baseShifts, 2)
          : baseShifts,
    classes =
      lag === 2
        ? baseClasses + lean
        : lag === 0
          ? Math.min(baseClasses, 2)
          : baseClasses,
    comfort = lag === 1 ? style.comfort / 2 : style.comfort,
    // A bot that reads the news (normal or hard) works an extra shift when its employer pays rush rates.
    rush =
      level.climb &&
      player.job >= 0 &&
      shiftBonus(economy, JOBS[player.job]!.employer) > 1
        ? 1
        : 0;
  const travel = (place: number) =>
    player.inside === place
      ? 0
      : walkSteps(player.pos, place) / UNITS_PER_HOUR + HOURS.enter;
  const fits = (place: number, hours: number) =>
    travel(place) + hours <= left + 0.001;
  const go = (
    place: number,
    action: number,
    a = 0,
    b = 0,
    hours = 0,
  ): BotMove | undefined => {
    if (!fits(place, hours)) return undefined;
    return player.inside === place
      ? { kind: "act", place, action, a, b }
      : { kind: "walk", place };
  };
  const price = (index: number) => shelfPrice(economy, ITEMS[index]!);
  const goals = player.goals;
  const job = player.job >= 0 ? JOBS[player.job]! : undefined;
  const workplace = job ? WORKPLACE[job.employer]! : -1;
  /** Where to apply for a position: its employer's gate when that hires and is no further than the Job Hub. */
  const office = (index: number) => {
    const gate = WORKPLACE[JOBS[index]!.employer]!;
    return gate >= 0 && hiresAtGate(gate) && travel(gate) <= travel(JOBHUB)
      ? gate
      : JOBHUB;
  };

  const dressed = job !== undefined && wearing(player) >= job.uniform;
  return {
    room,
    id,
    player,
    economy,
    left,
    cash,
    level,
    style,
    shifts,
    classes,
    comfort,
    rush,
    go,
    price,
    goals,
    job,
    workplace,
    office,
    dressed,
  };
}

export type WeekPlan = ReturnType<typeof planWeek>;
