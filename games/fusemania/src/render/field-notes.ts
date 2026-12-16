import type { PlayerView } from "../engine/view.js";
import {
  COLUMNS,
  NO_ITEM,
  ROLL,
  TAP,
  MINES,
  STAR,
  itemNotes,
  turnedMine,
  wasHit,
  type StepNote,
  type Steps,
} from "../engine/view-kit.js";
import { covered, firstEndingAt, has, quantsOf } from "./chart.js";
import { blit, type Frame } from "./frame.js";
import {
  LAG_MS,
  aheadMs,
  behindMs,
  bends,
  blackoutAt,
  noPlacement,
  notePlacement,
  type LaneGeometry,
  type Mods,
} from "./mods.js";
import type { SpriteSet } from "./sprites.js";

/** A hold's body and core, then a roll's: at rest and while it is being kept. */
const HOLD_BODY = "rgba(22,201,235,0.62)",
  HOLD_LIVE = "rgba(140,246,255,0.95)",
  HOLD_CORE = "rgba(235,252,255,0.9)",
  ROLL_BODY = "rgba(255,138,46,0.66)",
  ROLL_LIVE = "rgba(255,196,110,0.96)",
  ROLL_CORE = "rgba(255,244,190,0.95)";
const BODY_EDGE = "rgba(3,9,25,0.85)";
const at = noPlacement();

interface NoteField {
  frame: Frame;
  set: SpriteSet;
  ox: number;
  player: PlayerView;
  columns: readonly number[];
  lane: LaneGeometry;
  mods: Mods;
}

interface Hold {
  head: number;
  from: number;
  to: number;
  live: boolean;
  alpha: number;
}

/** A hold's or roll's body from `from` to `to` milliseconds ahead of the target. */
function body(
  pass: NoteField,
  column: number,
  note: StepNote,
  hold: Hold,
): void {
  const {
    frame: { pen: g, songMs },
    ox,
    lane,
    mods,
  } = pass;
  const { from, to, live, alpha } = hold;
  if (to <= from || alpha <= 0.004) return;
  const col = lane.columnWidth;
  const roll = note.kind === ROLL;
  const stepMs = Math.max(
    1,
    (lane.windowMs * ((0.4 * col) / lane.length)) / (1 + mods.turbo),
  );
  const pieces = bends(mods)
    ? Math.max(1, Math.min(32, Math.ceil((to - from) / stepMs)))
    : 1;
  g.globalAlpha = alpha > 1 ? 1 : alpha;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  for (let piece = 0; piece <= pieces; piece++) {
    notePlacement(
      mods,
      column,
      from + ((to - from) * piece) / pieces,
      songMs,
      lane,
      at,
    );
    if (piece === 0) g.moveTo(ox + at.x, at.y);
    else g.lineTo(ox + at.x, at.y);
  }
  g.lineWidth = col * 0.66;
  g.strokeStyle = BODY_EDGE;
  g.stroke();
  g.lineWidth = col * 0.54;
  g.strokeStyle = roll
    ? live
      ? ROLL_LIVE
      : ROLL_BODY
    : live
      ? HOLD_LIVE
      : HOLD_BODY;
  g.stroke();
  g.lineWidth = Math.max(1, col * 0.13);
  if (!roll) {
    g.strokeStyle = HOLD_CORE;
    g.stroke();
    return;
  }
  rollCore(pass, column, hold, stepMs);
}

function rollCore(
  { frame: { pen: g, songMs }, ox, lane, mods }: NoteField,
  column: number,
  { from, to, head }: Hold,
  stepMs: number,
) {
  const col = lane.columnWidth;
  // A roll's core zigzags, each corner fixed to a moment of the roll so it scrolls with the body.
  const start = from - head,
    end = to - head,
    reach = col * 0.13;
  let step = stepMs;
  if ((end - start) / step > 48) step *= Math.ceil((end - start) / step / 48);
  let corner = Math.floor(start / step);
  g.beginPath();
  notePlacement(mods, column, from, songMs, lane, at);
  g.moveTo(ox + at.x + (corner & 1 ? reach : -reach), at.y);
  for (corner++; corner * step < end; corner++) {
    notePlacement(mods, column, head + corner * step, songMs, lane, at);
    g.lineTo(ox + at.x + (corner & 1 ? reach : -reach), at.y);
  }
  notePlacement(mods, column, to, songMs, lane, at);
  g.lineTo(ox + at.x + (corner & 1 ? reach : -reach), at.y);
  g.strokeStyle = ROLL_CORE;
  g.stroke();
}

