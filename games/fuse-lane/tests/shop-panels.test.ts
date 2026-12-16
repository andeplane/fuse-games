import test from "node:test";
import assert from "node:assert/strict";
import { JOIN, PRESENCE } from "fuse-netcode";
import {
  APPLY,
  BORROW,
  BUY,
  CLASS,
  DEPOSIT,
  ENROLL,
  EXTEND,
  MOVE,
  PAY_ARREARS,
  PAY_RENT,
  RELAX,
  TRADE_SELL,
  WITHDRAW,
} from "../src/game/action-ids.js";
import { ITEMS } from "../src/game/data/items.js";
import { JOBS } from "../src/game/data/jobs.js";
import {
  COLLEGE,
  FRESHCO,
  GADGET,
  GIGAFACTORY,
  JOBHUB,
  KEYNEST,
  MEGAMART,
  MONO,
  NEOBANK,
  RESALE,
  ROOMSHARE,
  THREADS,
  TOWER,
} from "../src/game/data/places.js";
import {
  enrollFee,
  marketWage,
  rentPrice,
  shelfPrice,
} from "../src/game/economy.js";
import { fuseLaneView } from "../src/game/game.js";
import { type FuseLaneRoom } from "../src/game/room.js";
import { ACT, createRoom } from "../src/game/rules.js";
import { TRIED_EXTENSION, type PlayerState } from "../src/game/state.js";
import { doorOf } from "../src/game/streets.js";
import {
  panelFor,
  present,
  sparkline,
  type Card,
  type PanelModel,
} from "../src/app/presenter.js";
import { FAST, fold, started } from "./fixtures/lane.js";
import { ADA, COOK } from "./fixtures/presenter.js";

/** Ada inside `place` in a running week, with `tweak` applied, and the panel she sees. */
function panelAt(
  room: FuseLaneRoom,
  place: number,
  tweak: (player: PlayerState) => void = () => {},
): PanelModel {
  const a = room.players.a!;
  a.pos = doorOf(place);
  a.inside = place;
  tweak(a);
  const panel = present(fuseLaneView(room), ADA).panel;
  assert.ok(panel, `a panel at ${place}`);
  return panel;
}

const cards = (panel: PanelModel): Card[] =>
  panel.sections.flatMap((section) => section.cards);

const card = (panel: PanelModel, key: string): Card => {
  const found = cards(panel).find((entry) => entry.key === key);
  assert.ok(found, key);
  return found;
};

const itemIndex = (name: string) =>
  ITEMS.findIndex((entry) => entry.name === name);

test("shops: their own goods with price and effect; owned goods and empty pockets disabled; scratch cards five a week", () => {
  const room = started();
  const fresh = panelAt(room, FRESHCO, (a) => (a.cash = 60));
  assert.equal(fresh.name, "FreshCo");
  assert.equal(fresh.keeper, "keeper-freshco");
  assert.match(fresh.greeting, /\w/);
  const one = card(fresh, "buy-0");
  assert.equal(one.detail, "1 week of food · +1 ☺");
  assert.deepEqual(one.entry, [ACT, 1, FRESHCO, BUY, 0, 0]);
  assert.ok(one.enabled);
  const four = card(fresh, `buy-${itemIndex("Groceries · 4 weeks")}`);
  assert.equal(four.enabled, false);
  assert.equal(four.note, "Needs a fridge", "no fridge: it would only spoil");
  assert.deepEqual(
    [card(fresh, "lottery").enabled, card(fresh, "lottery").note],
    [true, "0 of 5 this week"],
  );

  const gadget = panelAt(room, GADGET, (a) => {
    a.cash = 5000;
    a.durables.tv = { n: 1, paid: 525, cheap: false };
    a.durables.fridge = { n: 0, paid: 876, cheap: false }; // stolen
  });
  const tv = card(gadget, `buy-${itemIndex("Smart TV")}`);
  assert.deepEqual([tv.enabled, tv.note], [false, "Owned"]);
  const fridge = card(gadget, `buy-${itemIndex("Smart fridge")}`);
  assert.equal(
    fridge.detail,
    "Stores 6 weeks of groceries",
    "no first-owner bonus twice",
  );
  assert.ok(fridge.enabled);
  assert.equal(
    fridge.price,
    `$${shelfPrice(room.economy, ITEMS[itemIndex("Smart fridge")]!).toLocaleString("en-US")}`,
  );
  const mega = panelAt(room, MEGAMART);
  assert.equal(
    card(mega, `buy-${itemIndex("Glitter phone case")}`).detail,
    "Why though · -1 ☺",
  );
  assert.equal(panelAt(room, THREADS).sections[0]!.title, "For sale");
  assert.equal(
    panelAt(room, MONO).sections[0]!.cards.length,
    4,
    "two meals, a shake and a karaoke night",
  );
});

