import { ITEM_KINDS, NO_ITEM, SHIELD } from "../engine/view-kit.js";
import { COMBO_FROM } from "./field.js";
import {
  blit,
  countText,
  fitText,
  label,
  scoreText,
  totalText,
  type Frame,
} from "./frame.js";
import {
  GOLD,
  GREEN,
  INK,
  MUTED,
  RED,
  TEXT,
  WHITE,
  comboColor,
  placeName,
} from "./palette.js";
import type { Box } from "./board.js";
interface Rows {
  first: number;
  second: number;
  third: number;
  size: number;
  chars: number;
}
export function drawCompact({ pen: g, unit }: Frame, box: Box) {
  const {
    width,
    height,
    y,
    pad,
    left,
    right,
    player,
    slot,
    info,
    rider,
    local,
    texts,
    color,
  } = box;
  // Compact: place and name, then the score.
  const size = Math.round(
    Math.max(5 * unit, Math.min(8 * unit, (width - pad * 1.6) / 8)),
  );
  const chars = Math.floor((right - left) / size);
  label(
    g,
    placeName(player.place),
    left,
    y + height * 0.3,
    size,
    player.place === 1 ? GOLD : MUTED,
    "left",
    size * 3,
  );
  label(
    g,
    fitText(texts.boxName, info.names[slot] ?? "", chars - 4),
    left + size * 4,
    y + height * 0.3,
    size,
    local ? WHITE : color,
    "left",
    Math.max(1, right - left - size * 4),
  );
  label(
    g,
    scoreText(texts.boxScore, Math.round(rider.score)),
    left,
    y + height * 0.72,
    size,
    TEXT,
    "left",
    right - left,
  );
  if (player.combo >= COMBO_FROM && chars >= 12)
    label(
      g,
      countText(texts.boxCombo, "x", player.combo),
      right,
      y + height * 0.72,
      size,
      comboColor(player.worst),
      "right",
      size * 4,
    );
}

export function drawFull(frame: Frame, box: Box) {
  const { height, width, left, right, y } = box;
  const { unit } = frame;
  const size = Math.round(
    Math.max(6 * unit, Math.min(10 * unit, height / 7.2, width / 24)),
  );
  const chars = Math.floor((right - left) / size);
  const first = y + height * 0.22,
    second = y + height * 0.52,
    third = y + height * 0.82;
  const rows = { first, second, third, size, chars };
  drawName(frame, box, rows);
  drawScore(frame, box, rows);
  drawCombos(frame, box, rows);
  drawEffects(frame, box, rows);
}
function drawName({ pen: g }: Frame, box: Box, { first, size, chars }: Rows) {
  const { local, info, slot, player, left, right, texts, color } = box;
  // The first line: place, name, and at the right the chart and the rider's own tag, as far as they fit.
  const tag = local ? 4 : 0;
  const chart = info.chartNames[slot] ?? "";
  const charted = chart.length > 0 && chars - 4 - tag - (chart.length + 1) >= 6;
  label(
    g,
    placeName(player.place),
    left,
    first,
    size,
    player.place === 1 ? GOLD : MUTED,
    "left",
    size * 3,
  );
  label(
    g,
    fitText(
      texts.boxName,
      info.names[slot] ?? "",
      chars - 4 - tag - (charted ? chart.length + 1 : 0),
    ),
    left + size * 4,
    first,
    size,
    color,
    "left",
    Math.max(1, right - left - size * 4),
  );
  if (charted)
    label(
      g,
      fitText(texts.boxChart, chart, chart.length),
      right - size * tag,
      first,
      size,
      MUTED,
      "right",
      size * chart.length,
    );
  if (local) {
    // The rider's own box wears a tag.
    g.fillStyle = color;
    g.fillRect(right - size * 3.4, first - size * 0.8, size * 3.4, size * 1.6);
    label(g, "YOU", right - size * 1.7, first, size, INK, "center", size * 3);
  }
}

