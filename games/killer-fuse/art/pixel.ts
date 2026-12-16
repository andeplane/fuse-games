/**
 * Pixel-art image tools for the Killer Fuse art pipeline (`scripts/killer-fuse-art.ts`): a dependency-free PNG
 * codec and the operations that turn an image model's "pixel art" (soft, off-grid, any colour) into real sprites
 * on one grid and one palette. Nothing here runs in the game.
 */

export * from "./bitmap.ts";
export { encodePng, decodePng } from "./png.ts";
export {
  findSprites,
  findGrid,
  snap,
  type Box,
  type Grid,
} from "./sprite-grid.ts";
export { shrink, boxDown } from "./resize.ts";
