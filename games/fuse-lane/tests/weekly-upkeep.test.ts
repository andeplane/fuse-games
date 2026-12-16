import test from "node:test";
import assert from "node:assert/strict";
import { BUY, MOVE, PAY_RENT, RELAX } from "../src/game/action-ids.js";
import { UNITS_PER_HOUR } from "../src/game/basics.js";
import { ITEMS } from "../src/game/data/items.js";
import { FRESHCO, KEYNEST, MONO, ROOMSHARE } from "../src/game/data/places.js";
import { doorOf } from "../src/game/streets.js";
import { act, enter, fold, nextWeek, started } from "./fixtures/lane.js";

const BURGER = 3;

test("Monday upkeep: hunger costs 20 hours, fast food feeds one week, clothes and rent count down, dependability decays", () => {
  const room = started();
  enter(room, "b", MONO);
  fold(room, { b: [act(room, MONO, BUY, BURGER)] });
  nextWeek(room);
  const a = room.players.a!,
    b = room.players.b!;
  assert.equal(room.week, 2);
  assert.ok(
    a.time === 20 * UNITS_PER_HOUR || a.time === 30 * UNITS_PER_HOUR,
    "a went hungry (and may have seen the doctor)",
  );
  assert.ok(a.notices.some((line) => /hungry/.test(line)));
  assert.ok(
    b.time <= 10 * UNITS_PER_HOUR,
    "b ate (and at most saw the doctor)",
  );
  assert.equal(b.meal, 0, "the burger is eaten");
  for (const player of [a, b]) {
    assert.equal(player.dep, 17);
    assert.equal(player.clothes[0], 5);
    assert.equal(player.rentWeeks, 2);
    assert.equal(player.pos, doorOf(ROOMSHARE));
  }
});

test("groceries spoil without a fridge; with one they keep up to 6 weeks", () => {
  const room = started();
  const a = room.players.a!,
    b = room.players.b!;
  a.groceries = 4;
  b.groceries = 9;
  b.durables.fridge = { n: 1, paid: 876, cheap: false };
  nextWeek(room);
  assert.equal(a.groceries, 0);
  assert.ok(a.notices.some((line) => /spoiled/.test(line)));
  assert.equal(b.groceries, 5, "cut to 6, then a week eaten");
});

test("unpaid rent on rent day becomes arrears; paying gives the rest of the 4-week period", () => {
  const room = started();
  for (let week = 1; week < 4; week++) nextWeek(room);
  assert.equal(room.week, 4);
  const a = room.players.a!,
    b = room.players.b!;
  assert.equal(a.rentWeeks, 0);
  assert.ok(a.notices.some((line) => /Rent day/.test(line)));
  b.cash = 1000;
  enter(room, "b", KEYNEST);
  fold(room, { b: [act(room, KEYNEST, PAY_RENT)] });
  assert.equal(b.rentWeeks, 4);
  assert.equal(b.cash, 1000 - b.rent);
  nextWeek(room);
  assert.equal(a.rentOwed, a.rent);
  assert.equal(b.rentOwed, 0);
  assert.equal(b.rentWeeks, 3);
});

test("unspent hours are sleep: each 6 is one relax press, with the relax happiness once", () => {
  const room = started();
  enter(room, "b", ROOMSHARE);
  fold(room, { b: [act(room, ROOMSHARE, RELAX)] });
  assert.equal(room.players.b!.relax, 28);
  nextWeek(room);
  // a slept the whole week (10 presses, capped at 50); b had relaxed and slept 8 presses, also to the cap.
  assert.equal(room.players.a!.happiness >= 0, true);
  assert.equal(room.players.a!.relax, 49, "50 after sleep, −1 Monday decay");
  assert.equal(room.players.b!.relax, 49);
});

test("moving off the rent grid lands the lease on a rent day, so rent comes due with a notice", () => {
  const room = started();
  nextWeek(room);
  assert.equal(room.week, 2);
  const a = room.players.a!;
  a.cash = 5000;
  enter(room, "a", KEYNEST);
  fold(room, { a: [act(room, KEYNEST, MOVE, 1)] });
  assert.equal(a.home, 1);
  assert.equal(
    a.rentWeeks,
    6,
    "at least the 4 weeks paid for, to the week-8 rent day",
  );
  for (let week = 2; week < 8; week++) {
    nextWeek(room);
    assert.equal(a.rentOwed, 0, `no silent arrears in week ${room.week}`);
  }
  assert.equal(a.rentWeeks, 0);
  assert.ok(a.notices.some((line) => /Rent day/.test(line)));
  enter(room, "a", KEYNEST);
  fold(room, { a: [act(room, KEYNEST, MOVE, 1)] });
  assert.match(a.msg, /already live/);
});

test("a meal out covers Monday, so the groceries keep", () => {
  const room = started();
  const a = room.players.a!;
  a.durables.fridge = { n: 1, paid: 876, cheap: false };
  a.groceries = 3;
  a.meal = 1;
  nextWeek(room);
  assert.equal(a.groceries, 3);
});

test("more than a week of groceries needs a fridge: refused with a reason, not sold to spoil", () => {
  const room = started();
  enter(room, "a", FRESHCO);
  const a = room.players.a!;
  const twoWeeks = ITEMS.findIndex(
    (item) => item.kind === "groceries" && item.weeks === 2,
  );
  const cash = a.cash;
  fold(room, { a: [act(room, FRESHCO, BUY, twoWeeks)] });
  assert.equal(a.cash, cash);
  assert.equal(a.groceries, 0);
  assert.match(a.msg, /needs a fridge/);
  a.durables.fridge = { n: 1, paid: 876, cheap: false };
  fold(room, { a: [act(room, FRESHCO, BUY, twoWeeks)] });
  assert.equal(a.groceries, 2);
});
