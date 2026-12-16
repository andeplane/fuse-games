import { NAVY, SNAIL } from "../../../games/killer-fuse/art/assets.ts";
import {
  blit,
  fill,
  img,
  scaleUp,
  type Img,
} from "../../../games/killer-fuse/art/pixel.ts";
import { HIVE_HOLES } from "../../../games/killer-fuse/art/arcade.ts";
import { ART, OUT, read, write } from "./io.js";
import { assets, built } from "./sheets.js";

/** A frame of a built sheet. */
const frame = (id: string, name: string): Img => {
  const cell = built[id]?.[assets[id]?.frames[name] ?? -1];
  if (!cell) throw new Error(`no frame ${id}/${name}`);
  return cell;
};

/** Draws a frame with its anchor at (x, y), mirrored when `flip`. */
const place = (
  scene: Img,
  id: string,
  name: string,
  x: number,
  y: number,
  flip = false,
) => {
  const cell = frame(id, name);
  const [ax, ay] = assets[id]?.anchor ?? [0, 0];
  blit(scene, cell, x - (flip ? cell.w - 1 - ax : ax), y - ay, flip);
};

/** Every sheet on one page, packed in rows, at 3x. */
export const contactSheet = () => {
  const width = 620;
  const page = fill(img(width, 2400), NAVY.night);
  let x = 4;
  let y = 4;
  let row = 0;
  for (const [id, entry] of Object.entries(assets)) {
    if (id.startsWith("bg-")) continue;
    const sheet = read(`${OUT}${entry.file}`);
    if (x + sheet.w + 4 > width) {
      x = 4;
      y += row + 6;
      row = 0;
    }
    blit(page, sheet, x, y);
    x += sheet.w + 8;
    row = Math.max(row, sheet.h);
  }
  const out = fill(img(width, y + row + 4), NAVY.night);
  blit(out, page, 0, 0);
  write(`${ART}preview/contact-sheet.png`, scaleUp(out, 3));
};

/** A platform or a stretch of ground from x1 to x2 inclusive, its top row at y: caps at the ends, tiles between. */
const run = (
  scene: Img,
  x1: number,
  x2: number,
  y: number,
  kind: "slab" | "track",
) => {
  const last = x2 - 7;
  let i = 0;
  for (let x = x1 + 8; x < last; x += 8, i++)
    blit(
      scene,
      frame("tiles", i % 5 === 2 ? `${kind}Lamp` : kind),
      Math.min(x, last - 8),
      y,
    );
  blit(scene, frame("tiles", `${kind}Left`), x1, y);
  blit(scene, frame("tiles", `${kind}Right`), last, y);
};

/** The Night layout as a list of platforms: x1, x2, y of the top row. */
const PLATFORMS: readonly (readonly [number, number, number])[] = [
  [175, 303, 55],
  [5, 30, 55],
  [85, 120, 55],
  [358, 393, 55],
  [448, 476, 55],
  [50, 65, 85],
  [140, 154, 31],
  [140, 154, 85],
  [325, 339, 31],
  [325, 339, 85],
  [414, 428, 85],
  [2, 30, 115],
  [85, 120, 115],
  [175, 204, 115],
  [275, 304, 115],
  [358, 393, 115],
  [448, 476, 115],
  [50, 154, 145],
  [225, 254, 145],
  [325, 428, 145],
  [2, 30, 175],
  [175, 204, 175],
  [275, 304, 175],
  [448, 476, 175],
  [50, 70, 205],
  [125, 154, 205],
  [225, 254, 205],
  [325, 354, 205],
  [408, 430, 205],
  [2, 30, 235],
  [90, 104, 235],
  [175, 304, 235],
  [375, 389, 235],
  [448, 476, 235],
];

