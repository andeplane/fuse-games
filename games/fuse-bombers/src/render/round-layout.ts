/** Draw order. Effects slot in between, e.g. explosions at `DEPTH.rockets + 1`. */
export const DEPTH = {
  backdrop: 0,
  gates: 10,
  crates: 15,
  terrain: 20,
  castles: 30,
  rockets: 40,
  hud: 50,
  fuse: 60,
  banner: 70,
} as const;

/** The canvas size: the HUD's coordinates, and the screen the world camera frames the world into. */
export const VIEW_WIDTH = 1600;
export const VIEW_HEIGHT = 900;

export const INK = 0x1b1d26;
