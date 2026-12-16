import test from "node:test";
import assert from "node:assert/strict";
import { APPLY, CLASS, ENROLL, WORK } from "../src/game/action-ids.js";
import { UNITS_PER_HOUR, WEEK_UNITS } from "../src/game/basics.js";
import { COURSES, JOBS } from "../src/game/data/jobs.js";
import { JOBHUB, MONO, COLLEGE } from "../src/game/data/places.js";
import { marketWage } from "../src/game/economy.js";
import { stats } from "../src/game/state.js";
import { act, enter, fold, started } from "./fixtures/lane.js";

const COOK = JOBS.findIndex((job) => job.sure === true);

test("hiring: the Line Cook is a sure thing, a shift costs 6 hours and pays 8 at the locked wage", () => {
  const room = started();
  enter(room, "a", JOBHUB);
  fold(room, { a: [act(room, JOBHUB, APPLY, COOK)] });
  const a = room.players.a!;
  assert.equal(a.job, COOK);
  assert.equal(a.wage, marketWage(room.economy, JOBS[COOK]!));
  assert.equal(a.happiness, 3);
  assert.equal(a.exp, 12, "experience +2 on hiring");
  enter(room, "a", MONO);
  const time = a.time,
    cash = a.cash;
  fold(room, { a: [act(room, MONO, WORK)] });
  assert.equal(a.time, time + 6 * UNITS_PER_HOUR);
  assert.equal(a.cash, cash + Math.round(a.wage * 8));
  assert.equal(a.dep, 21);
  assert.equal(stats(a, room.economy)[3], 20, "career = 10 × ⌊21 / 8⌋");
});

test("a short last shift is prorated, and garnishment takes half of what it actually paid (the original's bug fixed)", () => {
  const room = started();
  enter(room, "a", JOBHUB);
  fold(room, { a: [act(room, JOBHUB, APPLY, COOK)] });
  enter(room, "a", MONO);
  const a = room.players.a!;
  a.rentOwed = 100;
  a.time = WEEK_UNITS - 3 * UNITS_PER_HOUR;
  const cash = a.cash,
    full = Math.round(a.wage * 8),
    paid = Math.floor((full * 3) / 6);
  fold(room, { a: [act(room, MONO, WORK)] });
  assert.equal(a.cash, cash + paid - Math.floor(paid / 2));
  assert.equal(a.rentOwed, 100 - Math.floor(paid / 2));
  assert.equal(a.rentExt, -1, "no more extensions after a garnishment");
  assert.equal(a.time, WEEK_UNITS);
});

test("one player per position: two applications in the same tick go to the stronger candidate, a tie to the lower slot", () => {
  const room = started();
  enter(room, "a", JOBHUB);
  enter(room, "b", JOBHUB);
  room.players.b!.dep = 30;
  fold(room, {
    a: [act(room, JOBHUB, APPLY, COOK)],
    b: [act(room, JOBHUB, APPLY, COOK)],
  });
  assert.equal(room.players.b!.job, COOK, "b is the stronger candidate");
  assert.equal(room.players.a!.job, -1);
  assert.match(room.players.a!.msg, /Bo holds that job/);
  assert.equal(
    room.players.a!.time,
    room.players.b!.time,
    "both paid the 4 hours",
  );

  const tie = started();
  enter(tie, "a", JOBHUB);
  enter(tie, "b", JOBHUB);
  fold(tie, {
    b: [act(tie, JOBHUB, APPLY, COOK)],
    a: [act(tie, JOBHUB, APPLY, COOK)],
  });
  assert.equal(
    tie.players.a!.job,
    COOK,
    "equal candidates: the lower slot wins",
  );
  assert.equal(tie.players.b!.job, -1);
});

test("study: enroll pays the fee, each class costs 6 hours, and a degree lifts education, dependability and the caps", () => {
  const room = started();
  enter(room, "a", COLLEGE);
  const a = room.players.a!;
  a.cash = 1000;
  fold(room, { a: [act(room, COLLEGE, ENROLL, 0)] });
  assert.equal(a.courses[0], 0);
  assert.equal(a.cash, 1000 - COURSES[0]!.fee, "Trade Cert's tuition");
  for (let lesson = 0; lesson < 6; lesson++)
    fold(room, { a: [act(room, COLLEGE, CLASS, 0)] });
  assert.equal(a.courses[0], 6);
  a.courses[0] = 9;
  a.time = 0;
  fold(room, { a: [act(room, COLLEGE, CLASS, 0)] });
  assert.equal(a.courses[0], 10);
  assert.equal(stats(a, room.economy)[2], 11, "education = 11 a degree");
  assert.equal(a.dep, 25);
  assert.equal(a.eduCredit, 5);
  // A course needs its prerequisite: Engineering needs Pre-Engineering.
  fold(room, { a: [act(room, COLLEGE, ENROLL, 3)] });
  assert.equal(a.courses[3], -1);
  assert.match(a.msg, /needs Pre-Engineering/);
});

test("a course already at the lower bar after study books graduates on the next class, at no hours", () => {
  const room = started();
  enter(room, "a", COLLEGE);
  const a = room.players.a!;
  a.courses[0] = 9;
  a.durables.books = { n: 1, paid: 30, cheap: false };
  const time = a.time;
  fold(room, { a: [act(room, COLLEGE, CLASS, 0)] });
  assert.equal(a.courses[0], 10, "graduated, not stuck at 9 of 9");
  assert.equal(a.time, time, "no class to sit");
  assert.match(a.msg, /Graduated/);
  fold(room, { a: [act(room, COLLEGE, CLASS, 0)] });
  assert.match(a.msg, /already hold/);
});

test("a posting you can't get says why for free: tapping through them does not burn the week", () => {
  const room = started();
  enter(room, "a", JOBHUB);
  const a = room.players.a!;
  const top = JOBS.findIndex((job) => job.title === "Plant Director");
  const time = a.time;
  fold(room, { a: [act(room, JOBHUB, APPLY, top)] });
  assert.match(a.msg, /Not yet/);
  assert.equal(a.time, time);
  fold(room, { a: [act(room, JOBHUB, APPLY, COOK)] });
  assert.equal(a.job, COOK);
  assert.ok(a.time > time, "a real interview takes its hours");
});
