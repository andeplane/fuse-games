import test from "node:test";
import assert from "node:assert/strict";
import {
  APPLY,
  GIG,
  HOURS,
  QUIT,
  RAISE,
  WORK,
} from "../src/game/action-ids.js";
import { UNITS_PER_HOUR, WEEK_UNITS } from "../src/game/basics.js";
import { JOBS } from "../src/game/data/jobs.js";
import { COLLEGE, GIGAFACTORY, JOBHUB, MONO } from "../src/game/data/places.js";
import { gigWage, marketWage } from "../src/game/economy.js";
import { resolveApplications } from "../src/game/employment.js";
import { type FuseLaneRoom } from "../src/game/room.js";
import { ASKED_RAISE, type PlayerState } from "../src/game/state.js";
import { started } from "./fixtures/lane.js";
import { standIn, doing, unchanged } from "./fixtures/actions.js";

const job = (title: string, employer?: number): number => {
  const index = JOBS.findIndex(
    (entry) =>
      entry.title === title &&
      (employer === undefined || entry.employer === employer),
  );
  assert.ok(index >= 0, title);
  return index;
};

const COOK = job("Line Cook");

const MEGA = 6,
  MONO_CO = 3;

function hireCook(room: FuseLaneRoom, id = "a"): PlayerState {
  standIn(room, id, JOBHUB);
  const player = doing(room, id, JOBHUB, APPLY, COOK);
  assert.equal(player.job, COOK);
  player.time = 0;
  return player;
}

test("a raise needs the market above your wage and a record of showing up", () => {
  const room = started();
  const a = hireCook(room);
  a.exp = 0; // no seniority step due: only the market moves the wage here
  const wage = a.wage;
  room.economy.wageIndex *= 1.5;
  const market = marketWage(room.economy, JOBS[COOK]!);
  doing(room, "a", JOBHUB, RAISE);
  assert.equal(a.msg, `Raise! Now $${market.toFixed(2)}/h.`);
  assert.equal(a.wage, market);
  assert.ok(market > wage);
  assert.equal(a.raises, 1);
  assert.equal(a.time, HOURS.raise * UNITS_PER_HOUR);
  assert.ok(a.flags & ASKED_RAISE);
  doing(room, "a", JOBHUB, RAISE);
  assert.equal(
    a.msg,
    `The market pays $${market.toFixed(2)}/h. You already get more. Put in more shifts first.`,
  );
  assert.ok(a.msgBad);
  room.economy.wageIndex *= 1.5;
  a.dep = 12; // a second raise needs 10 + 5
  doing(room, "a", JOBHUB, RAISE);
  assert.equal(a.msg, "Not now. Show up more and ask again.");
  assert.equal(a.wage, market);
  // Only at the Job Hub, and only with a job.
  standIn(room, "a", MONO);
  unchanged(a, () => doing(room, "a", MONO, RAISE));
  const b = standIn(room, "b", JOBHUB);
  unchanged(b, () => doing(room, "b", JOBHUB, RAISE));
});

test("quitting at the Job Hub ends the job; gig work pays at once, prorated on the week's last hours", () => {
  const room = started();
  const a = hireCook(room);
  doing(room, "a", JOBHUB, QUIT);
  assert.equal(a.job, -1);
  assert.equal(a.wage, 0);
  assert.match(a.msg, /You quit/);
  unchanged(a, () => doing(room, "a", JOBHUB, QUIT));

  const full = Math.round(gigWage(room.economy) * 8);
  const cash = a.cash;
  doing(room, "a", JOBHUB, GIG);
  assert.equal(a.cash, cash + full);
  assert.equal(a.msg, `Delivered 14 burritos: +$${full}.`);
  assert.equal(a.time, HOURS.gig * UNITS_PER_HOUR);
  a.time = WEEK_UNITS - 3 * UNITS_PER_HOUR;
  doing(room, "a", JOBHUB, GIG);
  assert.equal(a.cash, cash + full + Math.floor((full * 3) / 6));
  assert.equal(a.time, WEEK_UNITS);
  assert.ok(a.done, "out of hours, the week is over");
  const b = standIn(room, "b", MONO);
  unchanged(b, () => doing(room, "b", MONO, GIG));
});

