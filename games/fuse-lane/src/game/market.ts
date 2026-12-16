import {
  BOOM,
  CATEGORIES,
  ECONOMY,
  RECESSION,
  type Cycle,
} from "./data/economy.js";
import { clamp, normal, r4, random, type Seeded } from "./random.js";
import type { Economy, EconomyNews } from "./economy.js";

const C = ECONOMY;
const pct = (value: number) => `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;

function nextCycle(economy: Economy, seeded: Seeded): Cycle {
  const row = C.transitions[economy.cycle]!;
  let roll = random(seeded);
  for (let next = 0; next < row.length; next++) {
    roll -= row[next]!;
    if (roll < 0) return next as Cycle;
  }
  return economy.cycle;
}

export function updateCycle(
  economy: Economy,
  seeded: Seeded,
  news: EconomyNews,
) {
  economy.weeks++;
  const before = economy.cycle,
    cycle = nextCycle(economy, seeded);
  economy.cycle = cycle;
  if (cycle !== before) {
    if (cycle === RECESSION && before !== 2) news.crash = true;
    if (cycle === BOOM) news.boom = true;
    news.headlines.push(
      news.crash
        ? "MARKETS CRASH: the city tips into recession overnight"
        : cycle === BOOM
          ? "BOOM TIMES: shoppers are back and hiring is hot"
          : cycle === RECESSION
            ? "It's official: the slowdown is now a recession"
            : cycle === 2
              ? "Economists spot a slowdown. Sales are cooling"
              : "Recovery! The economy is growing again",
    );
  }
}

export interface Market {
  economy: Economy;
  seeded: Seeded;
  players: number;
  news: EconomyNews;
}

export function updateDemand({ economy, seeded, players }: Market) {
  const cycle = economy.cycle;
  economy.growth = r4(C.growth.mean[cycle] + normal(seeded) * C.growth.noise);
  economy.demand = r4(
    clamp(
      economy.demand +
        ((economy.growth - C.growth.trend) / 100) * C.demand.gain +
        (1 - economy.demand) * C.demand.revert,
      C.demand.min,
      C.demand.max,
    ),
  );
  const baseline = C.prices.baseline.reduce((sum, value) => sum + value, 0),
    spent = economy.spend.reduce((sum, value) => sum + value, 0),
    over = clamp(
      players > 0 ? (spent - baseline * players) / (baseline * players) : 0,
      -1,
      2,
    );
  const inflation = C.inflation;
  economy.inflation = r4(
    clamp(
      economy.inflation +
        (inflation.target - economy.inflation) * inflation.revert +
        inflation.cycle[cycle] +
        over * inflation.spending +
        normal(seeded) * inflation.noise,
      inflation.min,
      inflation.max,
    ),
  );
}

export function updateRates({ economy, seeded, news }: Market) {
  const cycle = economy.cycle;
  const inflation = C.inflation;
  const oldRate = economy.policyRate;
  const p = C.policy;
  const rateTarget = clamp(
    p.neutral +
      p.inflationGain * (economy.inflation - inflation.target) * 52 +
      p.growthGain * (economy.growth - C.growth.trend) * 13,
    p.min,
    p.max,
  );
  economy.policyRate =
    Math.round(
      clamp(
        economy.policyRate +
          clamp(rateTarget - economy.policyRate, -p.step, p.step),
        p.min,
        p.max,
      ) * 20,
    ) / 20;
  const rateMove = economy.policyRate - oldRate;
  if (Math.abs(rateMove) >= 0.25)
    news.headlines.push(
      `Central bank ${rateMove > 0 ? "hikes" : "cuts"} rates to ${economy.policyRate.toFixed(2)}%`,
    );
  economy.unemployment = r4(
    economy.unemployment +
      (C.unemployment.target[cycle] - economy.unemployment) *
        C.unemployment.speed,
  );
  economy.sentiment = r4(
    clamp(
      economy.sentiment * C.sentiment.keep +
        (1 - C.sentiment.keep) * clamp(economy.growth / 0.4, -1, 1) +
        normal(seeded) * C.sentiment.noise +
        (news.crash ? C.sentiment.crashShock : 0) +
        (news.boom ? C.sentiment.boomShock : 0),
      -1,
      1,
    ),
  );
  economy.wageIndex = r4(
    economy.wageIndex *
      (1 +
        (economy.inflation / 100) * C.wages.inflationPass +
        (5 - economy.unemployment) * C.wages.tightness),
  );
}

export function updatePrices({ economy, seeded, players, news }: Market) {
  economy.level = r4(economy.level * (1 + economy.inflation / 100));
  // Category prices: inflation, a shock, and players' demand against the city's baseline; ±8% a week at most.
  const pr = C.prices;
  economy.prices = economy.prices.map((index, category) => {
    const base = pr.baseline[category]! * Math.max(1, players),
      pressure = clamp(
        ((economy.spend[category]! - base) / base) * pr.pressure,
        -pr.pressureMax,
        pr.pressureMax,
      ),
      move = clamp(
        economy.inflation / 100 +
          normal(seeded) * pr.noise +
          pressure -
          (index / economy.level - 1) * pr.revert,
        -pr.cap,
        pr.cap,
      );
    if (Math.abs(move) >= 0.03)
      news.headlines.push(
        `${CATEGORIES[category]![0]!.toUpperCase()}${CATEGORIES[category]!.slice(1)} prices ${move > 0 ? "jump" : "slide"} ${pct(move * 100)}${pressure * move > 0 && Math.abs(pressure) > 0.01 ? ": shoppers did that" : ""}`,
      );
    return r4(clamp(index * (1 + move), pr.min, pr.max));
  });
}
