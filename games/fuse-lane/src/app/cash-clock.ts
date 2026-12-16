import { button, el } from "fuse-ui";
import type { TownScreen } from "./screen.js";
import { createGoalRings, createStandings } from "./standings.js";
import { text, money, pop } from "./screen-text.js";
export function createCashClock(town: TownScreen) {
  // ---- HUD ----
  const hud = el("header", "", "fl-hud"),
    youButton = button("", "fl-clock"),
    dial = el("span", "", "fl-clock-dial"),
    hoursText = el("b", ""),
    clockWords = el("span", "", "fl-clock-words"),
    weekLabel = el("strong", "", "fl-week"),
    timerText = el("small", "", "fl-timer-text"),
    eventText = el("small", "", "fl-event-text"),
    badge = el("i", "", "fl-badge"),
    cash = el("div", "", "fl-money"),
    cashValue = el("b", "", "fl-cash"),
    bankValue = el("small", "", "fl-bank"),
    endWeek = button("CALL IT A WEEK", "fl-end-week"),
    controls = el("div", "", "fl-controls");
  youButton.setAttribute("aria-label", "My status");
  dial.append(hoursText, el("small", "h"));
  clockWords.append(
    weekLabel,
    timerText,
    eventText,
    el("small", "My status", "fl-status-label"),
  );
  youButton.append(dial, clockWords, badge);
  cash.append(cashValue, bankValue);
  const hudGoals = createGoalRings(town.art);
  controls.append(...(town.hooks.controls ?? []));
  hud.append(youButton, cash, hudGoals.element, endWeek, controls);
  endWeek.onclick = () => town.surface.play(town.actions.model?.endWeekEntry);
  // The cash counts to its new value (stepped by the board's frames) and says by how much; a new player's, a new
  // week's or a new match's cash simply shows.
  let cashOwner = "",
    cashTarget = 0,
    cashTween: { from: number; start: number } | undefined;
  const showCash = (owner: string, value: number) => {
    if (owner === cashOwner && value === cashTarget) return;
    const same = owner === cashOwner;
    cashOwner = owner;
    const still =
      typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!same || still) {
      cashTarget = value;
      cashTween = undefined;
      text(cashValue, money(value));
      return;
    }
    const delta = value - cashTarget;
    pop(
      cash,
      `${delta > 0 ? "+" : "−"}${money(Math.abs(delta))}`,
      `fl-pop ${delta > 0 ? "good" : "bad"}`,
    );
    cashTween = {
      from: cashShown(performance.now()),
      start: performance.now(),
    };
    cashTarget = value;
  };
  /** The cash on show at `now`: on its way from where it was to its new value over half a second. */
  const cashShown = (now: number): number => {
    if (!cashTween) return cashTarget;
    const t = Math.min(1, (now - cashTween.start) / 500);
    return cashTween.from + (cashTarget - cashTween.from) * (1 - (1 - t) ** 3);
  };
  const tickCash = (now: number) => {
    if (!cashTween) return;
    const shown = cashShown(now);
    if (now - cashTween.start >= 500) cashTween = undefined;
    text(cashValue, money(cashTween ? shown : cashTarget));
  };

  // ---- rivals in the corners (wide screens) ----
  const rivals = createStandings(town.art, "fl-corners");
  return {
    youButton,
    rivals,
    hudGoals,
    hud,
    badge,
    cash,
    endWeek,
    dial,
    hoursText,
    weekLabel,
    timerText,
    eventText,
    showCash,
    bankValue,
    tickCash,
  };
}