test("your workplace offers a shift at your wage, and only in the right clothes", () => {
  const room = started();
  const working = (a: PlayerState) => {
    a.job = COOK;
    a.wage = 4.5;
  };
  const mono = panelAt(room, MONO, working);
  assert.equal(mono.sections[0]!.title, "Your job");
  const shift = card(mono, "work");
  assert.equal(shift.title, "Work a shift · Line Cook");
  assert.equal(shift.detail, "Paid 8h at $4.50/h. Dependability +1");
  assert.equal(shift.price, "+$36");
  assert.equal(shift.hours, "6h");
  assert.ok(shift.enabled);
  const bare = panelAt(room, MONO, (a) => (a.clothes = [0, 0, 0]));
  assert.deepEqual(
    [card(bare, "work").enabled, card(bare, "work").note],
    [false, "Needs casual clothes"],
  );
  assert.ok(
    !cards(panelAt(room, FRESHCO)).some((entry) => entry.key === "work"),
    "no shift at someone else's shop",
  );
});

test("the Job Hub: gig work and every posting; with a job also a raise when the market pays more, and quitting", () => {
  const room = started();
  const idle = panelAt(room, JOBHUB);
  assert.deepEqual(
    idle.sections.map((section) => [section.title, section.cards.length]),
    [
      ["You", 1],
      ["Postings", JOBS.length],
    ],
  );
  assert.equal(idle.sections[0]!.info, "Unemployed");
  assert.equal(card(idle, "gig").entry![3], 5);

  const hired = panelAt(room, JOBHUB, (a) => {
    a.job = COOK;
    a.wage = 100;
  });
  assert.equal(hired.sections[0]!.info, "Line Cook at Mono Burger, $100.00/h");
  const raise = card(hired, "raise");
  assert.deepEqual(
    [raise.enabled, raise.note],
    [false, "You're already above market"],
  );
  assert.equal(card(hired, "quit").detail, "Line Cook at Mono Burger");
  const underpaid = panelAt(room, JOBHUB, (a) => (a.wage = 1));
  assert.ok(card(underpaid, "raise").enabled);
  assert.match(
    card(underpaid, "raise").detail,
    new RegExp(
      `market pays \\$${marketWage(room.economy, JOBS[COOK]!).toFixed(2)}/h`,
    ),
  );

  // Each posting says why you can or cannot apply.
  room.players.b!.job = 0;
  room.economy.companies[2]!.health = -1; // FreshCo freezes hiring
  const why = panelAt(room, JOBHUB, (a) => (a.failed = [37]));
  const note = (index: number) => card(why, `job-${index}`).note;
  assert.equal(note(COOK), "Your job");
  assert.equal(note(0), "Held by Bo");
  assert.equal(note(30), "Hiring freeze");
  assert.equal(note(37), "No openings this week");
  assert.equal(
    note(15),
    "Missing a degree, work history, experience, the right clothes",
  );
  const postings = why.sections[1]!.cards;
  assert.ok(
    postings.findIndex((entry) => entry.key === "job-15") >
      postings.findIndex((entry) => entry.key === "job-37"),
    "what you qualify for comes first",
  );
  assert.deepEqual(card(why, "job-37").entry, [ACT, 1, JOBHUB, APPLY, 37, 0]);
});

test("City College: degrees earned, courses under way first, then what you can enroll in, locked ones and the fee", () => {
  const room = started();
  const college = panelAt(room, COLLEGE, (a) => {
    a.courses[0] = 10;
    a.courses[4] = 3;
    a.cash = 500;
  });
  const fee = enrollFee(room.economy, 1);
  assert.deepEqual(
    [card(college, "course-0").detail, card(college, "course-0").note],
    ["Graduated", "Degree earned"],
  );
  const attend = card(college, "course-4");
  assert.equal(attend.title, "Attend Community College");
  assert.equal(attend.detail, "Lesson 4 of 10");
  assert.deepEqual(attend.entry, [ACT, 1, COLLEGE, CLASS, 4, 0]);
  const iot = card(college, "course-1");
  assert.equal(iot.title, "Enroll: IoT Technician");
  assert.equal(iot.detail, "10 lessons to a degree");
  assert.equal(iot.price, `$${fee}`);
  assert.deepEqual(iot.entry, [ACT, 1, COLLEGE, ENROLL, 1, 0]);
  const engineering = card(college, "course-3");
  assert.deepEqual(
    [engineering.detail, engineering.note, engineering.enabled],
    ["Needs Pre-Engineering", "Locked", false],
  );
  assert.equal(college.sections[0]!.cards[0]!.key, "course-4", "classes first");
  const broke = panelAt(room, COLLEGE, (a) => {
    a.cash = 0;
    a.durables.books = { n: 1, paid: 160, cheap: false };
  });
  assert.equal(card(broke, "course-1").note, "Not enough cash");
  assert.equal(
    card(broke, "course-4").detail,
    "Lesson 4 of 9",
    "books cut a lesson",
  );
});

