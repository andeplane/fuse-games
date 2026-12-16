/** The deck's front edge (nearest the viewer) and how far up the picture its back edge is. */
export const FRONT_Y = 418,
  DEPTH = 196,
  /** The back of the deck sits this much to the right per pixel of depth. */
  SKEW = 0.44,
  /** The deck's edge over the pit at the front, and picture pixels per deck pixel along it and up from it. */
  EDGE_SX = 176,
  X_SCALE = 0.78,
  Y_SCALE = 0.8,
  FACE = 22;
/** One sprite pixel. */
export const PX = 3;
/** A lane's line on the picture: lane 0 is at the back. */
export const laneY = (lane: number, lanes: number) =>
  FRONT_Y - DEPTH + (DEPTH * (lane + 0.5)) / lanes;
/** The picture x of deck position `x` on the depth line `y`. */
export const sx = (x: number, y: number) =>
  EDGE_SX + x * X_SCALE + (FRONT_Y - y) * SKEW;
export const BACK_Y = FRONT_Y - DEPTH;