function drawScore(frame: Frame, box: Box, { second, size }: Rows) {
  const { unit, pen: g } = frame;
  const { rising, left, right, texts, rider, height, player, dim } = box;
  if (rising) {
    // Going up: an arrowhead after the score.
    const tip = left + size * 10.5;
    g.fillStyle = GREEN;
    g.beginPath();
    g.moveTo(tip, second - size * 0.7);
    g.lineTo(tip + size * 0.7, second + size * 0.5);
    g.lineTo(tip - size * 0.7, second + size * 0.5);
    g.closePath();
    g.fill();
  }
  label(
    g,
    scoreText(texts.boxScore, Math.round(rider.score)),
    left,
    second,
    Math.round(size * 1.25),
    TEXT,
    "left",
    right - left,
  );
  // The power-up in hand, at the right.
  const side = Math.round(Math.min(height * 0.36, 28 * unit));
  if (player.item > NO_ITEM && player.item < ITEM_KINDS) {
    const icon = frame.icons.get(player.item, side);
    if (icon) blit(g, icon, right - side / 2, second, dim, 1, 0);
    g.globalAlpha = dim;
  }
}

function drawCombos(
  { pen: g, songMs, calm }: Frame,
  box: Box,
  { third, size, chars }: Rows,
) {
  const { left, right, texts, rider, player, info, slot, dim } = box;
  label(
    g,
    countText(texts.boxCombo, "x", player.combo),
    left,
    third,
    size,
    player.combo >= COMBO_FROM ? comboColor(player.worst) : MUTED,
    "left",
    size * 5,
  );
  // In a session the box's last line ends in the rider's total, this song's score so far included.
  const base = info.totals[slot];
  const total =
    base !== undefined && chars >= 22
      ? totalText(
          texts.boxTotal,
          (base + Math.round(rider.score)) / info.totalSongs,
        )
      : "";
  if (total)
    label(g, total, right, third, size, TEXT, "right", size * total.length);
  if (chars >= (total ? 14.5 + total.length : 13))
    label(
      g,
      countText(texts.boxBest, "MAX ", player.best),
      left + size * 5.5,
      third,
      size,
      MUTED,
      "left",
      size * 8,
    );
  const brokenAge = songMs - rider.brokenAt;
  if (brokenAge >= 0 && brokenAge < 500) {
    // The combo that was just lost drops away.
    g.globalAlpha = dim * (1 - brokenAge / 500);
    label(
      g,
      countText(texts.boxBroken, "x", rider.brokenCombo),
      left,
      third + (calm ? 0 : (brokenAge / 500) * size * 1.2),
      size,
      RED,
      "left",
      size * 5,
    );
    g.globalAlpha = dim;
  }
}

function drawEffects(frame: Frame, box: Box, { third, size, chars }: Rows) {
  const { left, right, thin, dim, player } = box;
  const { pen: g, songMs } = frame;
  // What the rider is under, as small icons; with none, the chart it plays.
  const small = Math.round(size * 1.7);
  // As many as fit beside the combos.
  const fit = Math.min(
    4,
    Math.floor(
      (right - left - size * (chars >= 13 ? 13 : 5.5)) / (small + thin),
    ),
  );
  let at = right - small / 2,
    shown = 0;
  for (let i = -1; i < player.effects.length && shown < fit; i++) {
    let kind = SHIELD;
    if (i < 0) {
      if (!(player.shield !== 0 && player.shield > songMs)) continue;
    } else {
      const effect = player.effects[i]!;
      kind = effect[0];
      if (!(effect[1] <= songMs && songMs < effect[2])) continue;
    }
    const icon = frame.icons.get(kind, small);
    if (!icon) continue;
    blit(g, icon, at, third, dim, 1, 0);
    at -= small + thin;
    shown++;
  }
  g.globalAlpha = dim;
}