test("KeyNest: rent ahead, more time, arrears and a move, each saying why not", () => {
  const room = started();
  const lease = panelAt(room, KEYNEST, (a) => (a.cash = 400));
  assert.equal(
    lease.sections[0]!.info,
    "Rent $325 per 4 weeks · 3 weeks paid. Base rents $325 / $475",
  );
  const rent = card(lease, "pay-rent");
  assert.equal(rent.detail, "4 more weeks at Roomshare");
  assert.ok(rent.enabled);
  assert.deepEqual(rent.entry, [ACT, 1, KEYNEST, PAY_RENT, 0, 0]);
  assert.ok(!cards(lease).some((entry) => entry.key === "extend"));
  assert.ok(!cards(lease).some((entry) => entry.key === "arrears"));
  const tower = card(lease, "move-1");
  const price = rentPrice(room.economy, 1);
  assert.equal(tower.title, "Move to The Tower");
  assert.equal(
    tower.detail,
    `$${price} per 4 weeks, locked for 12. Doorman, no break-ins`,
  );
  assert.deepEqual(tower.entry, [ACT, 1, KEYNEST, MOVE, 1, 0]);
  assert.deepEqual([tower.enabled, tower.note], [false, "Not enough cash"]);

  const ahead = panelAt(room, KEYNEST, (a) => (a.rentWeeks = 9));
  assert.deepEqual(
    [card(ahead, "pay-rent").enabled, card(ahead, "pay-rent").note],
    [false, "Paid far enough ahead"],
  );
  const due = panelAt(room, KEYNEST, (a) => {
    a.rentWeeks = 0;
    a.cash = 100;
    a.rentOwed = 120;
  });
  assert.equal(card(due, "pay-rent").detail, "3 more weeks at Roomshare");
  assert.equal(card(due, "pay-rent").note, "Not enough cash");
  assert.deepEqual(
    [card(due, "extend").detail, card(due, "extend").enabled],
    ["Always granted", true],
  );
  assert.deepEqual(card(due, "extend").entry, [ACT, 1, KEYNEST, EXTEND, 0, 0]);
  const arrears = card(due, "arrears");
  assert.deepEqual(
    [arrears.price, arrears.enabled, arrears.note],
    ["$120", false, "Not enough cash"],
  );
  assert.deepEqual(arrears.entry, [ACT, 1, KEYNEST, PAY_ARREARS, 0, 0]);
  assert.match(due.sections[0]!.info!, / · \$120 owed\./);
  for (const [rentExt, flags, detail, note] of [
    [2, 0, "50% odds", ""],
    [5, 0, "25% odds", ""],
    [-1, 0, "Always granted", "Not after a garnishment"],
    [1, TRIED_EXTENSION, "75% odds", "Asked this week"],
  ] as const) {
    const extend = card(
      panelAt(room, KEYNEST, (a) => Object.assign(a, { rentExt, flags })),
      "extend",
    );
    assert.deepEqual([extend.detail, extend.note], [detail, note]);
  }

  const moved = panelAt(room, KEYNEST, (a) => {
    Object.assign(a, {
      home: 1,
      leaseEnd: 13,
      rent: 475,
      cash: 5000,
      flags: 0,
    });
  });
  const back = card(moved, "move-0");
  const roomshare = rentPrice(room.economy, 0);
  assert.equal(
    back.detail,
    `$${roomshare} per 4 weeks, locked for 12. Break-ins happen. Lease break fee $475`,
  );
  assert.equal(back.price, `$${roomshare + 475}`);
  assert.ok(back.enabled);
  assert.match(card(moved, "pay-rent").detail, /at The Tower$/);
});