test("an application answers why not: your own job, a freeze, missing requirements, a failed roll", () => {
  const room = started();
  const a = hireCook(room);
  doing(room, "a", JOBHUB, APPLY, COOK);
  assert.equal(a.msg, "You already work there. Ask for a raise instead.");
  assert.equal(a.time, 0, "and costs no hours");

  const floor = job("Floor Associate");
  room.economy.companies[MEGA]!.health = -1;
  doing(room, "a", JOBHUB, APPLY, floor);
  assert.equal(a.msg, "MegaMart has a hiring freeze.");
  assert.equal(a.time, 0, "a freeze the posting shows costs no hours");
  room.economy.companies[MEGA]!.health = 0.2;

  const b = standIn(room, "b", JOBHUB);
  b.clothes = [0, 0, 0];
  doing(room, "b", JOBHUB, APPLY, job("Store Manager", MEGA));
  assert.equal(
    b.msg,
    "Not yet: you need a degree, work history, experience, the right clothes.",
  );
  b.clothes = [6, 0, 0];

  // Mass unemployment: the luck roll cannot succeed, and the posting stays shut this week.
  room.economy.unemployment = 60;
  doing(room, "b", JOBHUB, APPLY, floor);
  assert.equal(b.msg, "No openings right now. Try another posting.");
  assert.deepEqual(b.failed, [floor]);
  room.economy.unemployment = 0;
  doing(room, "b", JOBHUB, APPLY, floor);
  assert.equal(b.msg, "Still no openings. Try next week.");
  assert.equal(b.job, -1);

  // The factory gate takes the factory's own jobs only.
  standIn(room, "b", GIGAFACTORY);
  unchanged(b, () => doing(room, "b", GIGAFACTORY, APPLY, floor));
});

test("equal applicants in the same slot are ordered by id, so every replica hires the same one", () => {
  for (const order of [
    ["b", "a"],
    ["a", "b"],
  ]) {
    const room = started();
    standIn(room, "a", JOBHUB);
    standIn(room, "b", JOBHUB);
    resolveApplications(
      room,
      order.map((id) => ({ id, job: COOK, slot: 0 })),
    );
    assert.equal(room.players.a!.job, COOK);
    assert.match(room.players.b!.msg, /Ada holds that job/);
  }
});

test("a shift needs the uniform; slipping dependability draws a warning, then the sack", () => {
  const room = started();
  const a = hireCook(room);
  standIn(room, "a", MONO);
  a.clothes = [0, 0, 0];
  doing(room, "a", MONO, WORK);
  assert.equal(a.msg, "You're not dressed for this job. Threads can fix that.");
  assert.equal(a.shifts, 0);
  a.clothes = [6, 0, 0];

  const company = room.economy.companies[MONO_CO]!;
  const gross = Math.round(a.wage * 8);
  doing(room, "a", MONO, WORK);
  assert.equal(a.msg, `Shift done: +$${gross}.`);
  assert.equal(company.wages, gross);
  assert.ok(company.output > 0);

  a.dep = 7;
  a.flags = 0;
  doing(room, "a", MONO, WORK);
  assert.equal(
    a.msg,
    `Shift done: $${gross}. Your boss says: show up more, or else.`,
  );
  assert.ok(a.msgBad);
  assert.equal(a.dep, 8);

  // Arrears smaller than half the pay are taken whole.
  a.rentOwed = 5;
  a.time = 0;
  const cash = a.cash;
  doing(room, "a", MONO, WORK);
  assert.equal(a.cash, cash + gross - 5);
  assert.equal(a.rentOwed, 0);
  assert.equal(a.msg, `Shift done: $${gross - 5} (KeyNest garnished $5).`);
  assert.equal(room.economy.companies[7]!.spend, 5);

  a.dep = 4;
  a.time = 0;
  doing(room, "a", MONO, WORK);
  assert.equal(a.msg, "You missed too much work. You're fired!");
  assert.equal(a.job, -1);
  assert.equal(a.wage, 0);
  unchanged(a, () => doing(room, "a", MONO, WORK));
});

test("the college's own staff are paid outside the company books, and only at the college", () => {
  const room = started();
  const custodian = job("Custodian");
  const b = standIn(room, "b", JOBHUB);
  doing(room, "b", JOBHUB, APPLY, custodian);
  if (b.job !== custodian) {
    // The luck roll: retry with odds made certain.
    b.failed = [];
    b.dep = 200;
    doing(room, "b", JOBHUB, APPLY, custodian);
  }
  assert.equal(b.job, custodian);
  unchanged(b, () => doing(room, "b", JOBHUB, WORK));
  standIn(room, "b", COLLEGE);
  const books = room.economy.companies.map((company) => company.wages);
  doing(room, "b", COLLEGE, WORK);
  assert.equal(b.shifts, 1);
  assert.deepEqual(
    room.economy.companies.map((company) => company.wages),
    books,
  );
});
