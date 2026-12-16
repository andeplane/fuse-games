import { type FuseLanePlayerView } from "../game/game.js";
import { GOAL_NAMES } from "../game/state.js";
import { type GoalBar } from "./screen-model.js";

export const COLORS = ["#4cc9f0", "#ff6b6b", "#3ddc84", "#ffd23f", "#b388ff"];

export const colorOf = (slot: number): string => COLORS[slot % COLORS.length]!;

export const unitsOf = (n: number) => `${n} unit${n === 1 ? "" : "s"}`;

export const money = (value: number) =>
  `${value < 0 ? "-" : ""}$${Math.abs(Math.round(value)).toLocaleString("en-US")}`;

export const hours = (value: number) => `${value}h`;

const GOAL_ICONS = ["ui-wealth", "ui-happiness", "ui-education", "ui-career"];

export function goalBars(player: FuseLanePlayerView): GoalBar[] {
  return GOAL_NAMES.map((name, index) => ({
    name,
    icon: GOAL_ICONS[index]!,
    value: player.stats[index]!,
    goal: player.state.goals[index]!,
    met: player.stats[index]! >= player.state.goals[index]!,
  }));
}

export const weeks = (count: number): string =>
  `${count} ${count === 1 ? "week" : "weeks"}`;

/** Names as a sentence: "Ada", "Ada and Bo", "Ada, Bo and Cy". */
export function listNames(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
