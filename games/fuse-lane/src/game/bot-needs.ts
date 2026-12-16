import { DURABLES, ITEMS } from "./data/items.js";
import { creditLeft } from "./credit.js";
import { COURSES } from "./data/jobs.js";
import {
  COLLEGE,
  FRESHCO,
  KEYNEST,
  MEGAMART,
  MONO,
  NEOBANK,
  RESALE,
} from "./data/places.js";
import {
  BUY,
  CLASS,
  ENROLL,
  EXTEND,
  HOURS,
  PAY_ARREARS,
  PAY_RENT,
  WITHDRAW,
  BORROW,
  BUY_USED,
} from "./actions.js";
import { enrollFee } from "./economy.js";
import { TRIED_EXTENSION, education, fed, hasDegree, owns } from "./state.js";
import { type BotMove, type WeekPlan, itemAt } from "./bot-plan.js";

function coverRent({ player, cash, go }: WeekPlan): BotMove | undefined {
  const missing = player.rent - cash;
  if (missing <= 0) return go(KEYNEST, PAY_RENT);
  if (player.bank >= missing) return go(NEOBANK, WITHDRAW, missing);
  const credit = creditLeft(player);
  if (credit >= missing)
    return go(
      NEOBANK,
      BORROW,
      Math.min(credit, Math.ceil(missing / 100) * 100),
    );
  if ((player.flags & TRIED_EXTENSION) === 0 && player.rentExt >= 0)
    return go(KEYNEST, EXTEND);
}

export function payRent(plan: WeekPlan): BotMove | undefined {
  const { player, cash, go } = plan;
  if (player.rentWeeks === 0) {
    const rent = coverRent(plan);
    if (rent) return rent;
  }
  if (player.rentOwed > 0 && cash > player.rentOwed + 300)
    return go(KEYNEST, PAY_ARREARS);
}

export function buyFridge({
  room,
  player,
  cash,
  go,
}: WeekPlan): BotMove | undefined {
  // 2b. A second-hand fridge, if Second Life has one: groceries keep, and they are cheaper than burgers.
  if (owns(player, "fridge")) return;
  const slot = room.shelf.findIndex(
    (offer) => DURABLES[offer.item] === "fridge",
  );
  if (slot >= 0 && cash >= room.shelf[slot]!.price + 250)
    return go(RESALE, BUY_USED, slot, room.shelf[slot]!.item);
}

function buyGroceries({
  player,
  cash,
  price,
  go,
}: WeekPlan): BotMove | undefined {
  if (!owns(player, "fridge")) return;
  const weeks = cash < 200 ? 1 : cash < 400 ? 2 : 4;
  const item = itemAt(FRESHCO, (index) => ITEMS[index]!.weeks === weeks);
  if (cash >= price(item)) return go(FRESHCO, BUY, item);
}
export function buyFood(plan: WeekPlan): BotMove | undefined {
  const { player, cash, price, go } = plan;
  if (fed(player)) return;
  const groceries = buyGroceries(plan);
  if (groceries) return groceries;
  const burger = itemAt(MONO, (index) => ITEMS[index]!.kind === "meal");
  if (cash >= price(burger)) return go(MONO, BUY, burger);
  if (player.bank > 60)
    return go(NEOBANK, WITHDRAW, Math.min(player.bank, 100));
}

/** Courses in the order a bot studies them: the ones that open the most jobs first. */
const STUDY_ORDER = [4, 0, 5, 2, 3, 1, 6, 7, 8, 9, 10];
function enroll({
  player,
  cash,
  economy,
  style,
  go,
}: WeekPlan): BotMove | undefined {
  const next = STUDY_ORDER.find(
    (course) =>
      player.courses[course]! < 0 &&
      (COURSES[course]!.prereq < 0 ||
        hasDegree(player, COURSES[course]!.prereq)),
  );
  if (next === undefined) return;
  const fee = enrollFee(economy, next);
  if (cash > fee + 150) return go(COLLEGE, ENROLL, next, 0, HOURS.class);
  // Spend savings before borrowing.
  if (player.bank >= fee + 151 - cash)
    return go(NEOBANK, WITHDRAW, fee + 151 - cash);
  if (style.borrow && player.job >= 0 && creditLeft(player) >= fee + 100)
    return go(NEOBANK, BORROW, fee + 100);
}

export function study(plan: WeekPlan): BotMove | undefined {
  const { player, goals, classes, go, cash, price } = plan;
  if (education(player) >= goals[2] || player.weekClasses >= classes) return;
  const active = player.courses.findIndex(
    (lessons) => lessons >= 0 && lessons < 10,
  );
  const move =
    active >= 0 ? go(COLLEGE, CLASS, active, 0, HOURS.class) : enroll(plan);
  if (move) return move;
  const books = itemAt(MEGAMART, (index) => ITEMS[index]!.durable === "books");
  if (
    !owns(player, "books") &&
    player.durables.books === undefined &&
    cash > price(books) + 400
  )
    return go(MEGAMART, BUY, books);
}
