import type { WorldView } from "../engine/view.js";
import { ITEM_NAMES, MINES, SHIELD } from "../engine/view-kit.js";
import {
  HIT_BLOCKED,
  HIT_MINE,
  rowOf,
  type Feedback,
  type RiderFeedback,
} from "./feedback.js";
import { blit, label, type Frame, type RiderTexts } from "./frame.js";
import { boxX, boxY, type Panel } from "./layout.js";
import {
  CYAN,
  GOLD,
  JUDGMENT_COLORS,
  ORANGE,
  PINK,
  SLOT_COLORS,
  WHITE,
  hexA,
  slotColor,
} from "./palette.js";
import { drawCompact, drawFull } from "./board-labels.js";

/**
 * The live leaderboard: a box per rider, the leader's first. A box slides to its new row when the order changes,
 * flashes in the colour of each judgment its rider gets, shakes when an attack lands, and an attack thrown runs as a
 * zap from the thrower's box to the victim's.
 */
export interface BoardInfo {
  names: readonly string[];
  chartNames: readonly string[];
  /** Each rider's session total before this song, by slot: a box adds the song's score to it. Empty for none. */
  totals: readonly number[];
  totalSongs: number;
  local: number;
  texts: readonly RiderTexts[];
}

/** How long a box flashes for a judgment, glows after rising, dims after being passed, and wears what hit it. */
export const FLASH_MS = 200,
  RISE_MS = 600,
  PASSED_MS = 500,
  HIT_MS = 800,
  ZAP_MS = 500;
const BOX = "rgba(8,19,39,0.94)",
  VEIL = "rgba(3,9,25,0.93)";
const DIM_SLOTS = SLOT_COLORS.map((color) => hexA(color, 0.5));
const HIT_LABELS = ITEM_NAMES.map((name) => `${name}!`);

function position(frame: Frame, panel: Panel, rider: RiderFeedback) {
  const { unit, songMs, calm } = frame;
  const width = panel.boxWidth,
    height = panel.boxHeight;
  const row = rowOf(rider, songMs);
  let x = boxX(panel, row),
    y = boxY(panel, row);
  const hitAge = songMs - rider.hitAt,
    missAge = songMs - rider.missAt;
  if (!calm) {
    // A hit shakes the box; a miss nudges it.
    if (hitAge >= 0 && hitAge < 420) {
      const left = (1 - hitAge / 420) * unit;
      x += Math.sin(hitAge * 0.12) * 5 * left;
      y += Math.cos(hitAge * 0.15) * 3 * left;
    } else if (missAge >= 0 && missAge < 160)
      x += Math.sin((missAge / 160) * Math.PI * 2) * 3 * unit;
  }
  x = Math.round(x);
  y = Math.round(y);
  const thin = Math.max(1, Math.round(unit));
  const pad = Math.round(9 * unit);
  const left = x + pad,
    right = x + width - Math.round(6 * unit);
  return { x, y, width, height, thin, pad, left, right };
}

export type Box = ReturnType<typeof position> & {
  player: WorldView["players"][number];
  rider: RiderFeedback;
  slot: number;
  local: boolean;
  color: string;
  texts: RiderTexts;
  info: BoardInfo;
  rising: boolean;
  dim: number;
};

function box(
  frame: Frame,
  panel: Panel,
  view: WorldView,
  slot: number,
  rider: RiderFeedback,
  info: BoardInfo,
): void {
  const player = view.players[slot];
  if (!player) return;
  const { songMs } = frame;
  const hitAge = songMs - rider.hitAt,
    riseAge = songMs - rider.roseAt,
    passedAge = songMs - rider.passedAt;
  const local = slot === info.local;
  const color = slotColor(slot);
  const dim =
    passedAge >= 0 && passedAge < PASSED_MS
      ? 0.55 + 0.45 * (passedAge / PASSED_MS)
      : 1;
  const rising = riseAge >= 0 && riseAge < RISE_MS;
  const box: Box = {
    ...position(frame, panel, rider),
    player,
    rider,
    slot,
    local,
    color,
    texts: info.texts[slot]!,
    info,
    rising,
    dim,
  };
  drawBox(frame, box);
  if (panel.strip) drawCompact(frame, box);
  else drawFull(frame, box);
  if (hitAge >= 0 && hitAge < HIT_MS) drawHit(frame, panel, box);
  frame.pen.globalAlpha = 1;
}

function drawBox({ pen: g, calm, songMs }: Frame, box: Box) {
  const { width, height, x, y, thin, slot, rider, color, rising, dim, local } =
    box;
  const flashAge = songMs - rider.popAt,
    riseAge = songMs - rider.roseAt;
  // The one just passed dims for a moment.
  g.globalAlpha = dim;
  g.fillStyle = BOX;
  g.fillRect(x, y, width, height);
  g.fillStyle = color;
  g.fillRect(x, y, thin * 3, height);
  // Every judgment flashes the box in its colour.
  if (rider.popJudgment >= 0 && flashAge >= 0 && flashAge < FLASH_MS) {
    g.globalAlpha = calm ? 0.2 : 0.42 * (1 - flashAge / FLASH_MS);
    g.fillStyle = JUDGMENT_COLORS[rider.popJudgment]!;
    g.fillRect(x, y, width, height);
    g.globalAlpha = dim;
  }
  g.lineWidth = local || rising ? thin * 2 : thin;
  g.strokeStyle = rising
    ? WHITE
    : local
      ? color
      : DIM_SLOTS[slot % DIM_SLOTS.length]!;
  g.strokeRect(x, y, width, height);
  if (rising && !calm) {
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 1 - riseAge / RISE_MS;
    g.lineWidth = thin * 4;
    g.strokeStyle = GOLD;
    g.strokeRect(x, y, width, height);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = dim;
  }
}

