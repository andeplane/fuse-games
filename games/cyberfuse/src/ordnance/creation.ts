// SPDX-License-Identifier: GPL-2.0-or-later
// Adapted in 2026 from Ronny Wester's C-Dogs. See REFERENCE.md and COPYING.
import { SUBPIXELS, wholeSubpixels } from "../fixed.js";
import { profiles, WEAPON_COUNT, type MuzzleShot } from "./profiles.js";
import type { ShotKind } from "./shot-checkpoint.js";
import type { Shot } from "./index.js";

export type Burst = "explosion" | "fire" | "poison" | "confuse";
type Random = () => number;

// The angle byte indexes a quarter-wave lookup table by quadrant.
const FULL_TURN = 256;
const HALF_TURN = FULL_TURN / 2;
const QUARTER_TURN = FULL_TURN / 4;
const HEADING_STEP = FULL_TURN / 8;
const ANGLE_MASK = FULL_TURN - 1;
const NORTH = FULL_TURN - QUARTER_TURN;

const sine = [
  0, 6, 12, 18, 25, 31, 37, 43, 49, 56, 62, 68, 74, 80, 86, 92, 97, 103, 109,
  115, 120, 126, 131, 136, 142, 147, 152, 157, 162, 167, 171, 176, 181, 185,
  189, 193, 197, 201, 205, 209, 212, 216, 219, 222, 225, 228, 231, 234, 236,
  238, 241, 243, 244, 246, 248, 249, 251, 252, 253, 254, 254, 255, 255, 255,
  256,
];
function sin(angle: number): number {
  const phase = angle & ANGLE_MASK;
  const index = phase & (QUARTER_TURN - 1);
  const magnitude = sine[phase & QUARTER_TURN ? QUARTER_TURN - index : index]!;
  return phase & HALF_TURN ? -magnitude : magnitude;
}
function vector(angle: number, speed: number): [number, number] {
  return [
    wholeSubpixels((speed * sin(angle + QUARTER_TURN)) / SUBPIXELS),
    wholeSubpixels((speed * Math.trunc((3 * sin(angle)) / 4)) / SUBPIXELS),
  ];
}
// Hand anchor + firing frame + muzzle + vertical projectile offset in PICS.C.
const muzzle = [
  [5, -4],
  [11, -3],
  [15, 3],
  [0, 8],
  [-6, 8],
  [-12, 6],
  [-15, -1],
  [-9, -7],
] as const;
function make(
  weapon: number,
  owner: string,
  x: number,
  y: number,
  kind: ShotKind,
): Shot {
  return {
    weapon,
    owner,
    x,
    y,
    kind,
    dx: 0,
    dy: 0,
    z: 0,
    dz: 0,
    age: 0,
    range: 0,
    power: 0,
    radiusX: 0,
    radiusY: 0,
    frame: 0,
    always: false,
    special: "none",
  };
}
function propel(
  s: Shot,
  angle: number,
  speed: number,
  range: number,
  power: number,
  radius = 0,
): Shot {
  [s.dx, s.dy] = vector(angle, speed);
  s.range = range;
  s.power = power;
  s.radiusX = s.radiusY = radius;
  return s;
}
function shift(s: Shot, stepsX: number, stepsY: number): Shot {
  s.x += stepsX * s.dx;
  s.y += stepsY * s.dy;
  return s;
}
function gas(
  weapon: number,
  owner: string,
  x: number,
  y: number,
  angle: number,
  speed: number,
  range: number,
  special: "poison" | "confuse",
) {
  const s = propel(
    make(weapon, owner, x, y, "gas"),
    angle,
    speed,
    range,
    0,
    10,
  );
  s.special = special;
  s.z = special === "confuse" ? 1 : 0;
  return shift(s, 6, 6);
}

function muzzleShots(
  launch: MuzzleShot,
  base: Shot,
  angle: number,
  dir: number,
  random: Random,
): Shot[] {
  const spread =
    launch.spread === "random" ? [(random() & 7) - 4] : (launch.spread ?? [0]);
  return spread.map((offset) => {
    const s = propel(
      { ...base },
      angle + offset,
      launch.speed,
      launch.range,
      launch.power,
      launch.radius,
    );
    s.z = 10;
    if (launch.frameFacing) s.frame = dir;
    if (launch.advance === "flame") {
      const [vx, vy] = vector(angle, SUBPIXELS);
      s.x += 4 * vx;
      s.y += 7 * vy;
    } else if (launch.advance === "petrifier") shift(s, 4, 7);
    if (launch.special) s.special = launch.special;
    return s;
  });
}

