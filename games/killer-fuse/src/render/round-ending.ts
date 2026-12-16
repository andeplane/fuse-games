/** The win condition sets the camera focus, transition and final text. */
import type { RoundView } from "../engine/view.js";
import { VIEW_HEIGHT, VIEW_WIDTH } from "./layout.js";
import { teamName } from "./manifest.js";
import type { Sizes } from "./metrics.js";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * What decided the round, for the ending to close in on: the Queen who fell (`fell` is where), the hive that filled
 * or the snail at its goal. A round the clock decided closes on the winning Queen.
 */
export function victoryFocus(
  view: RoundView,
  sizes: Sizes,
  fell?: Point,
): Point {
  const middle = { x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2 };
  const { winner } = view;
  if (!winner) return middle;
  const queenOf = (team: number): Point | undefined => {
    const queen = view.units.find(
      (unit) => unit.kind === "queen" && unit.team === team,
    );
    return queen && { x: queen.x, y: queen.y - sizes.queen / 2 };
  };
  if (view.timeUp) return queenOf(winner.team) ?? middle;
  // Where she died, when the renderer saw it: the engine may have moved her body since.
  if (winner.kind === "military")
    return fell ?? queenOf(1 - winner.team) ?? middle;
  if (winner.kind === "snail")
    return { x: view.snail.x, y: view.snail.y - sizes.snail / 2 };
  const holes = view.hives[winner.team] ?? [];
  if (holes.length === 0) return middle;
  return {
    x: holes.reduce((sum, hole) => sum + hole.x, 0) / holes.length,
    y: holes.reduce((sum, hole) => sum + hole.y, 0) / holes.length,
  };
}

/**
 * The ending: the hexagon closes to this corner radius in half a second while the view
 * centres on what decided the round, and the picture grows to twice its size over a second and a half, a little
 * past it before settling. A military win waits for the dead Queen's shake first.
 */
export const IRIS_RADIUS = 43,
  IRIS_SECONDS = 0.5,
  CENTRE_SECONDS = 0.5,
  ZOOM_SECONDS = 1.5,
  END_ZOOM = 2,
  ZOOM_SPRING = 0.6;
/** Wide enough that the hexagon holds the whole picture wherever its centre is. */
const IRIS_OPEN = 700;
const ROOT3 = Math.sqrt(3);

/** The hexagon's corner radius `age` seconds into the ending: fast at first, settling at the end. */
export function irisRadius(age: number): number {
  const t = Math.max(0, Math.min(1, age / IRIS_SECONDS));
  return IRIS_RADIUS + (IRIS_OPEN - IRIS_RADIUS) * (1 - t) ** 3;
}

/** Seconds the ending waits after the win: `shake` when a Queen's death decided it, else none. */
export const endingDelay = (
  winner: NonNullable<RoundView["winner"]>,
  timeUp: boolean,
  shake: number,
): number => (winner.kind === "military" && !timeUp ? shake : 0);

export interface Camera {
  /** The point of the arena shown in the middle of the screen, and how much the picture is enlarged about it. */
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export const STILL: Camera = { x: VIEW_WIDTH / 2, y: VIEW_HEIGHT / 2, zoom: 1 };

/** Where the camera is `age` seconds into the ending, on its way to `focus`. */
export function endingCamera(age: number, focus: Point): Camera {
  if (age <= 0) return STILL;
  const t = Math.min(1, age / CENTRE_SECONDS);
  const pan = t * t * (3 - 2 * t);
  const z = Math.min(1, age / ZOOM_SECONDS) - 1;
  const grown = 1 + (ZOOM_SPRING + 1) * z * z * z + ZOOM_SPRING * z * z;
  return {
    x: STILL.x + (focus.x - STILL.x) * pan,
    y: STILL.y + (focus.y - STILL.y) * pan,
    zoom: 1 + (END_ZOOM - 1) * grown,
  };
}

/** Where a point of the arena is on the screen through a camera. */
export const project = (point: Point, camera: Camera): Point => ({
  x: STILL.x + (point.x - camera.x) * camera.zoom,
  y: STILL.y + (point.y - camera.y) * camera.zoom,
});

/** Half the width of a flat-topped hexagon of corner radius `radius`, `dy` rows from its middle; 0 outside it. */
export function hexHalfWidth(radius: number, dy: number): number {
  const reach = (radius * ROOT3) / 2;
  return Math.abs(dy) > reach ? 0 : radius - Math.abs(dy) / ROOT3;
}

/** The two lines of the ending: who won, and how. */
export function victoryLines(
  winner: NonNullable<RoundView["winner"]>,
  timeUp: boolean,
): { title: string; kind: string } {
  return {
    title: `${teamName(winner.team).toUpperCase()} WINS!`,
    kind: timeUp ? "TIME UP" : `${winner.kind.toUpperCase()} VICTORY`,
  };
}
