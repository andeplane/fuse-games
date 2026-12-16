import { COLUMNS } from "../../src/engine/view-kit.js";
import {
  laneOf,
  layoutFor,
  type Field,
  type Layout,
} from "../../src/render/layout.js";
import {
  noMods,
  notePlacement,
  targetX,
  type LaneGeometry,
} from "../../src/render/mods.js";
import { type Call } from "./canvas.js";
import { rider } from "./frame.js";

/** A rider's field in a layout: on its own device the others' are beside it. */
export const fieldOf = (layout: Layout, slot: number): Field =>
  layout.fields.find((field) => field.slot === slot) ?? layout.fields[0]!;
/** Whether a call landed on a field, header included. */
export const on =
  (field: Field) =>
  (call: Call): boolean =>
    call.x >= field.x &&
    call.x <= field.x + field.col * COLUMNS &&
    call.y >= field.top;
/** Where the scene puts a note of rider `local` on a laptop: the same arithmetic, asked directly. */
export function placer(
  width = 1366,
  height = 768,
  riders = 1,
  local = 0,
  down = false,
  speed = 1,
) {
  const field = fieldOf(layoutFor(width, height, riders, local, 0, 1), local);
  const lane: LaneGeometry = laneOf(field, speed, down, {
    columnWidth: 0,
    targetY: 0,
    length: 0,
    runout: 0,
    windowMs: 0,
    down,
  });
  return {
    field,
    lane,
    note(column: number, ahead: number, mods = noMods(), songMs = 0) {
      const at = notePlacement(mods, column, ahead, songMs, lane);
      return { ...at, x: field.x + at.x };
    },
    target: (column: number, flip = 0) => ({
      x: field.x + targetX(flip, column, lane),
      y: lane.targetY,
    }),
  };
}
export const near = (a: number, b: number, slack = 0.51): boolean =>
  Math.abs(a - b) <= slack;
