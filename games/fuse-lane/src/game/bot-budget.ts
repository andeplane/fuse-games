import { INDEX_FUND } from "./data/economy.js";
import { FLU, FLU_REST, PICKPOCKETS, POCKET_SAFE } from "./data/events.js";
import { DURABLES, ITEMS, type DurableId } from "./data/items.js";
import {
  FRESHCO,
  GADGET,
  KEYNEST,
  MONO,
  NEOBANK,
  RESALE,
} from "./data/places.js";
import {
  BUY,
  DEPOSIT,
  HOURS,
  MOVE,
  RELAX,
  TRADE_BUY,
  TRADE_SELL,
  BUY_USED,
  REPAY,
  SCRATCH,
} from "./actions.js";
import { buyCost, quote, rentPrice } from "./economy.js";
import { FUN_HAPPY, homePlace, owns } from "./state.js";
import { type BotMove, type WeekPlan, itemAt } from "./bot-plan.js";

const APPLIANCES: readonly DurableId[] = [
  "fridge",
  "stove",
  "tv",
  "airfryer",
  "speakers",
  "freezer",
  "console",
];

export function rest({
  player,
  level,
  economy,
  go,
  goals,
  cash,
}: WeekPlan): BotMove | undefined {
  // 8. Rest and goods, while happiness is short of the goal (more rest in flu week, for a bot that reads the news).
  if (
    player.relax < 17 ||
    (level.climb && economy.event === FLU && player.relax < FLU_REST)
  ) {
    const move = go(homePlace(player.home), RELAX, 0, 0, HOURS.relax);
    if (move) return move;
  }
  if (
    player.happiness < goals[1] &&
    (player.flags & FUN_HAPPY) === 0 &&
    cash > 250
  ) {
    const night = itemAt(MONO, (index) => ITEMS[index]!.kind === "fun");
    const move = go(MONO, BUY, night, 0, ITEMS[night]!.hours ?? 0);
    if (move) return move;
  }
}

export function shop({
  room,
  player,
  level,
  goals,
  cash,
  comfort,
  go,
  price,
}: WeekPlan): BotMove | undefined {
  if (!level.climb || player.happiness >= goals[1] || cash <= comfort) return;
  const slot = room.shelf.findIndex(
    (offer) =>
      player.durables[DURABLES[offer.item]!] === undefined &&
      cash >= offer.price + 400,
  );
  if (slot >= 0) {
    const move = go(RESALE, BUY_USED, slot, room.shelf[slot]!.item);
    if (move) return move;
  }
  const want = APPLIANCES.find(
    (durable) => player.durables[durable] === undefined,
  );
  if (!want) return;
  const item = itemAt(GADGET, (index) => ITEMS[index]!.durable === want);
  if (cash >= price(item) + 400) return go(GADGET, BUY, item);
}

export function upgradeHome({
  room,
  player,
  cash,
  economy,
  go,
}: WeekPlan): BotMove | undefined {
  if (
    player.home === 0 &&
    owns(player, "fridge") &&
    owns(player, "stove") &&
    room.week >= player.leaseEnd &&
    cash > rentPrice(economy, 1) + 900
  ) {
    const move = go(KEYNEST, MOVE, 1);
    if (move) return move;
  }
}

export function manageCash({
  level,
  economy,
  cash,
  go,
  player,
  style,
}: WeekPlan): BotMove | undefined {
  // 9. Bank the cash before pickpockets get it, pay off a loan, a flutter on scratch cards, then save and invest the
  // surplus.
  if (
    level.climb &&
    economy.event === PICKPOCKETS &&
    cash > POCKET_SAFE + 100
  ) {
    const move = go(NEOBANK, DEPOSIT, cash - POCKET_SAFE);
    if (move) return move;
  }
  if (player.loan > 0 && cash > player.loan + 600) {
    const move = go(NEOBANK, REPAY, player.loan);
    if (move) return move;
  }
  if (player.scratched < style.scratch && cash > 300) {
    const move = go(FRESHCO, SCRATCH);
    if (move) return move;
  }
}

export function invest({
  level,
  economy,
  player,
  go,
  cash,
  style,
}: WeekPlan): BotMove | undefined {
  if (
    level.trade &&
    economy.sentiment < -0.3 &&
    player.holdings[INDEX_FUND]! > 0
  ) {
    const move = go(
      NEOBANK,
      TRADE_SELL,
      INDEX_FUND,
      player.holdings[INDEX_FUND]!,
    );
    if (move) return move;
  }
  if (cash <= 1400) return;
  const fund = quote(economy, INDEX_FUND);
  const units = Math.floor(((cash - 900) * style.invest) / fund);
  if (
    level.trade &&
    economy.sentiment > -0.1 &&
    units > 0 &&
    buyCost(economy, INDEX_FUND, units) < cash - 600
  ) {
    const move = go(NEOBANK, TRADE_BUY, INDEX_FUND, units);
    if (move) return move;
  }
  return go(NEOBANK, DEPOSIT, cash - 700);
}