function drawHives(scene: Img) {
  // Hives side by side on the top ledge, partly filled, with the Queens' eggs standing in front of them.
  (
    [
      ["cyan", 208, 7, ["full", "broken"]],
      ["pink", 271, 3, ["cracked", "broken"]],
    ] as const
  ).forEach(([team, x, filled, eggs]) => {
    place(scene, `hive-day-${team}`, "hive", x, 55);
    HIVE_HOLES.forEach(([hx, hy], i) =>
      place(
        scene,
        `hive-hole-${team}`,
        i < filled ? "filled" : "empty",
        x + (team === "cyan" ? hx : -hx),
        55 + hy,
      ),
    );
    eggs.forEach((state, i) =>
      place(
        scene,
        `egg-${team}`,
        state,
        x + (team === "cyan" ? 1 : -1) * (i ? 8 : 19),
        55,
      ),
    );
  });
}
function drawGatesAndBerries(scene: Img) {
  // Gates: neutral, owned and in use.
  place(scene, "gate-speed", "neutral", 102, 55);
  place(scene, "gate-speed", "pink", 376, 55);
  place(scene, "gate-warrior", "neutral", 239, 145);
  place(scene, "gate-warrior", "cyan", 139, 205);
  place(scene, "gate-warrior", "pinkActive", 339, 205);
  place(scene, "gate-emerge-pink", "3", 339, 205);
  // Berry piles at different stages.
  for (const [x, y, count] of [
    [189, 175, 6],
    [289, 175, 4],
    [59, 205, 6],
    [418, 205, 5],
    [239, 205, 6],
    [239, 235, 2],
    [97, 265, 6],
    [381, 265, 0],
  ] as const)
    place(scene, "berry-pile", String(count), x, y);
}
function drawUnits(scene: Img, ground: number) {
  // Units.
  place(scene, "worker-cyan", "run2", 70, 145);
  place(scene, "worker-cyan", "run1Carry", 110, 145);
  place(scene, "worker-cyan", "idleCarry", 196, 115);
  place(scene, "speed-worker-cyan", "run3", 150, ground);
  place(scene, "worker-pink", "run2Carry", 350, 145, true);
  place(scene, "worker-pink", "jump", 300, 222, true);
  place(scene, "speed-worker-pink", "run1", 420, ground, true);
  place(scene, "worker-pink", "idle", 290, 115, true);
  place(scene, "warrior-cyan", "flapUp", 200, 150);
  place(scene, "speed-warrior-cyan", "glide", 120, 100);
  place(scene, "warrior-pink", "flapDown", 320, 108, true);
  place(scene, "speed-warrior-pink", "walk1", 380, 115, true);
  place(scene, "warrior-pink", "idle", 250, 235, true);
  place(scene, "warrior-cyan", "walk2", 60, 205);
  place(scene, "queen-cyan", "flapMid", 215, 100);
  place(scene, "queen-pink", "dive", 262, 108, true);
  place(scene, "queen-pink", "idle", 440, 55, true);
  place(scene, "warrior-cyan", "attack", 262, 190);
  place(scene, "queen-pink", "attack", 304, 195, true);
  place(scene, "clash", "1", 283, 186);
  place(scene, "respawn-cyan", "2", 20, 235);
  place(scene, "flap-puff", "1", 200, 152);
  place(scene, "berry", "loose1", 268, 160);
}
/** A believable moment of a match laid out like the arcade's night map, at the game's resolution, shown at 4x. */
export const mockScene = () => {
  const scene = img(480, 270);
  for (const id of ["bg-far", "bg-mid", "bg-near"])
    blit(scene, read(`${ART}raw/${id}.png`), 0, 0);
  const ground = 265;
  run(scene, 0, 479, ground, "track");
  for (const [x1, x2, y] of PLATFORMS) run(scene, x1, x2, y, "slab");
  drawHives(scene);
  drawGatesAndBerries(scene);
  // Goals at the ends of the ground, and the snail with its rider behind the shell.
  place(scene, "goal-cyan", "post", 16, ground);
  place(scene, "goal-pink", "post", 463, ground);
  const [sx, sy] = (assets.snail?.saddle as [number, number][])[1] ?? [0, 0];
  place(
    scene,
    "worker-cyan",
    "idle",
    310 - Math.floor(SNAIL.cell[0] / 2) + sx,
    ground - (SNAIL.cell[1] - 1) + sy,
  );
  place(scene, "snail", "crawl1", 310, ground);
  drawUnits(scene, ground);
  write(`${ART}preview/mock-scene.png`, scaleUp(scene, 4));
  // The same moment with the military win's picture and the title, to judge those against the scene.
  const win = img(480, 270);
  blit(win, scene, 0, 0);
  place(win, "win-military-pink", "icon", 240, 150);
  place(win, "logo", "logo", 240, 60);
  write(`${ART}preview/mock-victory.png`, scaleUp(win, 4));
};
