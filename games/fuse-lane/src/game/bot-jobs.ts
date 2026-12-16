import { ITEMS } from "./data/items.js";
import { JOBS } from "./data/jobs.js";
import { JOBHUB, THREADS } from "./data/places.js";
import {
  APPLY,
  BUY,
  GIG,
  HOURS,
  RAISE,
  WORK,
  MAX_SENIORITY,
  holder,
  missing,
  seniorityRaise,
} from "./actions.js";
import { hiring, marketWage } from "./economy.js";
import type { FuseLaneRoom } from "./room.js";
import { ASKED_RAISE, wealth, type PlayerState } from "./state.js";
import { type BotMove, type WeekPlan, itemAt } from "./bot-plan.js";

/** The best position a player could get now: free, hiring, requirements met, not refused this week. */
export function bestJob(
  room: FuseLaneRoom,
  id: string,
  player: PlayerState,
): number {
  let best = -1,
    bestWage = player.job >= 0 ? player.wage * 1.1 : 0;
  JOBS.forEach((job, index) => {
    if (index === player.job || player.failed.includes(index)) return;
    const taken = holder(room, index);
    if (taken && taken !== id) return;
    if (!hiring(room.economy, job.employer) || missing(player, job).length)
      return;
    const wage = marketWage(room.economy, job);
    if (wage > bestWage) {
      best = index;
      bestWage = wage;
    }
  });
  return best;
}

/** The next position up that a player is missing only clothes for, if any: worth dressing up for. */
function nextUniform(room: FuseLaneRoom, player: PlayerState): number {
  let level = -1;
  for (const job of JOBS) {
    const reasons = missing(player, job);
    if (
      reasons.length === 1 &&
      reasons[0] === "the right clothes" &&
      marketWage(room.economy, job) > player.wage * 1.1
    )
      level = Math.max(level, job.uniform);
  }
  return level;
}

export function seekJob({
  room,
  id,
  player,
  job,
  go,
  office,
}: WeekPlan): BotMove | undefined {
  // 1. Get a job.
  if (!job) {
    const best = bestJob(room, id, player);
    if (best >= 0) {
      return go(office(best), APPLY, best, 0, HOURS.apply);
    }
  }
}

export function dress({
  room,
  player,
  job,
  cash,
  price,
  go,
}: WeekPlan): BotMove | undefined {
  // 4. Clothes: the job's level, or the level the next better job needs.
  const need = job?.uniform ?? 0,
    want = Math.max(need, cash > 600 ? nextUniform(room, player) : -1);
  const weeksAtLeast = (level: number) =>
    Math.max(...player.clothes.slice(level));
  for (const level of want > need ? [need, want] : [need]) {
    if (weeksAtLeast(level) > 1) continue;
    const item = itemAt(THREADS, (index) => ITEMS[index]!.level === level);
    if (cash >= price(item)) {
      const move = go(THREADS, BUY, item);
      if (move) return move;
    }
  }
}

export function work({
  player,
  job,
  dressed,
  shifts,
  rush,
  cash,
  go,
  workplace,
  left,
}: WeekPlan): BotMove | undefined {
  // 5. Work three shifts a week (more while broke).
  if (job && dressed && (player.weekShifts < shifts + rush || cash < 150)) {
    const move = go(workplace, WORK, 0, 0, Math.min(HOURS.work, left));
    if (move && left >= 1) return move;
  }
}

export function askRaise({
  player,
  level,
  job,
  economy,
  go,
}: WeekPlan): BotMove | undefined {
  // 6. A raise, or a better job.
  if (
    level.climb &&
    job &&
    (player.flags & ASKED_RAISE) === 0 &&
    player.raises < 3 + MAX_SENIORITY
  ) {
    const market = marketWage(economy, job);
    if (
      (market > player.wage * 1.05 ||
        seniorityRaise(player, job) > player.wage) &&
      player.dep >= job.dep + 5 * player.raises
    ) {
      return go(JOBHUB, RAISE, 0, 0, HOURS.raise);
    }
  }
}

export function climb({
  job,
  room,
  id,
  player,
  level,
  go,
  office,
}: WeekPlan): BotMove | undefined {
  // Every bot climbs the ladder; a weaker one waits for more experience first.
  if (job) {
    const best = bestJob(room, id, player);
    if (best >= 0 && player.exp >= job.exp + (level.climb ? 8 : 24)) {
      return go(office(best), APPLY, best, 0, HOURS.apply);
    }
  }
}

export function extraWork({
  job,
  dressed,
  player,
  economy,
  goals,
  left,
  go,
  workplace,
}: WeekPlan): BotMove | undefined {
  // 10. More work while wealth is short, gig work without a job.
  if (job && dressed && wealth(player, economy) < goals[0] && left >= 3) {
    const move = go(workplace, WORK, 0, 0, Math.min(HOURS.work, left));
    if (move) return move;
  }
  if (!job && left >= HOURS.gig) {
    const move = go(JOBHUB, GIG, 0, 0, HOURS.gig);
    if (move) return move;
  }
}