test("Neobank: deposits and withdrawals in steps up to all you have, and every market", () => {
  const room = started();
  room.economy.policyRate = 1.55;
  const bank = panelAt(room, NEOBANK, (a) => {
    a.cash = 750;
    a.bank = 100;
    a.holdings[9] = 4;
  });
  const keys = bank.sections[0]!.cards.map((entry) => entry.key);
  assert.deepEqual(keys, [
    "deposit-100",
    "deposit-500",
    "deposit-all",
    "withdraw-all",
  ]);
  assert.equal(card(bank, "deposit-all").title, "Deposit all");
  assert.deepEqual(card(bank, "deposit-500").entry, [
    ACT,
    1,
    NEOBANK,
    DEPOSIT,
    500,
    0,
  ]);
  assert.deepEqual(card(bank, "withdraw-all").entry, [
    ACT,
    1,
    NEOBANK,
    WITHDRAW,
    100,
    0,
  ]);
  const loans = bank.sections[1]!;
  assert.equal(loans.title, "Loans");
  assert.deepEqual(
    loans.cards.map((entry) => entry.key),
    ["borrow-max"],
    "a little credit without a job",
  );
  assert.deepEqual(card(bank, "borrow-max").entry, [
    ACT,
    1,
    NEOBANK,
    BORROW,
    200,
    0,
  ]);
  assert.equal(
    bank.sections[0]!.info!,
    "Cash $750 · Savings $100 · 0.55% annual interest · $0 per week at this balance",
  );
  const markets = bank.sections[2]!;
  assert.equal(markets.title, "Markets");
  assert.match(card(bank, "buy-0").detail, /^Gigafactory · \$\d+ a unit/);
  assert.match(
    card(bank, "buy-9").detail,
    /^Index fund · \$\d+ a unit · you hold 4$/,
  );
  assert.match(card(bank, "buy-10").detail, /^Bonds · /);
  assert.match(card(bank, "buy-12").detail, /^Crypto · /);
  const sell = card(bank, "sell-9");
  assert.deepEqual([sell.title, sell.detail], ["Sell all CITY500", "4 units"]);
  assert.deepEqual(sell.entry, [ACT, 1, NEOBANK, TRADE_SELL, 9, 4]);
  assert.match(card(bank, "buy-0").note, /^\d+ units$/);
  const broke = panelAt(room, NEOBANK, (a) => {
    a.cash = 0;
    a.bank = 0;
  });
  assert.deepEqual(
    broke.sections[0]!.cards.map((entry) => entry.key),
    [],
    "nothing to move with empty pockets",
  );
  assert.deepEqual(
    [card(broke, "buy-0").enabled, card(broke, "buy-0").note],
    [false, "Not enough cash"],
  );
});

test("homes, the factory gate and Second Life; no panel on the street, on Monday or after the week", () => {
  const room = started();
  const home = panelAt(room, ROOMSHARE);
  assert.equal(home.sections[0]!.info, "Groceries: 0 weeks · Rest 25/50");
  assert.deepEqual(card(home, "relax").entry, [ACT, 1, ROOMSHARE, RELAX, 0, 0]);
  assert.deepEqual(panelAt(room, TOWER).sections, [
    { title: "Not your place", info: "You don't live here. Yet.", cards: [] },
  ]);
  const gate = panelAt(room, GIGAFACTORY);
  assert.equal(gate.sections[0]!.title, "Jobs at Gigafactory");
  assert.ok(
    gate.sections[0]!.cards.every((entry) =>
      entry.title.endsWith("· Gigafactory"),
    ),
  );
  assert.equal(panelAt(room, RESALE).sections[0]!.title, "Used goods");

  const view = fuseLaneView(room);
  const ada = view.players.find((player) => player.id === "a")!;
  assert.equal(
    panelFor({ ...view, part: "briefing" }, ada, view.players),
    undefined,
  );
  ada.state.done = true;
  assert.equal(panelFor(view, ada, view.players), undefined);
  ada.state.done = false;
  ada.state.inside = -1;
  assert.equal(panelFor(view, ada, view.players), undefined);
});

test("loose ends: withdrawals in steps, a job held by someone who left, a flat chart, an away seat in the lobby", () => {
  const room = started();
  const bank = panelAt(room, NEOBANK, (a) => {
    a.cash = 0;
    a.bank = 750;
  });
  assert.deepEqual(
    bank.sections[0]!.cards.map((entry) => entry.key),
    ["withdraw-100", "withdraw-500", "withdraw-all"],
  );
  assert.equal(card(bank, "withdraw-500").title, "Withdraw $500");
  assert.equal(card(bank, "withdraw-500").price, "+$500");

  const a = room.players.a!;
  a.pos = doorOf(JOBHUB);
  a.inside = JOBHUB;
  const view = fuseLaneView(room);
  view.holders[0] = "gone";
  const hub = present(view, ADA).panel!;
  assert.equal(card(hub, "job-0").note, "Held by someone");

  assert.equal(
    sparkline([100, 100, 100], 300, 60),
    "0.0,60.0 150.0,60.0 300.0,60.0",
  );

  const lobby = createRoom("m0", FAST);
  fold(lobby, {
    a: [
      [JOIN, "a", "Ada", 0, "fox", 1],
      [JOIN, "b", "Bo", 1, "cat", 1],
      [PRESENCE, "b", false, 1],
    ],
  });
  assert.deepEqual(
    present(fuseLaneView(lobby), ADA).lobby.members.map(
      (member) => member.status,
    ),
    ["READY", "AWAY"],
  );
});
