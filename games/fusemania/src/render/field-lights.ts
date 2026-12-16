import { COLUMNS, MARVELOUS, ROLL } from "../engine/view-kit.js";
import { placeLight } from "./feedback.js";
import { blit } from "./frame.js";
import { targetX } from "./mods.js";
import type { Pen } from "./pen.js";
import { HELD_BURST, TURNS, type Sprite } from "./sprites.js";
import { RAINBOW } from "./palette.js";

import type { Drawing } from "./field.js";
export const BURST_MS = 240,
  CORE_MS = 90,
  BLAST_MS = 320;

/**
 * The standing lights. A rider's place is a soft glow down both sides of its lanes: gold, silver, bronze, and violet
 * from fourth down. Closing in on the place ahead is a green glow at the top of the lanes; somebody closing in
 * from behind is a red one at the bottom. All of it is at the lanes' edges and under the notes, and fades and never
 * flashes: it is read out of the corner of the eye.
 */
export const PLACE_GLOWS = [
    "#ffd84a",
    "#e6f1ff",
    "#ff9a3d",
    "#8a5cff",
  ] as const,
  CHASE_GLOW = "#3dff7a",
  THREAT_GLOW = "#ff3b4f";
export const placeGlow = (place: number): string =>
  PLACE_GLOWS[placeLight(place)]!;
/** A glow is this many bands, each fainter than the one outside it; how far in the sides and the ends reach, in columns; and how strong each is at the edge. */
const GLOW_BANDS = 10,
  SIDE_REACH = 0.5,
  END_REACH = 1.1,
  SIDE_ALPHA = 0.5,
  END_ALPHA = 0.5;

type Box = { x: number; y: number; width: number; height: number };
function glow(
  g: Pen,
  color: string,
  alpha: number,
  { x, y, width, height }: Box,
  edge: "left" | "right" | "top" | "bottom",
) {
  const across = edge === "left" || edge === "right",
    fromStart = edge === "left" || edge === "top";
  if (alpha <= 0.01) return;
  g.fillStyle = color;
  const band = (across ? width : height) / GLOW_BANDS;
  for (let i = 0; i < GLOW_BANDS; i++) {
    const fade = 1 - i / GLOW_BANDS;
    g.globalAlpha = alpha * fade * fade;
    const at = fromStart ? i : GLOW_BANDS - 1 - i;
    if (across) g.fillRect(x + at * band, y, band, height);
    else g.fillRect(x, y + at * band, width, band);
  }
  g.globalAlpha = 1;
}

export function standing({
  frame,
  state,
  ox: x,
  top,
  width,
  height,
  col,
}: Drawing) {
  const g = frame.pen;
  const side = Math.min(col * SIDE_REACH, width / 4),
    end = Math.min(col * END_REACH, height / 4);
  // The sides, in the place's colour; after an overtake the old colour goes out as the new comes in.
  for (let light = 0; light < PLACE_GLOWS.length; light++) {
    const alpha = SIDE_ALPHA * (state.lights[light] ?? 0),
      color = PLACE_GLOWS[light]!;
    glow(g, color, alpha, { x, y: top, width: side, height }, "left");
    glow(
      g,
      color,
      alpha,
      { x: x + width - side, y: top, width: side, height },
      "right",
    );
  }
  glow(
    g,
    CHASE_GLOW,
    END_ALPHA * state.chase,
    { x, y: top, width, height: end },
    "top",
  );
  glow(
    g,
    THREAT_GLOW,
    END_ALPHA * state.threat,
    { x, y: top + height - end, width, height: end },
    "bottom",
  );
}

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t) * (1 - t);

/** A burst's arrow, turned to its column and scaled about the target. */
function flare(
  g: Pen,
  sprite: Sprite,
  { column, x, y }: Target,
  scale: number,
  alpha: number,
): void {
  blit(g, sprite, x, y, alpha, scale, TURNS[column]!);
}

