import test from "node:test";
import assert from "node:assert/strict";
import {
  EXTEND,
  MOVE,
  PAY_ARREARS,
  PAY_RENT,
  RELAX,
} from "../src/game/action-ids.js";
import { KEYNEST, NEOBANK, ROOMSHARE, TOWER } from "../src/game/data/places.js";
import { rentPrice } from "../src/game/economy.js";
import { EXTENDED, TRIED_EXTENSION } from "../src/game/state.js";
import { started } from "./fixtures/lane.js";
import { standIn, doing, refused, unchanged } from "./fixtures/actions.js";

test("rent: pay ahead up to a cap, the first payment after rent day covers the rest of the period", () => {
  const room = started();
  const a = standIn(room, "a", KEYNEST);
  a.cash = 5000;
  doing(room, "a", KEYNEST, PAY_RENT);
  assert.equal(a.rentWeeks, 7);
  assert.equal(a.msg, "Rent paid: 7 weeks covered.");
  doing(room, "a", KEYNEST, PAY_RENT);
  assert.equal(a.rentWeeks, 11);
  refused(a, /won't take more/, () => doing(room, "a", KEYNEST, PAY_RENT));

  const b = standIn(room, "b", KEYNEST);
  b.rentWeeks = 0;
  room.week = 2;
  b.cash = 10;
  doing(room, "b", KEYNEST, PAY_RENT);
  assert.equal(b.msg, `You need $${b.rent}. You have $10.`);
  b.cash = 1000;
  doing(room, "b", KEYNEST, PAY_RENT);
  assert.equal(b.rentWeeks, 2, "week 2 of the period: two weeks left");
  standIn(room, "b", NEOBANK);
  unchanged(b, () => doing(room, "b", NEOBANK, PAY_RENT));
});

test("an extension is asked once a week, granted with falling odds, and never after a garnishment", () => {
  const room = started();
  const a = standIn(room, "a", KEYNEST);
  refused(a, /Nothing to extend/, () => doing(room, "a", KEYNEST, EXTEND));
  a.rentWeeks = 0;
  doing(room, "a", KEYNEST, EXTEND);
  assert.equal(a.msg, "Fine. One more week. Don't make it a habit.");
  assert.equal(a.rentExt, 1);
  assert.ok(a.flags & EXTENDED);
  assert.ok(a.flags & TRIED_EXTENSION);
  assert.equal(a.happiness, 1);
  refused(a, /already asked/, () => doing(room, "a", KEYNEST, EXTEND));

  // The odds below take hundreds of folds: keep the week from timing out under them.
  room.phaseEnd = Number.MAX_SAFE_INTEGER;
  a.flags = 0;
  a.rentExt = -1;
  doing(room, "a", KEYNEST, EXTEND);
  assert.equal(a.msg, "No extension. The landlord has spoken.");
  assert.equal(a.happiness, 0);

  // Each extension already granted makes the next less likely: 12, 9, 6 and 3 in 12.
  const granted = [0, 1, 2, 3].map((extensions) => {
    let yes = 0;
    for (let seed = 0; seed < 600; seed++) {
      a.flags = 0;
      a.rentExt = extensions;
      room.rng = seed * 7919;
      doing(room, "a", KEYNEST, EXTEND);
      if (a.rentExt > extensions) yes++;
    }
    return yes / 600;
  });
  assert.equal(granted[0], 1);
  for (const [index, expected] of [0.75, 0.5, 0.25].entries())
    assert.ok(
      Math.abs(granted[index + 1]! - expected) < 0.08,
      `${index + 1} extensions: ${granted[index + 1]}`,
    );
});

test("arrears are cleared in one payment; moving home signs a 12-week lease, and breaking it costs a month", () => {
  const room = started();
  const a = standIn(room, "a", KEYNEST);
  unchanged(a, () => doing(room, "a", KEYNEST, PAY_ARREARS));
  a.rentOwed = 300;
  doing(room, "a", KEYNEST, PAY_ARREARS);
  assert.equal(a.msg, "You need $300. You have $200.");
  a.cash = 5000;
  doing(room, "a", KEYNEST, PAY_ARREARS);
  assert.equal(a.rentOwed, 0);
  assert.equal(a.cash, 4700);
  assert.equal(a.msg, "Arrears cleared. KeyNest smiles (briefly).");

  refused(a, /already live/, () => doing(room, "a", KEYNEST, MOVE, 0));
  unchanged(a, () => doing(room, "a", KEYNEST, MOVE, 2));
  const tower = rentPrice(room.economy, 1);
  doing(room, "a", KEYNEST, MOVE, 1);
  assert.equal(
    a.msg,
    `Moved to The Tower: $${tower} per 4 weeks, locked 12 weeks. 7 weeks covered.`,
  );
  // Week 1: the 4 weeks paid for, then on to the week-8 rent day.
  assert.deepEqual(
    [a.home, a.rent, a.rentWeeks, a.leaseEnd, a.cash],
    [1, tower, 7, room.week + 12, 4700 - tower],
  );
  const roomshare = rentPrice(room.economy, 0);
  doing(room, "a", KEYNEST, MOVE, 0);
  assert.equal(
    a.msg,
    `Moved to Roomshare: $${roomshare} per 4 weeks, locked 12 weeks, $${tower} lease break fee. 7 weeks covered.`,
  );
  assert.equal(a.cash, 4700 - tower - roomshare - tower);
  a.cash = 0;
  doing(room, "a", KEYNEST, MOVE, 1);
  assert.equal(a.home, 0);
  assert.ok(a.msgBad);
});

test("you relax only at your own home", () => {
  const room = started();
  const a = standIn(room, "a", TOWER);
  unchanged(a, () => doing(room, "a", TOWER, RELAX));
  a.home = 1;
  doing(room, "a", TOWER, RELAX);
  assert.equal(a.relax, 28);
  assert.equal(a.msg, "Feet up. Rest +3.");
  doing(room, "a", TOWER, RELAX);
  assert.equal(a.happiness, 2, "the relax happiness is once a week");
  standIn(room, "a", ROOMSHARE);
  unchanged(a, () => doing(room, "a", ROOMSHARE, RELAX));
});
