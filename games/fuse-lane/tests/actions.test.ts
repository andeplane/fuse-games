import test from "node:test";
import assert from "node:assert/strict";
import {
  BUY,
  CLASS,
  DEPOSIT,
  ENROLL,
  TRADE_BUY,
  TRADE_SELL,
  WITHDRAW,
} from "../src/game/action-ids.js";
import { sleep } from "../src/game/actions.js";
import { UNITS_PER_HOUR, WEEK_UNITS } from "../src/game/basics.js";
import { ITEMS } from "../src/game/data/items.js";
import {
  COLLEGE,
  FRESHCO,
  GADGET,
  JOBHUB,
  MEGAMART,
  MONO,
  NEOBANK,
  PLACES,
  THREADS,
} from "../src/game/data/places.js";
import { buyCost, enrollFee, shelfPrice } from "../src/game/economy.js";
import { doorOf, nextStep } from "../src/game/streets.js";
import { fold, started, walk } from "./fixtures/lane.js";
import { standIn, doing, refused, unchanged } from "./fixtures/actions.js";

/** Item indices, by name, so a reordering of the shop data fails loudly here. */
const item = (name: string): number => {
  const index = ITEMS.findIndex((entry) => entry.name === name);
  assert.ok(index >= 0, name);
  return index;
};

test("a purchase you cannot afford names the price, and nothing changes hands", () => {
  const room = started();
  const a = standIn(room, "a", FRESHCO);
  a.cash = 10;
  const spend = [...room.economy.spend];
  const groceries = item("Groceries · 1 week");
  const price = shelfPrice(room.economy, ITEMS[groceries]!);
  doing(room, "a", FRESHCO, BUY, groceries);
  assert.equal(a.msg, `You need $${price}. You have $10.`);
  assert.ok(a.msgBad);
  assert.equal(a.cash, 10);
  assert.equal(a.groceries, 0);
  assert.deepEqual(room.economy.spend, spend);
});

test("food: groceries stack with a happiness once a week, a meal feeds Monday without stacking, a shake is a treat", () => {
  const room = started();
  const a = standIn(room, "a", FRESHCO);
  a.cash = 1000;
  const groceries = item("Groceries · 1 week");
  doing(room, "a", FRESHCO, BUY, groceries);
  doing(room, "a", FRESHCO, BUY, groceries);
  assert.equal(a.groceries, 2);
  assert.equal(a.happiness, 1, "the grocery happiness is once a week");
  assert.equal(
    a.msg,
    `Groceries · 1 week: -$${shelfPrice(room.economy, ITEMS[groceries]!)}.`,
  );
  assert.equal(
    room.economy.companies[2]!.spend,
    2 * shelfPrice(room.economy, ITEMS[groceries]!),
    "FreshCo books the sale",
  );

  standIn(room, "a", MONO);
  const burger = item("Mono Burger"),
    double = item("Double Mono"),
    shake = item("Thick shake");
  doing(room, "a", MONO, BUY, burger);
  assert.equal(a.meal, 1);
  assert.equal(a.happiness, 1, "a plain burger is no treat");
  doing(room, "a", MONO, BUY, double);
  doing(room, "a", MONO, BUY, double);
  assert.equal(a.meal, 1, "a second meal does not stack");
  assert.equal(a.happiness, 2, "the meal happiness is once a week");
  doing(room, "a", MONO, BUY, shake);
  assert.match(a.msg, /^Thick shake: -\$\d+, \+1 happiness\.$/);
  doing(room, "a", MONO, BUY, shake);
  assert.match(a.msg, /^Thick shake: -\$\d+\.$/);
  assert.equal(a.happiness, 3);
  assert.equal(a.msgBad, false);
});

test("clothes add weeks every time; a durable is owned once, its first-owner happiness once; a joke costs happiness", () => {
  const room = started();
  const a = standIn(room, "a", THREADS);
  a.cash = 5000;
  const suit = item("Business suit");
  doing(room, "a", THREADS, BUY, suit);
  doing(room, "a", THREADS, BUY, suit);
  assert.deepEqual(a.clothes, [6, 0, 26]);
  assert.equal(a.happiness, 4, "clothes cheer you up every time");

  standIn(room, "a", GADGET);
  const tv = item("Smart TV");
  doing(room, "a", GADGET, BUY, tv);
  assert.deepEqual(a.durables.tv, {
    n: 1,
    paid: shelfPrice(room.economy, ITEMS[tv]!),
    cheap: false,
  });
  assert.equal(a.happiness, 6);
  doing(room, "a", GADGET, BUY, tv);
  assert.equal(a.msg, "You already own one.");
  assert.ok(a.msgBad);
  // Stolen: a replacement from the discount store is cheap, and no first-owner bonus.
  a.durables.tv!.n = 0;
  standIn(room, "a", MEGAMART);
  doing(room, "a", MEGAMART, BUY, item("Smart TV (budget)"));
  assert.equal(a.durables.tv!.cheap, true);
  assert.equal(a.durables.tv!.n, 1);
  assert.equal(a.happiness, 6);

  const nft = item("Sandwich NFT");
  doing(room, "a", MEGAMART, BUY, nft);
  assert.match(a.msg, /^Sandwich NFT: -\$\d+, -1 happiness\. Regret\.$/);
  assert.ok(a.msgBad);
  assert.equal(a.happiness, 5);
  // An item from another shop, or none at all, is not sold here.
  unchanged(a, () => doing(room, "a", MEGAMART, BUY, tv));
  unchanged(a, () => doing(room, "a", MEGAMART, BUY, ITEMS.length));
});

