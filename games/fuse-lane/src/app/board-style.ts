import { type BoardView } from "./layout.js";

export const INK = "#26304a";

export const OUTLINE = "#2f3a52";

export const FONT = `"Nunito Variable", "Nunito", ui-rounded, system-ui, sans-serif`;

/** The label's font size on screen for a view. */
export const labelFont = (view: BoardView): number =>
  Math.max(11, Math.min(15, 15.5 * view.scale));
