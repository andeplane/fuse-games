import { COMPANIES, ECONOMY } from "./data/economy.js";
import { JOBS, type JobData } from "./data/jobs.js";
import { garnishLoan } from "./credit.js";
import { EMPLOYERS, JOBHUB, WORKPLACE, hiresAtGate } from "./data/places.js";
import {
  gigWage,
  hiring,
  marketWage,
  shiftBonus,
  type Economy,
} from "./economy.js";
import { r2, randInt } from "./random.js";
import { nameOf, type FuseLaneRoom } from "./room.js";
import {
  ASKED_RAISE,
  WORKED,
  addHappiness,
  degrees,
  dressedFor,
  hasDegree,
  hoursLeft,
  say,
  spendHours,
  type PlayerState,
} from "./state.js";
import { HOURS, PAID_HOURS } from "./action-ids.js";
import { type Activity, busy } from "./activity.js";

/** Who holds a position, or undefined: one player per position. */
export function holder(room: FuseLaneRoom, job: number): string | undefined {
  for (const [id, player] of Object.entries(room.players))
    if (player.job === job) return id;
  return undefined;
}
/** The hiring requirements a player misses, in words; empty when only luck stands between them and the job. */
export function missing(player: PlayerState, job: JobData): string[] {
  const reasons: string[] = [];
  if (!job.degrees.every((course) => hasDegree(player, course)))
    reasons.push("a degree");
  if (player.dep < (job.dep === 10 ? 0 : job.dep)) reasons.push("work history");
  if (player.exp < job.exp) reasons.push("experience");
  if (!dressedFor(player, job.uniform)) reasons.push("the right clothes");
  return reasons;
}
/** How strong an applicant is: who wins when several apply for one opening at once. */
export const strength = (player: PlayerState): number =>
  player.dep + player.exp + 8 * degrees(player);
/** The luck roll's bar: (dep + exp + 8 × degrees + 10) / 3 + 30, harder when unemployment is high. */
export function hireOdds(economy: Economy, player: PlayerState): number {
  const slack = Math.max(0, economy.unemployment - 5) * ECONOMY.hiringSlack;
  return Math.floor((strength(player) + 10) / 3) + 30 - Math.floor(slack);
}

function hire(room: FuseLaneRoom, player: PlayerState, index: number): void {
  const job = JOBS[index]!;
  player.job = index;
  player.raises = 0;
  player.exp += 2;
  // Experience keeps growing on the job well past its bar: it opens seniority raises and the next rung.
  player.maxExp = job.exp + 25;
  player.minDep = job.dep;
  player.dep = Math.max(player.dep, 10);
  player.wage = marketWage(room.economy, job);
  addHappiness(player, 3);
  say(
    player,
    `Hired! ${job.title} at ${EMPLOYERS[job.employer]}, $${player.wage.toFixed(2)}/h.`,
  );
}

/**
 * The applications of one log tick, resolved together: for each position the strongest applicant goes first (then the
 * lower slot), so two players applying in the same moment get the same answer on every device.
 */
export function resolveApplications(
  room: FuseLaneRoom,
  applications: { id: string; job: number; slot: number }[],
): void {
  const byJob = new Map<number, typeof applications>();
  for (const application of applications) {
    const list = byJob.get(application.job) ?? [];
    list.push(application);
    byJob.set(application.job, list);
  }
  for (const job of [...byJob.keys()].sort((a, b) => a - b)) {
    const list = byJob
      .get(job)!
      .sort(
        (a, b) =>
          strength(room.players[b.id]!) - strength(room.players[a.id]!) ||
          a.slot - b.slot ||
          (a.id < b.id ? -1 : 1),
      );
    for (const { id } of list) apply(room, id, job);
  }
}
/** Where a player can apply for a job: the Job Hub, or the gate of an employer that hires there (the factory, the docks). */
export const appliesAt = (place: number, job: JobData): boolean =>
  place === JOBHUB || (place === WORKPLACE[job.employer] && hiresAtGate(place));

function apply(room: FuseLaneRoom, id: string, index: number): void {
  const player = room.players[id]!,
    job = JOBS[index]!;
  if (busy(player) || !appliesAt(player.inside, job)) return;
  if (player.job === index)
    return say(
      player,
      "You already work there. Ask for a raise instead.",
      true,
    );
  // What the posting already shows (a freeze, what you're missing, turned down this week) is said at once, free:
  // tapping through postings you can't get must not burn the week. An interview costs the hours, also one lost
  // to a rival who applied in the same moment.
  const taken = holder(room, index);
  if (taken) {
    spendHours(player, HOURS.apply);
    return say(player, `${nameOf(room, taken)} holds that job.`, true);
  }
  if (!hiring(room.economy, job.employer))
    return say(player, `${EMPLOYERS[job.employer]} has a hiring freeze.`, true);
  const reasons = missing(player, job);
  if (reasons.length)
    return say(player, `Not yet: you need ${reasons.join(", ")}.`, true);
  if (player.failed.includes(index))
    return say(player, "Still no openings. Try next week.", true);
  spendHours(player, HOURS.apply);
  if (!job.sure && randInt(room, 1, 100) > hireOdds(room.economy, player)) {
    player.failed.push(index);
    return say(player, "No openings right now. Try another posting.", true);
  }
  hire(room, player, index);
}

