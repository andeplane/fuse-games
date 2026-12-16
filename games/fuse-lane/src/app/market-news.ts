import { COMPANIES, CRYPTO, CYCLES } from "../game/data/economy.js";
import { hiring, quote, type Economy } from "../game/economy.js";
import { type Ticker } from "./screen-model.js";

export function ticker(economy: Economy): Ticker[] {
  const fund = economy.history,
    last = fund.at(-1) ?? 100,
    before = fund.at(-2) ?? last;
  return [
    {
      label: "Economy",
      value: CYCLES[economy.cycle]!,
      up: economy.cycle === 0 || economy.cycle === 1,
    },
    {
      label: "City500",
      value: last.toFixed(1),
      up: last === before ? undefined : last > before,
    },
    {
      label: "Rate",
      value: `${economy.policyRate.toFixed(2)}%`,
      up: undefined,
    },
    {
      label: "Inflation",
      value: `${(economy.inflation * 52).toFixed(1)}%/yr`,
      up: undefined,
    },
    {
      label: "Jobless",
      value: `${economy.unemployment.toFixed(1)}%`,
      up: undefined,
    },
    {
      label: "Crypto",
      value: `$${quote(economy, CRYPTO).toFixed(0)}`,
      up: undefined,
    },
    {
      label: "Hiring",
      value: `${COMPANIES.filter((_, index) => hiring(economy, index)).length}/${COMPANIES.length} firms`,
      up: undefined,
    },
  ];
}

/** The index fund's weekly history as an SVG polyline's points, in a `width` × `height` box. */
export function sparkline(
  history: readonly number[],
  width: number,
  height: number,
): string {
  if (history.length < 2) return "";
  const lo = Math.min(...history),
    hi = Math.max(...history),
    span = hi - lo || 1;
  return history
    .map(
      (value, index) =>
        `${((index / (history.length - 1)) * width).toFixed(1)},${(height - ((value - lo) / span) * height).toFixed(1)}`,
    )
    .join(" ");
}
