import { MAX_WEEKS, WEEK_UNITS } from "./basics.js";
import { JOBS } from "./data/jobs.js";
import { PLACES } from "./data/places.js";
import { STEPS } from "./streets.js";
import { FLAG_MASK, type PlayerState, TRAIL_WALKS } from "./state.js";
import { SCRATCH_PER_WEEK } from "./credit.js";
import {
  plain,
  int,
  num,
  bool,
  text,
  keys,
  list,
  type Fields,
  MONEY,
} from "./checkpoint-fields.js";
import { decodeBelongings } from "./checkpoint-inventory.js";

const PLAYER_KEYS = [
  "pos",
  "dest",
  "inside",
  "time",
  "done",
  "ready",
  "penalty",
  "cash",
  "bank",
  "loan",
  "loanLate",
  "holdings",
  "happiness",
  "relax",
  "home",
  "rent",
  "rentWeeks",
  "rentOwed",
  "rentExt",
  "rentBooked",
  "leaseEnd",
  "groceries",
  "meal",
  "clothes",
  "durables",
  "pawned",
  "scratched",
  "job",
  "wage",
  "raises",
  "dep",
  "exp",
  "maxExp",
  "minDep",
  "eduCredit",
  "expCredit",
  "failed",
  "courses",
  "flags",
  "goals",
  "finished",
  "notices",
  "msg",
  "msgN",
  "msgBad",
  "botAt",
  "botActs",
  "trail",
  "weekShifts",
  "weekClasses",
  "shifts",
  "bestWorth",
] as const;

function decodeWalks(r: Fields) {
  // Each walk: the clock unit it set off, the step it set off from and the place it headed for.
  const trail = list(r.trail, TRAIL_WALKS * 3, (value): value is number =>
    Number.isInteger(value),
  );
  const trailOk =
    trail !== undefined &&
    trail.length % 3 === 0 &&
    trail.every((value, k) =>
      k % 3 === 0
        ? int(value, 0, WEEK_UNITS)
        : k % 3 === 1
          ? int(value, 0, STEPS - 1)
          : int(value, 0, PLACES.length - 1),
    );
  return trailOk ? trail : undefined;
}
function decodeClock(r: Fields) {
  const place = (value: unknown) => int(value, -1, PLACES.length - 1);
  if (
    !int(r.pos, 0, STEPS - 1) ||
    !place(r.dest) ||
    !place(r.inside) ||
    (r.dest !== -1 && r.inside !== -1) ||
    !int(r.time, 0, WEEK_UNITS) ||
    !bool(r.done) ||
    !bool(r.ready) ||
    !int(r.penalty, 0, 1000)
  )
    return;
  return {
    pos: r.pos,
    dest: r.dest,
    inside: r.inside,
    time: r.time,
    done: r.done,
    ready: r.ready,
    penalty: r.penalty,
  };
}

function decodeBudget(r: Fields) {
  if (
    !int(r.cash, 0, MONEY) ||
    !int(r.bank, 0, MONEY) ||
    !int(r.loan, 0, MONEY) ||
    !int(r.loanLate, 0, 1000) ||
    !int(r.scratched, 0, SCRATCH_PER_WEEK)
  )
    return;
  return {
    cash: r.cash,
    bank: r.bank,
    scratched: r.scratched,
    loan: r.loan,
    loanLate: r.loanLate,
  };
}

function decodeHome(r: Fields) {
  if (
    !int(r.happiness, 0, 100) ||
    !int(r.relax, 0, 50) ||
    !int(r.home, 0, 1) ||
    !int(r.rent, 0, MONEY) ||
    !int(r.rentWeeks, 0, 100) ||
    !int(r.rentOwed, 0, MONEY) ||
    !int(r.rentExt, -1, 1000) ||
    !bool(r.rentBooked) ||
    !int(r.leaseEnd, 0, MAX_WEEKS + 20) ||
    !int(r.groceries, 0, 10_000) ||
    !int(r.meal, 0, 1)
  )
    return;
  return {
    happiness: r.happiness,
    relax: r.relax,
    home: r.home,
    rent: r.rent,
    rentWeeks: r.rentWeeks,
    rentOwed: r.rentOwed,
    rentExt: r.rentExt,
    rentBooked: r.rentBooked,
    leaseEnd: r.leaseEnd,
    groceries: r.groceries,
    meal: r.meal,
  };
}

