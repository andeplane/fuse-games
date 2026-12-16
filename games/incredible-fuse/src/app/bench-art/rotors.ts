import {
  CYAN,
  type Context,
  INK,
  type PartAppearance,
  type Point,
  STEEL,
  TAU,
  bladeWheel,
  bolt,
  box,
  circle,
  cogs,
  line,
  poly,
  roller,
} from "./canvas.js";

export function paintMouseWheel(
  c: Context,
  { tick, palette: { metal, dark } }: PartAppearance,
) {
  circle(c, 0, -3, 40, dark);
  c.save();
  c.translate(0, -3);
  c.rotate(tick * 0.1);
  for (let i = 0; i < 9; i++) {
    line(
      c,
      [
        [0, -8],
        [0, -38],
      ],
      STEEL,
      3,
    );
    c.rotate(TAU / 9);
  }
  c.restore();
  poly(
    c,
    [
      [0, 1],
      [-20, 43],
      [20, 43],
    ],
    metal,
  );
  bolt(c, 0, -3, 7);
}

export function paintPulley(
  c: Context,
  { tick, palette: { amber } }: PartAppearance,
) {
  poly(
    c,
    [
      [-14, -45],
      [14, -45],
      [23, -3],
      [-23, -3],
    ],
    amber,
  );
  roller(c, 0, 12, 31, tick * 0.1);
  bolt(c, 0, -34, 4);
}

export function paintWindmill(
  c: Context,
  { tick, palette: { metal, amber } }: PartAppearance,
) {
  poly(
    c,
    [
      [-6, -14],
      [8, -14],
      [17, 45],
      [-16, 45],
    ],
    metal,
  );
  c.save();
  c.translate(0, -11);
  c.rotate(tick * 0.12);
  for (let i = 0; i < 4; i++) {
    poly(
      c,
      [
        [0, 0],
        [-7, -33],
        [1, -38],
        [11, -16],
      ],
      amber,
    );
    c.rotate(Math.PI / 2);
  }
  c.restore();
  bolt(c, 0, -11, 6);
}

export function paintBelt(
  c: Context,
  { tick, active, palette: { metal, amber, dark } }: PartAppearance,
) {
  box(c, [-46, -42, 92, 82], 18, dark);
  for (const x of [-33, 33]) roller(c, x, 0, 12, tick * 0.14);
  box(c, [-46, -45, 92, 17], 5, amber);
  box(c, [-46, 28, 92, 11], 4, metal);
  for (let x = -39 + (tick % 9); x < 43; x += 9)
    line(
      c,
      [
        [x, -42],
        [x - 2, -32],
      ],
      INK,
      1.6,
    );
  line(
    c,
    [[-12, 0], [11, 0], ...(active ? [[4, -8] as Point] : [])],
    active ? CYAN : STEEL,
    4,
  );
}

export function paintFan(
  c: Context,
  { tick, palette: { metal, dark } }: PartAppearance,
) {
  box(c, [-32, 30, 66, 14], 4, metal);
  box(c, [-8, 9, 16, 24], 4, metal);
  circle(c, 0, -9, 37, dark, INK, 4);
  c.save();
  c.translate(0, -9);
  bladeWheel(c, tick * 0.3);
  c.restore();
  c.beginPath();
  c.arc(0, -9, 33, 0, TAU);
  c.strokeStyle = "#96b6bc9c";
  c.lineWidth = 1.8;
  c.stroke();
  for (const y of [-24, -9, 6])
    line(
      c,
      [
        [-29, y],
        [29, y],
      ],
      "#b5cecc8f",
      1.3,
    );
  line(
    c,
    [
      [30, 30],
      [43, 30],
      [37, 24],
    ],
    CYAN,
    2.5,
  );
}

export function paintGear(c: Context, { tick }: PartAppearance) {
  cogs(c, tick * 0.09);
}
