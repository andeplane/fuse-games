import type { RiderView, WorldView } from "../../engine/view.js";
import { DUCK_H, STAND_H } from "../../engine/view-kit.js";
import {
  GATE,
  INK,
  PIXEL_FONT,
  TEXT_DIM,
  WHITE,
  hexA,
  laneColor,
  laneDeep,
  laneLight,
} from "../palette.js";
import { clamp01 } from "../scoreboard.js";
import { sx, laneY, Y_SCALE, PX } from "./projection.js";

/** What the renderer remembers of a rider between frames: all of it cosmetic. */
export interface Puppet {
  squash: number;
  flash: number;
  cheer: number;
  spin: number;
}

interface Pose {
  legs: number;
  torso: number;
  arms: "down" | "up" | "fore" | "flail";
  step: number;
  white: number;
}
type Pixel = (
  col: number,
  row: number,
  w: number,
  h: number,
  fill: string,
) => void;
function arms(
  r: Pixel,
  kind: Pose["arms"],
  {
    shoulder,
    deep,
    light,
    now,
  }: { shoulder: number; deep: string; light: string; now: number },
) {
  if (kind === "down") {
    r(-5, shoulder - 5, 2, 5, deep);
    r(3, shoulder - 5, 2, 5, deep);
  } else if (kind === "up") {
    r(-5, shoulder - 1, 2, 6, deep);
    r(3, shoulder - 1, 2, 6, deep);
    r(-5, shoulder + 4, 2, 1, light);
    r(3, shoulder + 4, 2, 1, light);
  } else if (kind === "fore") {
    r(3, shoulder - 2, 4, 2, deep);
    r(-5, shoulder - 3, 2, 3, deep);
  } else {
    const wave = Math.floor(now / 80) % 2;
    r(-6, shoulder - (wave ? 1 : 4), 3, 2, deep);
    r(3, shoulder - (wave ? 4 : 1), 3, 2, deep);
  }
}
// ---- a rider: a little pixel figure with a fuse on its helmet ----
const figure = (
  c: CanvasRenderingContext2D,
  slot: number,
  pose: Pose,
  now: number,
) => {
  const tone = (color: string) =>
    pose.white > 0 && Math.floor(now / 50) % 2 ? WHITE : color;
  const main = tone(laneColor(slot)),
    light = tone(laneLight(slot)),
    deep = tone(laneDeep(slot));
  const r = (col: number, row: number, w: number, h: number, fill: string) => {
    c.fillStyle = fill;
    c.fillRect(col * PX, -(row + h) * PX, w * PX, h * PX);
  };
  const legs = pose.legs,
    a = pose.step > 0 ? 1 : 0,
    b = pose.step < 0 ? 1 : 0;
  // Legs and boots; a step lifts one foot.
  r(-3, a, 2, legs - a, deep);
  r(1, b, 2, legs - b, deep);
  r(-3, a, 3, 1, light);
  r(1, b, 3, 1, light);
  const waist = legs;
  r(-3, waist, 6, pose.torso, main);
  r(-3, waist, 6, 1, deep);
  if (pose.torso >= 4) r(0, waist + pose.torso - 3, 2, 2, light);
  const shoulder = waist + pose.torso;
  arms(r, pose.arms, { shoulder, deep, light, now });
  // The helmet, its visor facing the surges, and the fuse on top.
  r(-4, shoulder, 8, 6, main);
  r(-3, shoulder + 6, 6, 1, main);
  r(-4, shoulder, 8, 1, deep);
  r(0, shoulder + 2, 4, 3, INK);
  r(1, shoulder + 3, 3, 1, light);
  r(-2, shoulder + 7, 1, 2, light);
  r(
    -2,
    shoulder + 9,
    1,
    1,
    Math.floor(now / 120 + slot) % 2 ? "#ffe46b" : WHITE,
  );
};