interface Target {
  real: number;
  column: number;
  x: number;
  y: number;
}
function drawBurst(
  { g, set, songMs, state, calm, col }: Drawing,
  target: Target,
) {
  const { real, column, x, y } = target;
  const age = songMs - state.burstAt[real]!;
  if (age >= 0 && age < BURST_MS) {
    const judgment = state.burstJudgment[real]!,
      t = age / BURST_MS,
      fade = (1 - t) * (1 - t);
    if (calm) blit(g, set.glows[judgment]!, x, y, fade * 0.6, 1, 0);
    else {
      blit(g, set.glows[judgment]!, x, y, fade * 0.65, 1 + 0.4 * t, 0);
      flare(g, set.bursts[judgment]!, target, 1 + 0.6 * easeOut(t), fade);
      if (age < CORE_MS)
        flare(g, set.core, target, 1 + 0.15 * t, 1 - age / CORE_MS);
      if (judgment === MARVELOUS) {
        // A Marvelous shimmers through the other colours and throws sparks.
        flare(
          g,
          set.bursts[1 + (Math.floor(age / 40) % 4)]!,
          target,
          1 + 0.75 * easeOut(t),
          fade * 0.55,
        );
        const reach = col * (0.35 + 0.95 * easeOut(t));
        for (let spark = 0; spark < 6; spark++) {
          const angle = (spark * Math.PI) / 3 + column * 0.5;
          blit(
            g,
            set.spark,
            x + Math.cos(angle) * reach,
            y + Math.sin(angle) * reach,
            1 - t,
            1.1 - 0.5 * t,
            0,
          );
        }
      }
    }
  }
}

function drawHoldLight(
  { g, player, steps, set, songMs, calm }: Drawing,
  { real, x, y }: Target,
) {
  // A hold being kept glows on its target for as long as it is.
  const running = player.hold[real] ?? -1;
  if (
    running >= 0 &&
    steps &&
    ((player.let[real] ?? -1) < 0 || steps.notes[running]?.kind === ROLL)
  )
    blit(
      g,
      set.glows[6]!,
      x,
      y,
      calm ? 0.7 : 0.65 + 0.3 * Math.sin(songMs * 0.035),
      1,
      0,
    );
}

function drawHeldBurst(
  { g, set, songMs, state, calm }: Drawing,
  target: Target,
) {
  const { real, x, y } = target;
  const heldAge = songMs - state.heldAt[real]!;
  if (heldAge >= 0 && heldAge < BURST_MS) {
    const t = heldAge / BURST_MS,
      fade = (1 - t) * (1 - t);
    blit(g, set.glows[6]!, x, y, fade, calm ? 1 : 1 + 0.5 * t, 0);
    if (!calm)
      flare(g, set.bursts[HELD_BURST]!, target, 1 + 0.6 * easeOut(t), fade);
  }
}

export function drawTargets({
  g,
  frame,
  columns,
  mods,
  lane,
  calm,
  ox,
  player,
  starred,
  set,
}: Drawing) {
  // ---- the targets ----
  const part = frame.beat - Math.floor(frame.beat);
  const pulse = calm ? 0 : (1 - part) * (1 - part);
  for (let real = 0; real < COLUMNS; real++) {
    const column = columns[real]!;
    const x = ox + targetX(mods.flip, column, lane),
      y = lane.targetY;
    const down = player.down[real] === true;
    if (starred)
      blit(
        g,
        set.arrows[
          RAINBOW[(Math.floor(frame.beat * 2) + column) % RAINBOW.length]!
        ]![column]!,
        x,
        y,
        1,
        down && !calm ? 0.9 : 1,
        0,
      );
    else if (down) blit(g, set.lit[column]!, x, y, 1, calm ? 1 : 0.9, 0);
    else {
      blit(g, set.receptors[column]!, x, y, 1, 1, 0);
      // Brighter on the beat, fading to the next.
      blit(g, set.lit[column]!, x, y, pulse * 0.55, 1 + pulse * 0.05, 0);
    }
  }
  g.globalAlpha = 1;
}

export function drawFeedback(ctx: Drawing) {
  const { g, ox, width, columns, mineAge, state, set, calm, lane, mods } = ctx;
  const target: Target = { real: 0, column: 0, x: 0, y: lane.targetY };
  // ---- bursts on the targets, in added light ----
  g.globalCompositeOperation = "lighter";
  for (let real = 0; real < COLUMNS; real++) {
    const column = columns[real]!;
    const x = ox + targetX(mods.flip, column, lane);
    target.real = real;
    target.column = column;
    target.x = x;
    drawHoldLight(ctx, target);
    drawBurst(ctx, target);
    drawHeldBurst(ctx, target);
  }
  if (mineAge >= 0 && mineAge < BLAST_MS) {
    const t = mineAge / BLAST_MS;
    const x =
      state.mineColumn >= 0 && state.mineColumn < COLUMNS
        ? ox + targetX(mods.flip, columns[state.mineColumn]!, lane)
        : ox + width / 2;
    blit(
      g,
      set.blast,
      x,
      lane.targetY,
      1 - t,
      calm ? 1 : 0.7 + 1.3 * easeOut(t),
      0,
    );
    blit(
      g,
      set.glows[8]!,
      x,
      lane.targetY,
      (1 - t) * (1 - t),
      calm ? 1 : 1 + t,
      0,
    );
  }
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}