test("study: enrolling needs the fee and an open course, a class needs enrolment, and books and a laptop cut lessons", () => {
  const room = started();
  const a = standIn(room, "a", COLLEGE);
  a.cash = 10;
  doing(room, "a", COLLEGE, ENROLL, 0);
  assert.equal(a.msg, `You need $${enrollFee(room.economy, 0)}. You have $10.`);
  assert.equal(a.courses[0], -1);
  doing(room, "a", COLLEGE, CLASS, 0);
  assert.equal(a.msg, "Enroll first.");
  a.cash = 1000;
  doing(room, "a", COLLEGE, ENROLL, 0);
  assert.equal(a.msg, "Enrolled in Trade Cert.");
  refused(a, /already enrolled/, () => doing(room, "a", COLLEGE, ENROLL, 0));
  unchanged(a, () => doing(room, "a", COLLEGE, ENROLL, 99));
  unchanged(a, () => doing(room, "a", COLLEGE, CLASS, 99));

  doing(room, "a", COLLEGE, CLASS, 0);
  assert.equal(a.msg, "Class done. 9 to go.");
  a.durables.books = { n: 1, paid: 160, cheap: false };
  a.durables.laptop = { n: 1, paid: 1599, cheap: false };
  a.courses[0] = 7;
  a.time = 0;
  doing(room, "a", COLLEGE, CLASS, 0);
  assert.equal(a.msg, "Graduated: Trade Cert! Hat toss.");
  assert.equal(a.courses[0], 10, "eight lessons with books and a laptop");
  assert.equal(a.happiness, 5);
  refused(a, /already hold/, () => doing(room, "a", COLLEGE, CLASS, 0));
  standIn(room, "a", JOBHUB);
  unchanged(a, () => doing(room, "a", JOBHUB, ENROLL, 4));
});

test("Neobank: savings move both ways within what you have; an order needs the cash or the holding", () => {
  const room = started();
  const a = standIn(room, "a", NEOBANK);
  doing(room, "a", NEOBANK, DEPOSIT, 150);
  assert.deepEqual([a.cash, a.bank, a.msg], [50, 150, "Saved $150."]);
  doing(room, "a", NEOBANK, WITHDRAW, 100);
  assert.deepEqual([a.cash, a.bank, a.msg], [150, 50, "Withdrew $100."]);
  doing(room, "a", NEOBANK, DEPOSIT, 151);
  assert.equal(a.msg, "Not enough money for that.");
  doing(room, "a", NEOBANK, WITHDRAW, 51);
  assert.equal(a.msg, "Not enough money for that.");
  assert.deepEqual([a.cash, a.bank], [150, 50]);
  unchanged(a, () => doing(room, "a", NEOBANK, DEPOSIT, 0));

  const cost = buyCost(room.economy, 0, 100);
  doing(room, "a", NEOBANK, TRADE_BUY, 0, 100);
  assert.equal(a.msg, `That costs $${cost}.`);
  doing(room, "a", NEOBANK, TRADE_SELL, 0, 1);
  assert.equal(a.msg, "You don't hold that many.");
  unchanged(a, () => doing(room, "a", NEOBANK, TRADE_BUY, 99, 1));
  unchanged(a, () => doing(room, "a", NEOBANK, TRADE_BUY, 0, 0));
  standIn(room, "a", JOBHUB);
  unchanged(a, () => doing(room, "a", JOBHUB, DEPOSIT, 10));
});

test("walking: a place off the map goes nowhere, and a walk that ends on the week's last unit stays outside", () => {
  const room = started();
  const a = room.players.a!;
  const pos = a.pos;
  fold(room, { a: [walk(room, PLACES.length)] });
  assert.deepEqual([a.pos, a.dest, a.time], [pos, -1, 0]);

  // One step from the Job Hub's door with one unit of the week left.
  const door = doorOf(JOBHUB);
  const before = room.players.b!;
  let from = before.pos;
  while (nextStep(from, JOBHUB) !== door) from = nextStep(from, JOBHUB);
  before.pos = from;
  before.time = WEEK_UNITS - 1;
  fold(room, { b: [walk(room, JOBHUB)] });
  assert.equal(before.pos, door);
  assert.equal(before.time, WEEK_UNITS);
  assert.equal(before.inside, -1, "no hours left to go in");
  assert.equal(before.dest, -1);
  assert.ok(before.done);
});

test("sleep: no spare six hours, no rest", () => {
  const room = started();
  const a = room.players.a!;
  a.time = WEEK_UNITS - 5 * UNITS_PER_HOUR;
  assert.equal(sleep(a), 0);
  assert.equal(a.relax, 25);
  assert.equal(a.happiness, 0);
});
