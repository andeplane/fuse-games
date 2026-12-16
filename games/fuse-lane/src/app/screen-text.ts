import { el } from "fuse-ui";
import { type GoalBar } from "./presenter.js";

export const money = (value: number) =>
  `${value < 0 ? "-" : ""}$${Math.abs(Math.round(value)).toLocaleString("en-US")}`;

/**
 * A little "+$40" or "+2" that rises out of a HUD piece and fades, and a bump of the piece itself: the feedback
 * for a change the player caused. Restarts the bump when changes come quickly.
 */
export function pop(host: HTMLElement, label: string, className: string): void {
  const chip = el("span", label, className);
  chip.setAttribute("aria-hidden", "true");
  host.append(chip);
  setTimeout(() => chip.remove(), 1300);
  host.classList.remove("bump");
  void host.offsetWidth;
  host.classList.add("bump");
}

/** Sets text only when it changed, so a per-frame render leaves the DOM (and a screen reader) alone. */
export function text(element: HTMLElement, value: string): void {
  if (element.textContent !== value) element.textContent = value;
}

export const GOAL_ICONS = [
  "ui-wealth",
  "ui-happiness",
  "ui-education",
  "ui-career",
];
export const share = (goal: GoalBar) =>
  Math.min(1, goal.value / Math.max(1, goal.goal));