function noteWindow(pass: NoteField, steps: Steps) {
  const { frame, set, lane, mods, player } = pass;
  const { songMs } = frame;
  const { effects } = player;
  // A lagged rider's notes are drawn for a moment that has already been heard.
  const drawMs = songMs - LAG_MS * mods.lag;
  const far = aheadMs(mods, lane),
    near = behindMs(mods, lane);
  const dark = 1 - 0.96 * blackoutAt(mods.blackout, frame.beat);
  const quants = quantsOf(steps);
  // In a battle the item notes are capsules while the rider's hand is empty.
  const carriers = frame.battle ? itemNotes(steps) : undefined;
  const items = player.item === NO_ITEM ? carriers : undefined;
  const mined = has(effects, MINES);
  const mineFrame = set.mines[Math.floor(frame.beat * 2) & 1]!;
  return {
    pass,
    steps,
    drawMs,
    far,
    near,
    dark,
    quants,
    carriers,
    items,
    mined,
    mineFrame,
  };
}
type NoteWindow = ReturnType<typeof noteWindow>;

function holdBody(
  window: NoteWindow,
  real: number,
  note: StepNote,
  held: boolean,
  lost: boolean,
) {
  const { pass, drawMs, far, near, dark } = window;
  const { player, mods, columns } = pass;
  const ahead = note.ms - drawMs;
  // A running hold shortens from the target; one let go dims; a missed or dropped one scrolls on.
  const kept = held && ((player.let[real] ?? -1) < 0 || note.kind === ROLL);
  body(pass, columns[real]!, note, {
    head: ahead,
    from: held ? 0 : Math.max(ahead, -near),
    to: Math.min(note.endMs - drawMs, far),
    live: kept,
    alpha:
      dark * (1 - 0.7 * mods.hidden) * (lost ? 0.3 : held && !kept ? 0.45 : 1),
  });
}

function drawArrow(
  window: NoteWindow,
  column: number,
  id: number,
  note: StepNote,
  lost: boolean,
) {
  const { pass, drawMs, dark, mined, carriers, mineFrame, items, quants } =
    window;
  const {
    frame,
    ox,
    lane,
    mods,
    player: { effects },
    set,
  } = pass;
  const { pen: g, songMs } = frame;
  const ahead = note.ms - drawMs;
  notePlacement(mods, column, ahead, songMs, lane, at);
  const alpha = at.alpha * dark * (lost ? 0.32 : 1);
  if (alpha <= 0.004) return;
  const sprite =
    mined &&
    note.kind === TAP &&
    covered(effects, MINES, note.ms) &&
    !covered(effects, STAR, note.ms) &&
    turnedMine(effects, frame.seed, id, note, carriers)
      ? mineFrame
      : items?.has(id)
        ? set.capsule
        : set.arrows[quants[id]!]![column]!;
  blit(g, sprite, ox + at.x, at.y, alpha, at.scale, at.rotation);
}

function drawLane(window: NoteWindow, real: number) {
  const { pass, steps, drawMs, near, far } = window;
  const { columns, player } = pass;
  const notes = steps.notes,
    hits = player.hits;
  const column = columns[real]!;
  const ids = steps.lanes[real];
  if (!ids) return;
  const next = player.next[real] ?? 0,
    running = player.hold[real] ?? -1;
  const first = firstEndingAt(notes, ids, drawMs - near);
  let last = first;
  while (last < ids.length && notes[ids[last]!]!.ms - drawMs <= far) last++;
  for (let i = last - 1; i >= first; i--) {
    const id = ids[i]!,
      note = notes[id]!;
    const hit = wasHit(hits, id),
      held = running === id;
    // Hit and done with: gone.
    if (i < next && hit && !held) continue;
    const lost = i < next && !hit;
    const ahead = note.ms - drawMs;
    if (note.kind !== TAP) {
      holdBody(window, real, note, held, lost);
      if (held) continue;
    }
    drawArrow(window, column, id, note, lost);
  }
}

function drawMines(window: NoteWindow, real: number) {
  const { pass, steps, drawMs, near, far, dark, mineFrame } = window;
  const { columns, frame, player, ox, mods, lane } = pass;
  const { pen: g, songMs } = frame;
  const notes = steps.notes,
    hits = player.hits;
  const column = columns[real]!;
  const mines = steps.mines[real];
  if (mines)
    for (
      let i = firstEndingAt(notes, mines, drawMs - near);
      i < mines.length;
      i++
    ) {
      const id = mines[i]!,
        ahead = notes[id]!.ms - drawMs;
      if (ahead > far) break;
      if (wasHit(hits, id)) continue;
      notePlacement(mods, column, ahead, songMs, lane, at);
      blit(
        g,
        mineFrame,
        ox + at.x,
        at.y,
        at.alpha * dark,
        at.scale,
        at.rotation,
      );
    }
}

// ---- holds, notes and mines, the furthest first so the nearest is on top ----
export function drawNotes(pass: NoteField, steps: Steps) {
  const window = noteWindow(pass, steps);
  for (let real = 0; real < COLUMNS; real++) {
    drawLane(window, real);
    drawMines(window, real);
  }
  pass.frame.pen.globalAlpha = 1;
}