/** Fires from the actor's ground pivot. Results are newest first, as in the DOS mobile list. */
export function fireWeapon(
  weapon: number,
  owner: string,
  x: number,
  y: number,
  dir: number,
  random: Random,
) {
  if (
    !Number.isInteger(weapon) ||
    weapon < 0 ||
    weapon >= WEAPON_COUNT ||
    !Number.isInteger(dir) ||
    dir < 0 ||
    dir > 7
  )
    throw new RangeError("Invalid C-Dogs weapon or facing");
  const angle = (dir * HEADING_STEP + NORTH) & ANGLE_MASK;
  const [mx, my] = muzzle[dir]!;
  const { launch, lock, cost } = profiles[weapon]!;
  const shots: Shot[] = [];
  switch (launch.type) {
    case "contact":
      break;
    case "lob": {
      const s = propel(
        make(weapon, owner, x, y, launch.kind),
        angle,
        384,
        100,
        0,
      );
      s.dz = 24;
      shots.push(s);
      break;
    }
    case "placed": {
      const s = make(weapon, owner, x, y, launch.kind);
      s.range = launch.range;
      shots.push(s);
      break;
    }
    case "gas":
      shots.push(gas(weapon, owner, x + mx, y + my, angle, 384, 35, "poison"));
      break;
    case "muzzle":
      return {
        lock,
        cost,
        shots: muzzleShots(
          launch,
          make(weapon, owner, x + mx, y + my, launch.kind),
          angle,
          dir,
          random,
        ),
      };
  }

  return { lock, cost, shots };
}

/** Objects spawned by a broken barrel or a detonating projectile, in next-update order. */
export function burst(
  kind: Burst,
  owner: string,
  x: number,
  y: number,
  random: Random,
  weapon = 2,
): Shot[] {
  const result: Shot[] = [];
  if (kind === "explosion") {
    for (let ring = 0; ring < 3; ring++)
      for (let i = 0; i < 8; i++) {
        const s = propel(
          make(weapon, owner, x, y, "fireball"),
          i * HEADING_STEP + (ring === 1 ? HEADING_STEP / 2 : 0),
          SUBPIXELS,
          63,
          5,
          7,
        );
        s.radiusY = 5;
        shift(s, 2 - ring, 2 - ring);
        const speed = [1, 0.75, 0.5][ring]!;
        s.dx = wholeSubpixels(s.dx * SUBPIXELS * speed);
        s.dy = wholeSubpixels(s.dy * SUBPIXELS * speed);
        s.dz = [0, 8, 11][ring]!;
        s.age = -8 * ring;
        result.push(s);
      }
  } else if (kind === "fire") {
    for (let i = 0; i < 16; i++) {
      const s = make(weapon, owner, x, y, "firePatch");
      s.special = "flame";
      s.radiusX = s.radiusY = 5;
      s.power = 2;
      s.range = (30 + (random() % 8)) * 4;
      s.dx = (16 * (random() % 32) - 256) / 256;
      s.dy = (12 * (random() % 32) - 192) / 256;
      s.dz = 4 + (random() % 4);
      result.push(s);
    }
  } else {
    for (let i = 0; i < 8; i++) {
      // DOS C evaluates these call arguments right to left. The speed
      // expression in Gas is (256 + rand()) & 255.
      const range = (48 - (random() % 8)) * 4 - 1;
      const speed = (256 + random()) & 255;
      result.push(
        gas(weapon, owner, x, y, random() & ANGLE_MASK, speed, range, kind),
      );
    }
  }
  for (const s of result) s.always = true;
  return result.reverse();
}
export function detonate(s: Shot, random: Random): Shot[] {
  const rule = Number.isInteger(s.weapon)
    ? profiles[s.weapon]?.burst
    : undefined;
  if (rule !== "shrapnel")
    return burst(rule ?? "explosion", s.owner, s.x, s.y, random, s.weapon);
  return Array.from({ length: 16 }, (_, i) => {
    const p = propel(
      make(6, s.owner, s.x, s.y, "bullet"),
      (15 - i) * 16,
      640,
      50,
      40,
    );
    p.z = 10;
    p.always = true;
    return p;
  });
}
