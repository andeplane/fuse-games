import {
  BORROW,
  DEPOSIT,
  HOURS,
  REPAY,
  TRADE_BUY,
  TRADE_SELL,
  WITHDRAW,
} from "../game/action-ids.js";
import {
  creditLeft,
  creditLine,
  loanPayment,
  loanRate,
} from "../game/credit.js";
import { ASSET_NAMES, COMPANIES } from "../game/data/economy.js";
import {
  buyCost,
  interest,
  quote,
  savingsRate,
  sellValue,
} from "../game/economy.js";
import { type FuseLaneView } from "../game/game.js";
import { type PlayerState } from "../game/state.js";
import { type Card, type Section } from "./screen-model.js";
import {
  actEntry,
  amountOffers,
  card,
  cashRequired,
  pricedOffer,
} from "./offers.js";
import { hours, money, unitsOf } from "./labels.js";

export function bankAccounts(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Section {
  const cash = [
    {
      balance: me.cash,
      action: DEPOSIT,
      verb: "Deposit",
      icon: "ui-bank",
      detail: "Safe from pickpockets, earns interest",
    },
    {
      balance: me.bank,
      action: WITHDRAW,
      verb: "Withdraw",
      icon: "ui-cash",
      detail: "",
    },
  ].flatMap(({ balance, action, verb, icon, detail }) =>
    amountOffers(balance, [100, 500]).map((amount) => {
      const all = amount === balance;
      return card({
        key: `${verb.toLowerCase()}-${all ? "all" : amount}`,
        title: `${verb} ${all ? "all" : money(amount)}`,
        detail,
        price: action === DEPOSIT ? money(amount) : `+${money(amount)}`,
        icon,
        entry: actEntry(view, place, action, amount),
      });
    }),
  );
  return {
    title: "Accounts",
    info: `Cash ${money(me.cash)} · Savings ${money(me.bank)} · ${savingsRate(view.economy).toFixed(2)}% annual interest · ${money(interest(view.economy, me.bank))} per week at this balance`,
    cards: cash,
  };
}

export function bankLoans(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Section {
  const left = creditLeft(me),
    rate = loanRate(view.economy).toFixed(1);
  const loans: Card[] = [
    ...amountOffers(left, [200, 500]).map((amount) =>
      card({
        key: `borrow-${amount === left ? "max" : amount}`,
        title: `Borrow ${money(amount)}`,
        detail: `${rate}% a year · counts against Wealth until repaid`,
        price: `+${money(amount)}`,
        hours: hours(HOURS.trade),
        icon: "ui-cash",
        entry: actEntry(view, place, BORROW, amount),
      }),
    ),
    ...(left <= 0 && me.loan === 0
      ? [
          card({
            key: "borrow-none",
            title: "Borrow",
            detail: me.job < 0 ? "Neobank lends against a payslip" : "",
            icon: "ui-cash",
            enabled: false,
            note: me.loanLate > 0 ? "Payments missed" : "No credit yet",
          }),
        ]
      : []),
    ...amountOffers(me.loan, [100]).map((amount) =>
      card({
        key: `repay-${amount === me.loan ? "all" : amount}`,
        title:
          amount === me.loan ? "Pay off the loan" : `Repay ${money(amount)}`,
        detail: amount === me.loan ? "Debt free, and Wealth goes up" : "",
        price: money(amount),
        icon: "ui-bank",
        entry: actEntry(view, place, REPAY, amount),
        ...pricedOffer(me, amount),
      }),
    ),
  ];
  return {
    title: "Loans",
    info:
      me.loan > 0
        ? `You owe ${money(me.loan)}${me.loanLate > 0 ? " · payments missed: half of each shift goes to Neobank" : ` · Monday payment ${money(loanPayment(me.loan))}`} · credit line ${money(creditLine(me))}`
        : `Credit line ${money(creditLine(me))} (${me.job >= 0 ? "about four weeks' pay" : "more with a job"}) · paid back a tenth each Monday`,
    cards: loans,
  };
}

export function bankMarkets(
  view: FuseLaneView,
  me: PlayerState,
  place: number,
): Section {
  const economy = view.economy;
  const assets = ASSET_NAMES.flatMap((name, asset) => {
    const price = quote(economy, asset),
      held = me.holdings[asset]!,
      // One tap buys as many units as up to $1000 of cash pays for, along the order's own price impact; the card
      // shows what that whole order costs, not one unit.
      budget = Math.min(me.cash, 1000);
    let units = Math.max(
      1,
      Math.floor(budget / Math.max(1, buyCost(economy, asset, 1))),
    );
    while (units > 1 && buyCost(economy, asset, units) > budget) units--;
    const cost = buyCost(economy, asset, units);
    const company =
      asset < COMPANIES.length
        ? COMPANIES[asset]!.name
        : name === "CITY500"
          ? "Index fund"
          : name[0] + name.slice(1).toLowerCase();
    const canBuy = me.cash >= cost;
    return [
      card({
        key: `buy-${asset}`,
        title: `Buy ${name}`,
        detail: `${company} · ${money(price)} a unit${held ? ` · you hold ${held}` : ""}`,
        price: money(cost),
        icon: "ui-stocks",
        entry: actEntry(view, place, TRADE_BUY, asset, units),
        enabled: canBuy,
        note: canBuy ? unitsOf(units) : cashRequired,
      }),
      ...(held
        ? [
            card({
              key: `sell-${asset}`,
              title: `Sell all ${name}`,
              detail: unitsOf(held),
              price: `+${money(sellValue(economy, asset, held))}`,
              icon: "ui-stocks",
              entry: actEntry(view, place, TRADE_SELL, asset, held),
            }),
          ]
        : []),
    ];
  });
  return {
    title: "Markets",
    info: "Spreads apply; big orders move the price.",
    cards: assets,
  };
}