/** Seniority steps a position pays on top of the market, at most. */
export const MAX_SENIORITY = 4;
/**
 * The wage a seniority raise would give: +8% for each step, with experience past the job's bar (6 a step) and at
 * most `MAX_SENIORITY` steps; the current wage when no step is due. Hard work pays without a degree, slowly.
 */
export function seniorityRaise(player: PlayerState, job: JobData): number {
  const steps = Math.min(
    MAX_SENIORITY,
    Math.floor(Math.max(0, player.exp - job.exp) / 6),
  );
  return player.raises < steps ? r2(player.wage * 1.08) : player.wage;
}

// ---- shifts --------------------------------------------------------------------------------------------------

/** Pay for one shift worth `full` dollars with `left` hours on the clock: prorated when under 6 remain. */
const prorate = (full: number, left: number): number =>
  left >= HOURS.work ? full : Math.floor((full * left) / HOURS.work);

export function work({ room, player }: Activity): void {
  if (player.job < 0) return;
  const job = JOBS[player.job]!;
  if (player.inside !== WORKPLACE[job.employer]) return;
  if (!dressedFor(player, job.uniform))
    return say(
      player,
      "You're not dressed for this job. Threads can fix that.",
      true,
    );
  if (player.dep < player.minDep - 5) {
    player.job = -1;
    player.wage = 0;
    return say(player, "You missed too much work. You're fired!", true);
  }
  const warn = player.dep < player.minDep - 2 && (player.flags & WORKED) === 0;
  if (player.exp < player.maxExp + player.expCredit) player.exp++;
  if (player.dep < player.minDep + 20 + player.eduCredit) player.dep++;
  player.flags |= WORKED;
  const gross = prorate(
    Math.round(
      player.wage * PAID_HOURS * shiftBonus(room.economy, job.employer),
    ),
    hoursLeft(player),
  );
  settleShift(room, player, { job, gross, warn });
}
function settleShift(
  room: FuseLaneRoom,
  player: PlayerState,
  { job, gross, warn }: { job: JobData; gross: number; warn: boolean },
) {
  let net = gross;
  let garnished = 0;
  // The original garnished from full-shift pay even on a short shift; this uses what the shift actually paid.
  if (player.rentOwed > 0 && gross > 0) {
    garnished =
      gross / 2 > player.rentOwed ? player.rentOwed : Math.floor(gross / 2);
    player.rentOwed -= garnished;
    net = gross - garnished;
    player.rentExt = -1;
    room.economy.companies[7]!.spend += garnished;
  }
  // A loan in arrears: Neobank takes half of what is left.
  const toBank = garnishLoan(player, net);
  net -= toBank;
  player.cash += net;
  player.shifts++;
  player.weekShifts++;
  spendHours(player, HOURS.work);
  if (job.employer < COMPANIES.length) {
    const company = room.economy.companies[job.employer]!;
    company.wages += gross;
    company.output += Math.round(gross * ECONOMY.companies.productivity);
  }
  say(
    player,
    toBank
      ? `Shift done: $${net} (Neobank took $${toBank} for your loan${garnished ? `, KeyNest $${garnished}` : ""}).`
      : garnished
        ? `Shift done: $${net} (KeyNest garnished $${garnished}).`
        : warn
          ? `Shift done: $${net}. Your boss says: show up more, or else.`
          : `Shift done: +$${net}.${shiftBonus(room.economy, job.employer) > 1 ? " Rush pay!" : ""}`,
    garnished > 0 || toBank > 0 || warn,
  );
}

export function askRaise({ room, player, place }: Activity): void {
  const economy = room.economy;
  if (place !== JOBHUB || player.job < 0) return;
  const job = JOBS[player.job]!,
    market = marketWage(economy, job);
  player.flags |= ASKED_RAISE;
  spendHours(player, HOURS.raise);
  if (player.dep < job.dep + 5 * player.raises)
    return say(player, "Not now. Show up more and ask again.", true);
  // Behind the market: matched to it. At or above it: a loyal, experienced hand earns a seniority step on top.
  const senior = seniorityRaise(player, job);
  const wage = market > player.wage ? market : senior;
  if (wage <= player.wage)
    return say(
      player,
      `The market pays $${market.toFixed(2)}/h. You already get more. Put in more shifts first.`,
      true,
    );
  player.wage = wage;
  player.raises++;
  return say(player, `Raise! Now $${wage.toFixed(2)}/h.`);
}

export function quit({ player, place }: Activity): void {
  if (place !== JOBHUB || player.job < 0) return;
  player.job = -1;
  player.wage = 0;
  return say(player, "You quit. Freedom tastes like instant noodles.");
}

export function gig({ room, player, place }: Activity): void {
  const economy = room.economy;
  if (place !== JOBHUB) return;
  const gross = prorate(
    Math.round(gigWage(economy) * PAID_HOURS),
    hoursLeft(player),
  );
  const toBank = garnishLoan(player, gross);
  player.cash += gross - toBank;
  spendHours(player, HOURS.gig);
  return say(
    player,
    `Delivered 14 burritos: +$${gross - toBank}.${toBank ? ` Neobank took $${toBank} for the loan.` : ""}`,
  );
}
