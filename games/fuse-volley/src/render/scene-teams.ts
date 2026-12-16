import type { WorldView } from "../engine/view.js";
import { SIDE_NAMES } from "./palette.js";

/** A team colour: cyan, pink or lime. */
export type Hue = 0 | 1 | 2;

export const huesOf = (view: WorldView): readonly [Hue, Hue] =>
  view.format === "2v2v2"
    ? [view.onCourt[0] as Hue, view.onCourt[1] as Hue]
    : [0, 1];
export const courtTeams = (view: WorldView): readonly number[] => [
  ...view.onCourt,
  3 - view.onCourt[0] - view.onCourt[1],
];

/** A blob's face: calm while the ball is in play. */
export type Mood = "calm" | "sad" | "happy";

/**
 * After a rally (the settle, and the end of the match) the side it went against is sad and the other is happy. It is
 * read off the view alone, so every device draws the same faces and nothing is added to the rules.
 */
export const moodOf = (
  view: Pick<WorldView, "phase" | "lastFault">,
  side: 0 | 1,
): Mood =>
  (view.phase !== "dead" && view.phase !== "over") || view.lastFault === -1
    ? "calm"
    : view.lastFault === side
      ? "sad"
      : "happy";

export const teamLabels = (
  view: WorldView,
  given?: readonly string[],
): string[] => {
  const fallback =
    view.format === "2v2v2"
      ? [
          SIDE_NAMES[view.onCourt[0]]!,
          SIDE_NAMES[view.onCourt[1]]!,
          SIDE_NAMES[3 - view.onCourt[0] - view.onCourt[1]]!,
        ]
      : [SIDE_NAMES[0], SIDE_NAMES[1]];
  return fallback.map((name, index) => given?.[index] || name);
};
