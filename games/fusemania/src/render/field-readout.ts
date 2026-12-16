import type { PlayerView } from "../engine/view.js";
import {
  COLUMNS,
  ITEM_KINDS,
  ITEM_MS,
  ITEM_NAMES,
  NO_ITEM,
  SHIELD,
} from "../engine/view-kit.js";
import {
  blit,
  fitText,
  gapText,
  label,
  pressText,
  scoreText,
  type Frame,
} from "./frame.js";
import { TARGET_INSET, type Field } from "./layout.js";
import {
  GOLD,
  LINE,
  MUTED,
  PINK,
  TEXT,
  WHITE,
  placeName,
  slotColor,
} from "./palette.js";
import { itemColor } from "./sprites.js";
import type { FieldInfo } from "./field.js";
/** Space reserved for the field readout below feedback. */
const WARN_AT = 4.05;

/** The band over the lanes: place and name, the chart, the score and how far ahead or behind. */
export function header(
  frame: Frame,
  field: Field,
  player: PlayerView,
  info: FieldInfo,
  doubled: boolean,
): void {
  const g = frame.pen,
    unit = frame.unit,
    col = field.col,
    width = col * COLUMNS;
  const size = Math.round(
    Math.max(7 * unit, Math.min(col * 0.19, field.headerHeight * 0.34)),
  );
  const left = field.x + Math.round(col * 0.08),
    right = field.x + width - Math.round(col * 0.08);
  const chars = Math.floor((right - left) / size);
  const first = field.top + field.headerHeight * 0.3,
    second = field.top + field.headerHeight * 0.76;
  const placed = frame.multi ? 4 : 0;
  const chart = info.chart.length + 1 <= chars - placed - 4 ? info.chart : "";
  let x = left;
  if (frame.multi) {
    label(
      g,
      placeName(player.place),
      x,
      first,
      size,
      // The lead in gold, any other place in the rider's own colour.
      player.place === 1 ? GOLD : slotColor(player.slot),
      "left",
      size * 3,
    );
    x += size * 4;
  }
  label(
    g,
    fitText(
      info.texts.name,
      info.name,
      chars - placed - (chart ? chart.length + 1 : 0),
    ),
    x,
    first,
    size,
    slotColor(player.slot),
    "left",
    Math.max(1, right - x),
  );
  if (chart)
    label(
      g,
      fitText(info.texts.chart, chart, chart.length),
      right,
      first,
      size,
      MUTED,
      "right",
      width,
    );
  label(
    g,
    scoreText(info.texts.score, player.rating),
    left,
    second,
    size,
    doubled ? GOLD : TEXT,
    "left",
    right - left,
  );
  if (doubled && chars >= 10)
    label(g, "x2", left + size * 7.5, second, size, GOLD, "left", size * 2);
  if (!Number.isNaN(info.gap) && info.gap !== 0 && chars >= 16)
    label(
      g,
      gapText(info.texts.gap, info.gap),
      right,
      second,
      size,
      info.gap < 0 ? PINK : GOLD,
      "right",
      size * 8,
    );
}