function airPose(each: RiderView): { pose: Pose; lean: number } {
  // Rising: knees up and arms high. Falling or diving: stretched out, arms down.
  const pose: Pose =
    each.vy > 0.5
      ? { legs: 4, torso: 7, arms: "up", step: 0, white: 0 }
      : {
          legs: 7,
          torso: 7,
          arms: each.vy < -6 ? "down" : "up",
          step: 0,
          white: 0,
        };
  const lean = each.vy < -6 ? 0.18 : -0.06;
  return { pose, lean };
}
function poseFor(
  each: RiderView,
  p: Puppet,
  { now, won }: { now: number; won: boolean },
) {
  let pose: Pose;
  let lean = 0;
  if (each.out) {
    pose = { legs: 6, torso: 7, arms: "flail", step: 0, white: p.flash };
    lean = -p.spin;
  } else if (each.reeling) {
    pose = { legs: 6, torso: 7, arms: "flail", step: 0, white: 1 };
    lean = -0.5;
  } else if (each.air) {
    return airPose(each);
  } else if (each.duck) {
    pose = { legs: 2, torso: 3, arms: "fore", step: 0, white: 0 };
  } else if (won || p.cheer > 0.5) {
    pose = { legs: 7, torso: 7, arms: "up", step: 0, white: 0 };
  } else if (Math.abs(each.x - each.foothold) > 1.5) {
    pose = {
      legs: 7,
      torso: 7,
      arms: "down",
      step: Math.floor(now / 110) % 2 ? 1 : -1,
      white: 0,
    };
    lean = 0.1;
  } else {
    pose = { legs: 7, torso: 7, arms: "down", step: 0, white: 0 };
  }
  return { pose, lean };
}
type Frame = {
  view: WorldView;
  now: number;
  dtMs: number;
  local: boolean;
  name: string;
  puppet: (slot: number) => Puppet;
};
function label(
  c: CanvasRenderingContext2D,
  each: RiderView,
  {
    view,
    local,
    name,
    x,
    y,
    up,
    hop,
  }: Pick<Frame, "view" | "local" | "name"> & {
    x: number;
    y: number;
    up: number;
    hop: number;
  },
) {
  // Above the head: the name (the local rider's with a marker) and the streak's pips.
  const head = y - up - hop - (each.duck ? DUCK_H : STAND_H) * Y_SCALE - 16;
  c.textAlign = "center";
  c.font = `8px ${PIXEL_FONT}`;
  c.fillStyle = local ? WHITE : hexA(laneLight(each.slot), 0.9);
  c.fillText(local ? `▼ ${name}` : name, x, head);
  if (view.recover && each.hits > 0) {
    const pips = view.streakFor;
    for (let i = 0; i < pips; i++) {
      c.fillStyle = i < each.streak ? GATE : hexA(TEXT_DIM, 0.5);
      c.fillRect(x - (pips * 7) / 2 + i * 7, head + 4, 5, 4);
    }
  }
}

export function rider(
  c: CanvasRenderingContext2D,
  each: RiderView,
  { view, now, dtMs, local, name, puppet }: Frame,
) {
  const lanes = view.riders.length,
    y = laneY(each.slot, lanes),
    x = sx(each.x, y);
  // A finished match no longer moves: whoever was still up stands on the deck for the result, not frozen mid-hop.
  if (view.phase === "over" && !each.out)
    each = { ...each, y: 0, vy: 0, air: false, duck: false };
  const p = puppet(each.slot);
  p.squash += (0 - p.squash) * clamp01(dtMs / 90);
  p.flash = Math.max(0, p.flash - dtMs / 420);
  p.cheer = Math.max(0, p.cheer - dtMs / 2600);
  const won =
    (view.phase === "break" && view.lastWinners.includes(each.slot)) ||
    (view.phase === "over" && view.winners.includes(each.slot));
  const up = each.y * Y_SCALE;
  // Over the pit a rider drops out of the picture and shrinks with the fall.
  const sunk = each.y < 0 ? clamp01(-each.y / 420) : 0;
  if (sunk >= 1) return;
  if (each.out) p.spin += dtMs / 110;
  else p.spin = 0;
  drawBody(c, each, { p, now, x, y, up, sunk, won, view, name, local });
}
interface Body extends Pick<Frame, "view" | "now" | "name" | "local"> {
  p: Puppet;
  x: number;
  y: number;
  up: number;
  sunk: number;
  won: boolean;
}
function drawBody(
  c: CanvasRenderingContext2D,
  each: RiderView,
  { p, now, x, y, up, sunk, won, view, name, local }: Body,
) {
  // The shadow stays on the deck and thins as the rider rises.
  if (each.x >= 0 && each.y >= 0) {
    const lift = clamp01(up / 130);
    c.fillStyle = hexA(INK, 0.5 - 0.3 * lift);
    c.beginPath();
    c.ellipse(x, y + 1, 17 - 7 * lift, 5 - 2 * lift, 0, 0, Math.PI * 2);
    c.fill();
  }
  const idle = Math.sin(now / 260 + each.slot * 1.9);
  const { pose, lean } = poseFor(each, p, { now, won });
  // Just struck and not yet fair game again: it blinks.
  const blink = each.safe && !each.reeling && Math.floor(now / 70) % 2 === 1;
  const bob = !each.air && !each.duck && !each.out ? Math.round(idle) : 0;
  const hop =
    won && !each.air ? Math.abs(Math.sin(now / 150 + each.slot)) * 10 : 0;
  c.save();
  c.translate(Math.round(x), Math.round(y - up - hop + bob));
  const scale = 1 - sunk * 0.6;
  c.scale(scale * (1 + p.squash * 0.18), scale * (1 - p.squash * 0.18));
  if (lean) {
    c.translate(0, -30);
    c.rotate(lean);
    c.translate(0, 30);
  }
  c.globalAlpha = (blink ? 0.45 : 1) * (1 - sunk);
  figure(c, each.slot, pose, now);
  c.restore();
  if (each.out) return;
  label(c, each, { view, local, name, x, y, up, hop });
}