function drawHit(frame: Frame, panel: Panel, box: Box) {
  const { pen: g, unit } = frame;
  const { x, y, width, height, thin, pad, rider } = box;
  const hitAge = frame.songMs - rider.hitAt;
  // What just hit: its name over the box.
  g.globalAlpha = hitAge < HIT_MS - 200 ? 1 : (HIT_MS - hitAge) / 200;
  g.fillStyle = VEIL;
  g.fillRect(x + thin * 3, y + thin, width - thin * 4, height - thin * 2);
  const kind = rider.hitKind;
  const size = Math.round(
    Math.max(6 * unit, Math.min(11 * unit, height / 4, (width - pad) / 11)),
  );
  // With room, its icon beside the name.
  const side = Math.round(Math.min(height * 0.5, 30 * unit));
  const icon = panel.strip
    ? undefined
    : frame.icons.get(
        kind === HIT_MINE ? MINES : kind === HIT_BLOCKED ? SHIELD : kind,
        side,
      );
  if (icon) {
    const shown = g.globalAlpha;
    blit(g, icon, x + pad + side / 2, y + height / 2, shown, 1, 0);
    g.globalAlpha = shown;
  }
  label(
    g,
    kind === HIT_MINE
      ? "MINE!"
      : kind === HIT_BLOCKED
        ? "BLOCKED!"
        : (HIT_LABELS[kind] ?? "HIT!"),
    x + width / 2 + (icon ? side / 2 : 0),
    y + height / 2,
    size,
    kind === HIT_MINE ? ORANGE : kind === HIT_BLOCKED ? CYAN : PINK,
    "center",
    width - pad,
  );
}

/** An attack on its way: a line from the thrower's box to the victim's, with a spark running along it. */
function zap(
  frame: Frame,
  panel: Panel,
  feedback: Feedback,
  victim: RiderFeedback,
  slot: number,
): void {
  const age = frame.songMs - victim.zapAt;
  const thrower = feedback.riders[victim.zapBy];
  if (!(age >= 0 && age < ZAP_MS) || !thrower || victim.zapBy === slot) return;
  const g = frame.pen,
    unit = frame.unit;
  const from = rowOf(thrower, frame.songMs),
    to = rowOf(victim, frame.songMs);
  const out = Math.round(9 * unit);
  // Three legs: out of the thrower's box, along the gutter, into the victim's.
  let x0: number, y0: number, x1: number, y1: number, x2: number, y2: number;
  let x3: number, y3: number;
  if (panel.strip) {
    x0 = x1 = boxX(panel, from) + panel.boxWidth / 2;
    x2 = x3 = boxX(panel, to) + panel.boxWidth / 2;
    y0 = y3 = panel.y + panel.boxHeight;
    y1 = y2 = y0 + out * 0.6;
  } else {
    y0 = y1 = boxY(panel, from) + panel.boxHeight / 2;
    y2 = y3 = boxY(panel, to) + panel.boxHeight / 2;
    x0 = x3 = panel.x;
    x1 = x2 = x0 - out;
  }
  const t = age / ZAP_MS;
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = 1 - t * t;
  g.strokeStyle = PINK;
  g.lineWidth = Math.max(2, Math.round(2 * unit));
  g.lineJoin = "round";
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.lineTo(x2, y2);
  g.lineTo(x3, y3);
  g.stroke();
  if (!frame.calm) {
    const first = Math.abs(x1 - x0) + Math.abs(y1 - y0),
      second = Math.abs(x2 - x1) + Math.abs(y2 - y1),
      third = Math.abs(x3 - x2) + Math.abs(y3 - y2);
    let run = Math.min(1, t * 1.7) * (first + second + third);
    let x = x3,
      y = y3;
    if (run <= first) {
      const part = first > 0 ? run / first : 0;
      x = x0 + (x1 - x0) * part;
      y = y0 + (y1 - y0) * part;
    } else if ((run -= first) <= second) {
      const part = second > 0 ? run / second : 0;
      x = x1 + (x2 - x1) * part;
      y = y1 + (y2 - y1) * part;
    } else if ((run -= second) <= third) {
      const part = third > 0 ? run / third : 0;
      x = x2 + (x3 - x2) * part;
      y = y2 + (y3 - y2) * part;
    }
    const dot = Math.round(6 * unit);
    g.fillStyle = WHITE;
    g.fillRect(Math.round(x - dot / 2), Math.round(y - dot / 2), dot, dot);
  }
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}

export function drawBoard(
  frame: Frame,
  panel: Panel,
  view: WorldView,
  feedback: Feedback,
  info: BoardInfo,
): void {
  const riders = feedback.riders,
    songMs = frame.songMs;
  // The riser is drawn last, on top of the box it is passing.
  for (let pass = 0; pass < 2; pass++)
    for (let slot = 0; slot < riders.length; slot++) {
      const rider = riders[slot]!;
      const rising =
        songMs - rider.roseAt >= 0 && songMs - rider.roseAt < RISE_MS;
      if (rising === (pass === 1)) box(frame, panel, view, slot, rider, info);
    }
  for (let slot = 0; slot < riders.length; slot++)
    zap(frame, panel, feedback, riders[slot]!, slot);
}