function readoutLayout(frame: Frame, field: Field) {
  const { unit } = frame;
  const { col } = field;
  const size = Math.round(Math.max(6 * unit, Math.min(10 * unit, col * 0.16)));
  const row = size + Math.round(9 * unit);
  const inside = field.hudAlign > 0;
  const align: CanvasTextAlign = inside ? "left" : "right";
  const x = field.hudX,
    way = inside ? 1 : -1;
  // Over the lanes a label is no wider than the field: an opponent's can be narrow.
  const span = inside
      ? Math.min(size * 9, col * COLUMNS - Math.round(col * 0.4))
      : size * 9,
    pitch = span + size;
  const height = field.laneBottom - field.laneTop;
  // Beside the field the labels are a column that starts level with the targets, where the eyes are. Over the lanes
  // they sit side by side at the far end, where the notes are still faint, and stay clear of the warning line.
  const across = inside
    ? Math.max(1, Math.floor((field.x + col * COLUMNS - x) / pitch))
    : 1;
  const rows = Math.floor(
    (inside ? height - col * (TARGET_INSET + WARN_AT + 0.35) : height / 2) /
      row,
  );
  if (rows < 1) return;
  const fromTop = inside ? frame.down : !frame.down;
  const step = fromTop ? row : -row;
  const y = fromTop
    ? field.laneTop + Math.round(row * 0.8)
    : field.laneBottom - Math.round(row * 0.8);
  return {
    size,
    row,
    inside,
    align,
    x,
    way,
    span,
    pitch,
    across,
    rows,
    step,
    y,
  };
}
type Readout = NonNullable<ReturnType<typeof readoutLayout>>;
function drawItem(
  frame: Frame,
  player: PlayerView,
  info: FieldInfo,
  { x, y, inside, rows, row, step, way, align, span, size }: Readout,
) {
  const { pen: g, unit, songMs } = frame;
  if (player.item > NO_ITEM && player.item < ITEM_KINDS) {
    // The icon, the item's name and the key that throws it: two rows beside the field, one line over the lanes,
    // where every row is a row less for the effects.
    const tall = !inside && rows >= 2;
    const side = (tall ? row * 2 : row) - Math.round(4 * unit);
    const icon = frame.icons.get(player.item, side);
    const centre = tall ? y + step / 2 : y;
    if (icon) blit(g, icon, x + (way * side) / 2, centre, 1, 1, 0);
    g.globalAlpha = 1;
    const text = x + way * (side + Math.round(5 * unit));
    label(
      g,
      ITEM_NAMES[player.item]!,
      text,
      tall && info.local ? centre - row * 0.42 : centre,
      size,
      itemColor(player.item),
      align,
      span,
    );
    if (info.local) {
      g.globalAlpha = frame.calm ? 1 : 0.65 + 0.35 * Math.sin(songMs * 0.012);
      label(
        g,
        pressText(info.texts.press, frame.itemKey),
        tall ? text : text + way * size * 10,
        tall ? centre + row * 0.42 : centre,
        size,
        WHITE,
        align,
        span + size * 6,
      );
      g.globalAlpha = 1;
    }
    return tall ? 2 : 1;
  }
  return 0;
}

/** The power-ups: what is in hand, and what the rider is under with how long each has left. */
export function readout(
  frame: Frame,
  field: Field,
  player: PlayerView,
  info: FieldInfo,
  shielded: boolean,
): void {
  const plan = readoutLayout(frame, field);
  if (!plan) return;
  let used = drawItem(frame, player, info, plan);
  const { size, span, x, step, way, align, pitch, across, rows } = plan;
  const { pen: g, unit, songMs } = frame;
  let y = plan.y + step * used;
  const bar = Math.max(2, Math.round(3 * unit));
  let place = 0;
  for (let i = -1; i < player.effects.length && used < rows; i++) {
    // The shield first, then each effect in force.
    let kind = SHIELD,
      left = 0;
    if (i < 0) {
      if (!shielded) continue;
      left = (player.shield - songMs) / (ITEM_MS[SHIELD] ?? 1);
    } else {
      const effect = player.effects[i]!;
      kind = effect[0];
      if (!(kind > NO_ITEM && kind < ITEM_KINDS)) continue;
      if (!(effect[1] <= songMs && songMs < effect[2])) continue;
      left = (effect[2] - songMs) / Math.max(1, effect[2] - effect[1]);
    }
    const color = itemColor(kind);
    const at = x + place * pitch;
    label(g, ITEM_NAMES[kind]!, at, y - bar, size, color, align, span);
    const from = way < 0 ? at - span : at,
      top = y + Math.round(size / 2);
    g.fillStyle = LINE;
    g.fillRect(from, top, span, bar);
    g.fillStyle = color;
    g.fillRect(
      from,
      top,
      Math.round(span * Math.max(0, Math.min(1, left))),
      bar,
    );
    if (++place >= across) {
      place = 0;
      y += step;
      used++;
    }
  }
}