function decodeJob(r: Fields) {
  if (
    !int(r.job, -1, JOBS.length - 1) ||
    !num(r.wage, 0, 1e6) ||
    (r.job === -1 && r.wage !== 0) ||
    !int(r.raises, 0, 1000) ||
    !int(r.dep, 0, 10_000) ||
    !int(r.exp, 0, 10_000) ||
    !int(r.maxExp, 0, 10_000) ||
    !int(r.minDep, 0, 100) ||
    !int(r.eduCredit, 0, 1000) ||
    !int(r.expCredit, 0, 1000)
  )
    return;
  return {
    job: r.job,
    wage: r.wage,
    raises: r.raises,
    dep: r.dep,
    exp: r.exp,
    maxExp: r.maxExp,
    minDep: r.minDep,
    eduCredit: r.eduCredit,
    expCredit: r.expCredit,
  };
}

function decodeProgress(r: Fields, tick: number) {
  if (
    !int(r.flags, 0, FLAG_MASK) ||
    !int(r.finished, 0, MAX_WEEKS + 2) ||
    !text(r.msg) ||
    !int(r.msgN, 0, 0xffffffff) ||
    !bool(r.msgBad) ||
    !int(r.botAt, 0, tick + 10_000) ||
    !int(r.botActs, 0, 10_000) ||
    !int(r.weekShifts, 0, 100) ||
    !int(r.weekClasses, 0, 100) ||
    !int(r.shifts, 0, 1e7) ||
    !num(r.bestWorth, -MONEY, MONEY)
  )
    return;
  return {
    flags: r.flags,
    finished: r.finished,
    msg: r.msg,
    msgN: r.msgN,
    msgBad: r.msgBad,
    botAt: r.botAt,
    botActs: r.botActs,
    weekShifts: r.weekShifts,
    weekClasses: r.weekClasses,
    shifts: r.shifts,
    bestWorth: r.bestWorth,
  };
}

export function decodePlayer(
  raw: unknown,
  tick: number,
): PlayerState | undefined {
  if (!plain(raw)) return;
  // A save from before the trail had none: it starts empty.
  const r = Object.hasOwn(raw, "trail") ? raw : { ...raw, trail: [] };
  if (!keys(r, PLAYER_KEYS)) return;

  const belongings = decodeBelongings(r);
  const trail = decodeWalks(r);
  const clock = decodeClock(r),
    budget = decodeBudget(r),
    home = decodeHome(r),
    job = decodeJob(r),
    progress = decodeProgress(r, tick);
  if (!belongings || !trail || !clock || !budget || !home || !job || !progress)
    return;
  const {
    holdings,
    clothes,
    failed,
    courses,
    notices,
    durables,
    pawned,
    picked,
  } = belongings;
  const { scratched, ...cash } = budget;
  return {
    ...clock,
    ...cash,
    holdings,
    ...home,
    clothes,
    durables,
    pawned,
    scratched,
    ...job,
    failed,
    courses,
    flags: progress.flags,
    goals: picked,
    finished: progress.finished,
    notices,
    msg: progress.msg,
    msgN: progress.msgN,
    msgBad: progress.msgBad,
    botAt: progress.botAt,
    botActs: progress.botActs,
    trail,
    weekShifts: progress.weekShifts,
    weekClasses: progress.weekClasses,
    shifts: progress.shifts,
    bestWorth: progress.bestWorth,
  };
}
