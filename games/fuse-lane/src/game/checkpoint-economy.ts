import { MAX_WEEKS } from "./basics.js";
import { ASSET_COUNT, CATEGORIES, COMPANIES, HISTORY } from "./data/economy.js";
import {
  EVENT_COUNT,
  NO_EVENT,
  OVERTIME,
  OVERTIME_EMPLOYERS,
  SALE,
  SALE_PLACES,
} from "./data/events.js";
import {
  IMPACT_MAX,
  IMPACT_MIN,
  type CompanyState,
  type Economy,
} from "./economy.js";
import {
  plain,
  int,
  num,
  keys,
  list,
  type Fields,
  MONEY,
} from "./checkpoint-fields.js";

const COMPANY_KEYS = [
  "revenue",
  "profit",
  "health",
  "earnings",
  "retained",
  "spend",
  "output",
  "wages",
] as const;
function decodeCompany(raw: unknown): CompanyState | undefined {
  if (!plain(raw) || !keys(raw, COMPANY_KEYS)) return;
  const out: Record<string, number> = {};
  for (const name of COMPANY_KEYS) {
    const value = raw[name];
    if (
      !num(
        value,
        name === "health" ? -10 : -MONEY,
        name === "health" ? 10 : MONEY,
      )
    )
      return;
    out[name] = value;
  }
  return out as unknown as CompanyState;
}

const ECONOMY_KEYS = [
  "cycle",
  "growth",
  "inflation",
  "policyRate",
  "unemployment",
  "sentiment",
  "demand",
  "wageIndex",
  "level",
  "prices",
  "spend",
  "companies",
  "price",
  "impact",
  "indexBase",
  "history",
  "weeks",
  "event",
  "eventArg",
] as const;
/** An event's argument as `nextEvent` draws it: a sale's shop, an overtime employer, otherwise 0. */
function validEventArg(event: number, arg: unknown): arg is number {
  if (event === SALE) return (SALE_PLACES as readonly unknown[]).includes(arg);
  if (event === OVERTIME) return int(arg, 0, OVERTIME_EMPLOYERS - 1);
  return arg === 0;
}

function decodeMarket(raw: Fields) {
  const positive = (value: unknown): value is number => num(value, 0, MONEY);
  const prices = list(
      raw.prices,
      CATEGORIES.length,
      (value): value is number => num(value, 0.01, 100),
      true,
    ),
    spend = list(raw.spend, CATEGORIES.length, positive, true),
    price = list(raw.price, ASSET_COUNT, positive, true),
    impact = list(
      raw.impact,
      ASSET_COUNT,
      (value): value is number => num(value, IMPACT_MIN, IMPACT_MAX),
      true,
    ),
    history = list(raw.history, HISTORY, positive);
  if (
    !Array.isArray(raw.companies) ||
    raw.companies.length !== COMPANIES.length
  )
    return;
  const companies = raw.companies.map(decodeCompany);
  if (
    !prices ||
    !spend ||
    !price ||
    !impact ||
    !history ||
    !companies.every((company) => company !== undefined)
  )
    return;
  return { prices, spend, price, impact, history, companies };
}
function decodeEconomicIndicators(raw: Fields) {
  if (
    !int(raw.cycle, 0, 3) ||
    !num(raw.growth, -10, 10) ||
    !num(raw.inflation, -10, 10) ||
    !num(raw.policyRate, 0, 100) ||
    !num(raw.unemployment, 0, 100) ||
    !num(raw.sentiment, -1, 1) ||
    !num(raw.demand, 0, 10) ||
    !num(raw.wageIndex, 0.01, 1000) ||
    !num(raw.level, 0.01, 1000)
  )
    return;
  return {
    cycle: raw.cycle as Economy["cycle"],
    growth: raw.growth,
    inflation: raw.inflation,
    policyRate: raw.policyRate,
    unemployment: raw.unemployment,
    sentiment: raw.sentiment,
    demand: raw.demand,
    wageIndex: raw.wageIndex,
    level: raw.level,
  };
}
export function decodeEconomy(raw: unknown): Economy | undefined {
  if (!plain(raw) || !keys(raw, ECONOMY_KEYS)) return;
  const market = decodeMarket(raw),
    indicators = decodeEconomicIndicators(raw);
  if (
    !market ||
    !indicators ||
    !num(raw.indexBase, 1, MONEY) ||
    !int(raw.weeks, 0, MAX_WEEKS + 2) ||
    !int(raw.event, NO_EVENT, EVENT_COUNT - 1) ||
    !validEventArg(raw.event, raw.eventArg)
  )
    return;
  const { prices, spend, companies, price, impact, history } = market;
  return {
    ...indicators,
    prices,
    spend,
    companies: companies as CompanyState[],
    price,
    impact,
    indexBase: raw.indexBase,
    history,
    weeks: raw.weeks,
    event: raw.event,
    eventArg: raw.eventArg,
  };
}
