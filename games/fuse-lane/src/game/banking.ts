import { borrow, repay } from "./credit.js";
import { NEOBANK } from "./data/places.js";
import { applyTrade, buyCost, fill, sellValue } from "./economy.js";
import { say, spendHours } from "./state.js";
import { HOURS, DEPOSIT, TRADE_BUY } from "./action-ids.js";
import { type Activity } from "./activity.js";

export function transfer({ player, place, action, a }: Activity): void {
  if (place !== NEOBANK || !Number.isSafeInteger(a) || a <= 0) return;
  const deposit = action === DEPOSIT;
  if ((deposit ? player.cash : player.bank) < a)
    return say(player, "Not enough money for that.", true);
  player.cash += deposit ? -a : a;
  player.bank += deposit ? a : -a;
  return say(player, deposit ? `Saved $${a}.` : `Withdrew $${a}.`);
}

export function takeLoan({ room, player, place, a }: Activity): void {
  if (place !== NEOBANK || !Number.isSafeInteger(a) || a <= 0) return;
  const before = player.loan;
  borrow(room, player, a);
  if (player.loan > before) spendHours(player, HOURS.trade);
}

export function payLoan({ player, place, a }: Activity): void {
  if (place !== NEOBANK || !Number.isSafeInteger(a)) return;
  return repay(player, a);
}

export function trade({ room, player, place, action, a, b }: Activity): void {
  const economy = room.economy;
  if (
    place !== NEOBANK ||
    a < 0 ||
    a >= player.holdings.length ||
    !Number.isSafeInteger(b) ||
    b <= 0
  )
    return;
  // The order fills along its own impact (`fill`), and the spread on top of that is Neobank's revenue.
  if (action === TRADE_BUY) {
    const cost = buyCost(economy, a, b);
    if (player.cash < cost) return say(player, `That costs $${cost}.`, true);
    player.cash -= cost;
    player.holdings[a]! += b;
    economy.companies[1]!.spend += Math.max(
      0,
      cost - Math.floor(fill(economy, a, b, true).value),
    );
    applyTrade(economy, a, b, true);
    spendHours(player, HOURS.trade);
    return say(player, `Bought ${b} for $${cost}.`);
  }
  if (player.holdings[a]! < b)
    return say(player, "You don't hold that many.", true);
  const value = sellValue(economy, a, b);
  player.holdings[a]! -= b;
  player.cash += value;
  economy.companies[1]!.spend += Math.max(
    0,
    Math.floor(fill(economy, a, b, false).value) - value,
  );
  applyTrade(economy, a, b, false);
  spendHours(player, HOURS.trade);
  return say(player, `Sold ${b} for $${value}.`);
}
