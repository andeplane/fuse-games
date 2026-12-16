import { Img } from "./image.js";
import { hash } from "./noise.js";
import { GOLD, METAL, TEAM, teamRamp } from "./palette.js";
import { bolt, shape, sbox } from "./shape.js";
import { tank } from "./units.js";

/** Spell icons are 30×30. */
export const ICON_SIZE = 30;
export type IconDraw = (img: Img, x: number, y: number) => void;

export function iconShockwave(img: Img, x: number, y: number): void {
  img.rect(x, y, 30, 30, "#2a2014");
  for (let j = 0; j < 30; j++)
    for (let i = 0; i < 30; i++)
      if (hash(i, j, 5) < 0.2) img.px(x + i, y + j, "#3a2c1a");
  img.ring(x + 15, y + 20, 13, 6, "#f08a20", 2);
  img.ring(x + 15, y + 20, 9, 4, "#f8d838");
  img.ring(x + 15, y + 20, 5, 2, "#fffbe0");
  sbox(img, x + 10, y + 4, 10, 12, teamRamp(TEAM.red), 2);
  img.rect(x + 12, y + 7, 6, 1, "#6e1410");
  img.rect(x + 12, y + 10, 6, 1, "#6e1410");
  for (const [a, b] of [
    [3, 10],
    [26, 9],
    [6, 4],
    [24, 4],
  ] as const) {
    img.px(x + a, y + b, "#f8d838");
    img.px(x + a, y + b + 1, "#f08a20");
  }
}

export function iconRally(img: Img, x: number, y: number): void {
  img.rect(x, y, 30, 30, "#1a1414");
  shape(
    img,
    (px, py) => {
      const t = (px - x - 5) / 16;
      return t >= 0 && t <= 1 && Math.abs(py - y - 15) <= 3 + t * 8;
    },
    x + 4,
    y + 4,
    x + 22,
    y + 26,
    teamRamp(TEAM.red),
  );
  sbox(img, x + 2, y + 11, 5, 8, METAL, 1);
  img.rect(x + 7, y + 19, 3, 6, "#101010");
  for (const r of [4, 7, 10])
    for (let a = -0.9; a <= 0.9; a += 0.05)
      img.px(
        x + 22 + Math.cos(a) * r,
        y + 15 + Math.sin(a) * r * 1.2,
        r === 7 ? "#f8d838" : "#fff4a0",
      );
}

export function iconIronHide(img: Img, x: number, y: number): void {
  img.rect(x, y, 30, 30, "#141618");
  shape(
    img,
    (px, py) => {
      const dx = Math.abs(px - x - 15);
      const dy = py - y - 3;
      return (
        dy >= 0 && dy <= 24 && dx <= (dy < 12 ? 11 : 11 - (dy - 12) * 0.95)
      );
    },
    x + 2,
    y + 2,
    x + 28,
    y + 28,
    METAL,
    2,
  );
  img.rect(x + 13, y + 6, 4, 18, "#c8301c");
  img.rect(x + 7, y + 11, 16, 4, "#c8301c");
  img.rect(x + 13, y + 6, 1, 18, "#f86a40");
  for (const [a, b] of [
    [7, 6],
    [22, 6],
    [15, 25],
  ] as const)
    bolt(img, x + a, y + b);
}

export function iconOrbital(img: Img, x: number, y: number): void {
  img.rect(x, y, 30, 30, "#10141c");
  for (let i = 0; i < 12; i++)
    img.px(x + hash(i, 1, 3) * 30, y + hash(i, 2, 3) * 14, "#ffffff");
  shape(
    img,
    (px, py) => {
      const dx = Math.abs(px - x - 15);
      const dy = py - y;
      return (
        (dy >= 2 && dy <= 13 && dx <= 3) ||
        (dy > 13 && dy <= 21 && dx <= 21 - dy)
      );
    },
    x + 4,
    y + 1,
    x + 26,
    y + 22,
    GOLD,
  );
  img.ring(x + 15, y + 24, 10, 4, "#f03020", 2);
  tank(img, x + 8, y + 19, "red", { L: 14, W: 10 });
}

/** The four Brick spells in hotkey order (Q, W, E, R). */
export const SPELL_ICONS: readonly IconDraw[] = [
  iconShockwave,
  iconRally,
  iconIronHide,
  iconOrbital,
];
