import type { PlayerView } from "../engine/view.js";
import {
  BOO,
  COLUMNS,
  DOUBLE,
  ITEM_KINDS,
  ITEM_NAMES,
  JUDGMENT_NAMES,
  MARVELOUS,
  MISS,
  PERFECT,
  STAR,
  isAttack,
  type Steps,
} from "../engine/view-kit.js";
import { covered } from "./chart.js";
import { LEAD_BANNER, NO_BANNER, type RiderFeedback } from "./feedback.js";
import {
  countText,
  label,
  outlined,
  type Frame,
  type RiderTexts,
} from "./frame.js";
import { laneOf, type Field } from "./layout.js";
import { modsAt, noMods, type LaneGeometry } from "./mods.js";
import {
  CYAN,
  GOLD,
  JUDGMENT_COLORS,
  MUTED,
  PINK,
  QUANT_COLORS,
  RAINBOW,
  RED,
  SHIMMER,
  COMBO_BLINK_DIM,
  comboBlink,
  comboColor,
  slotColor,
} from "./palette.js";
import { type SpriteSet } from "./sprites.js";
import { header, readout } from "./field-readout.js";
import { drawNotes } from "./field-notes.js";
import { standing, drawFeedback, drawTargets } from "./field-lights.js";
export {
  BURST_MS,
  CORE_MS,
  BLAST_MS,
  PLACE_GLOWS,
  CHASE_GLOW,
  THREAT_GLOW,
  placeGlow,
} from "./field-lights.js";

/**
 * Draws one rider's field: the lanes, the targets, every note in view, the bursts and words for what just happened,
 * and the power-ups in play. The notes are a pure function of the view and the song time; the bursts and pops play
 * from the moments `feedback.ts` stamped.
 */
export interface FieldInfo {
  name: string;
  chart: string;
  /** This device's own field: it gets the item prompt and the lead banner. */
  local: boolean;
  /** This device's own field with other riders' beside it: its lanes and frame are lit so it stands out. */
  marked: boolean;
  /** Where each column is drawn (`scramble.ts`): its own place, or another's on an opponent's field. */
  columns: readonly number[];
  texts: RiderTexts;
  /** The gap in score to the rider next to this one in the standings, or NaN to show none. */
  gap: number;
  banner: number;
  bannerAt: number;
  /** Light the lanes' edges with the rider's standing (`standing` below): its own field, or every field on a shared screen. */
  standing: boolean;
}

export const SHAKE_MS = 260,
  WORD_MS = 520,
  WORD_POP_MS = 80;
/** The combo is shown from here up. */
export const COMBO_FROM = 4;
const WARNINGS = ITEM_NAMES.map((name) => `INCOMING: ${name}`);
// The lanes' colour is opaque (the navy over the background, worked out once): an opaque fill is the cheapest there is.
const LANE = "#08132a",
  OWN_LANE = "#10214a",
  GUIDE = "rgba(54,84,119,0.4)",
  EDGE = "rgba(54,84,119,0.9)",
  DOUBLE_TINT = "rgba(255,228,107,0.1)";
const mods = noMods(),
  lane: LaneGeometry = {
    columnWidth: 1,
    targetY: 0,
    length: 1,
    runout: 1,
    windowMs: 1,
    down: false,
  };

export type Drawing = ReturnType<typeof prepareField>;
function prepareField(
  frame: Frame,
  set: SpriteSet,
  field: Field,
  player: PlayerView,
  steps: Steps | undefined,
  state: RiderFeedback,
  info: FieldInfo,
) {
  const g = frame.pen,
    col = field.col,
    unit = frame.unit,
    songMs = frame.songMs,
    calm = frame.calm,
    effects = player.effects,
    columns = info.columns;
  const width = col * COLUMNS;
  modsAt(effects, songMs, mods);
  laneOf(field, frame.speed, frame.down, lane);
  // A mine going off shakes this field and no other.
  let ox = field.x,
    oy = 0;
  const mineAge = songMs - state.mineAt;
  if (!calm && mineAge >= 0 && mineAge < SHAKE_MS) {
    const left = 1 - mineAge / SHAKE_MS;
    ox += Math.round(Math.sin(mineAge * 0.11) * col * 0.09 * left);
    oy = Math.round(Math.cos(mineAge * 0.13) * col * 0.06 * left);
  }
  lane.targetY += oy;
  const top = field.laneTop + oy,
    height = field.laneBottom - field.laneTop;
  const doubled = covered(effects, DOUBLE, songMs),
    starred = covered(effects, STAR, songMs),
    // 0 is "no shield", also before the song starts.
    shielded = player.shield !== 0 && player.shield > songMs;
  const thin = Math.max(1, Math.round(unit));

  const middle = ox + width / 2;
  const wordY = frame.down
    ? lane.targetY - col * 3.15
    : lane.targetY + col * 2.3;
  return {
    middle,
    wordY,
    warnY: wordY - col * 0.75,
    frame,
    g,
    set,
    field,
    player,
    steps,
    state,
    info,
    col,
    unit,
    songMs,
    calm,
    effects,
    columns,
    width,
    ox,
    top,
    height,
    doubled,
    starred,
    shielded,
    thin,
    mineAge,
    lane,
    mods,
  };
}

function drawLanes(ctx: Drawing) {
  const { frame, g, info, ox, top, width, height, thin, col, doubled } = ctx;
  // ---- the lanes ----
  g.globalAlpha = 1;
  g.fillStyle = info.marked ? OWN_LANE : LANE;
  g.fillRect(ox, top, width, height);
  g.fillStyle = GUIDE;
  for (let column = 1; column < COLUMNS; column++)
    g.fillRect(ox + column * col, top, thin, height);
  if (info.standing) standing(ctx);
  if (doubled) {
    g.fillStyle = DOUBLE_TINT;
    g.fillRect(ox, top, width, height);
    // A big faint "x2" at the far end, where the lanes are long enough to have room for it.
    if (height >= col * 8) {
      g.globalAlpha = 0.12;
      label(
        g,
        "x2",
        ox + width / 2,
        frame.down ? top + col * 1.3 : top + height - col * 1.3,
        col * 1.3,
        GOLD,
        "center",
        width,
      );
      g.globalAlpha = 1;
    }
  }
  if (mods.blackout > 0) {
    g.globalAlpha = 0.6 * mods.blackout;
    g.fillStyle = "#000000";
    g.fillRect(ox, top, width, height);
    g.globalAlpha = 1;
  }
}

function drawEdges({
  g,
  info,
  player,
  ox,
  top,
  width,
  height,
  col,
  thin,
  songMs,
  state,
  calm,
  doubled,
  starred,
  shielded,
}: Drawing) {
  // The border: red and flickering for a miss, gold while doubled, every colour while starred.
  const missAge = songMs - state.missAt;
  const missed =
    missAge >= 0 &&
    missAge < 220 &&
    (calm || Math.floor(missAge / 45) % 2 === 0);
  g.fillStyle = missed
    ? RED
    : starred
      ? QUANT_COLORS[RAINBOW[Math.floor(songMs / 120) % RAINBOW.length]!]!
      : doubled
        ? GOLD
        : info.marked
          ? slotColor(player.slot)
          : EDGE;
  const edge = missed || starred || doubled || info.marked ? thin * 2 : thin;
  g.fillRect(ox - edge, top, edge, height);
  g.fillRect(ox + width, top, edge, height);
  if (info.marked) {
    // The rider's own field is framed all round, in the rider's colour.
    g.fillRect(ox - edge, top - edge, width + 2 * edge, edge);
    g.fillRect(ox - edge, top + height, width + 2 * edge, edge);
  }
  if (shielded) {
    // The shield: a bubble round the whole field.
    const out = Math.round(col * 0.16);
    g.strokeStyle = CYAN;
    g.lineWidth = thin * 2;
    g.globalAlpha = calm ? 0.8 : 0.6 + 0.3 * Math.sin(songMs * 0.006);
    g.strokeRect(ox - out, top - out, width + 2 * out, height + 2 * out);
    g.globalAlpha *= 0.4;
    g.strokeRect(
      ox - out * 2,
      top - out * 2,
      width + 4 * out,
      height + 4 * out,
    );
    g.globalAlpha = 1;
  }
}

function drawJudgment(ctx: Drawing) {
  const { state, calm, songMs } = ctx;
  const judgment = state.popJudgment;
  let wordAge = songMs - state.popAt;
  if (wordAge < 0 && wordAge > -200) wordAge = 0;
  if (!(judgment >= 0 && wordAge >= 0 && wordAge < WORD_MS)) return;
  const fade = wordAge < 380 ? 1 : 1 - (wordAge - 380) / (WORD_MS - 380);
  const pop =
    calm || wordAge >= WORD_POP_MS ? 1 : 1.35 - (0.35 * wordAge) / WORD_POP_MS;
  drawWord(ctx, { wordAge, pop, fade, judgment });
  drawTiming(ctx);
  ctx.g.globalAlpha = 1;
}

function drawWord(
  { g, col, set, middle, wordY, calm, songMs, width }: Drawing,
  {
    wordAge,
    pop,
    fade,
    judgment,
  }: { wordAge: number; pop: number; fade: number; judgment: number },
) {
  const size = col * 0.4;
  if (!calm) {
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = fade * 0.6;
    g.drawImage(
      set.glows[judgment]!.canvas,
      middle - col * 2.3,
      wordY - col * 0.8,
      col * 4.6,
      col * 1.6,
    );
    g.globalCompositeOperation = "source-over";
  }
  // A miss flickers; a Marvelous shimmers.
  g.globalAlpha =
    judgment === MISS && !calm && Math.floor(wordAge / 50) % 2 === 1
      ? fade * 0.55
      : fade;
  const color =
    judgment === MARVELOUS && !calm
      ? SHIMMER[Math.floor(songMs / 45) % SHIMMER.length]!
      : JUDGMENT_COLORS[judgment]!;
  if (pop !== 1) g.setTransform(pop, 0, 0, pop, middle, wordY);
  outlined(
    g,
    JUDGMENT_NAMES[judgment]!,
    pop !== 1 ? 0 : middle,
    pop !== 1 ? 0 : wordY,
    size,
    color,
    width * 0.98,
  );
  if (pop !== 1) g.setTransform(1, 0, 0, 1, 0, 0);
}

function drawTiming({ g, state, col, width, middle, wordY }: Drawing) {
  const judgment = state.popJudgment;
  if (judgment >= PERFECT && judgment <= BOO && state.popOff !== 0)
    outlined(
      g,
      state.popOff < 0 ? "EARLY" : "LATE",
      middle,
      wordY - col * 0.44,
      col * 0.17,
      state.popOff < 0 ? "#7fd0ff" : "#ffb26b",
      width,
    );
}

function drawCombo({
  g,
  player,
  state,
  songMs,
  col,
  calm,
  set,
  info,
  width,
  middle,
  wordY,
}: Drawing) {
  const comboY = wordY + col * 0.85;
  if (player.combo >= COMBO_FROM) {
    const comboAge = songMs - state.comboAt,
      flashAge = songMs - state.comboFlashAt;
    const bump =
      !calm && comboAge >= 0 && comboAge < 110
        ? 1 + 0.25 * (1 - comboAge / 110)
        : 1;
    const flashing = !calm && flashAge >= 0 && flashAge < 500;
    // The combo blinks in the colour of the worst judgment in it; with reduced motion it holds that colour.
    const color = comboColor(player.worst);
    if (flashing) {
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 1 - flashAge / 500;
      g.drawImage(
        (set.glows[player.worst] ?? set.glows[1]!).canvas,
        middle - col * 1.6,
        comboY - col * 0.8,
        col * 3.2,
        col * 1.6,
      );
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
    }
    // Passing a hundred blinks faster for a moment.
    g.globalAlpha = calm
      ? 1
      : flashing
        ? Math.floor(flashAge / 60) % 2 === 0
          ? 1
          : COMBO_BLINK_DIM
        : comboBlink(songMs);
    outlined(
      g,
      countText(info.texts.combo, "", player.combo),
      middle,
      comboY,
      col * 0.44 * bump * (flashing ? 1.15 : 1),
      color,
      width,
    );
    g.globalAlpha = 1;
    outlined(g, "COMBO", middle, comboY + col * 0.42, col * 0.14, MUTED, width);
  }
  const brokenAge = songMs - state.brokenAt;
  if (brokenAge >= 0 && brokenAge < 450) {
    // The combo that was just lost falls away.
    g.globalAlpha = 1 - brokenAge / 450;
    outlined(
      g,
      countText(info.texts.broken, "", state.brokenCombo),
      middle,
      comboY + (calm ? 0 : (brokenAge / 450) * col * 0.6),
      col * 0.38,
      RED,
      width,
    );
    g.globalAlpha = 1;
  }
}

function drawWarning(ctx: Drawing) {
  const { g, state, songMs, col, calm, middle, warnY, width } = ctx;
  const blockedAge = songMs - state.blockedAt;
  if (blockedAge >= 0 && blockedAge < 900) {
    const pop = calm || blockedAge >= 90 ? 1 : 1.3 - (0.3 * blockedAge) / 90;
    g.globalAlpha = blockedAge < 650 ? 1 : 1 - (blockedAge - 650) / 250;
    outlined(g, "BLOCKED!", middle, warnY, col * 0.32 * pop, CYAN, width);
    g.globalAlpha = 1;
    return;
  }
  drawIncoming(ctx);
}

function incomingAttack({ effects, songMs }: Drawing) {
  // The attack that takes hold soonest: time to brace.
  let incoming = 0,
    soonest = Infinity;
  for (let i = 0; i < effects.length; i++) {
    const effect = effects[i]!;
    if (isAttack(effect[0]) && songMs < effect[1] && effect[1] < soonest) {
      soonest = effect[1];
      incoming = effect[0];
    }
  }
  return incoming;
}

function drawIncoming(ctx: Drawing) {
  const { g, calm, songMs, col, width, middle, warnY } = ctx;
  const incoming = incomingAttack(ctx);
  if (incoming > 0 && incoming < ITEM_KINDS) {
    g.globalAlpha = calm ? 1 : 0.75 + 0.25 * Math.sin(songMs * 0.025);
    outlined(
      g,
      WARNINGS[incoming]!,
      middle,
      warnY,
      Math.min(col * 0.28, (width * 0.98) / WARNINGS[incoming]!.length),
      PINK,
      width * 0.98,
    );
    g.globalAlpha = 1;
  }
}

function drawBanner({
  g,
  frame,
  songMs,
  col,
  calm,
  info,
  width,
  middle,
  warnY,
}: Drawing) {
  const bannerAge = songMs - info.bannerAt;
  if (
    info.local &&
    info.banner !== NO_BANNER &&
    bannerAge >= 0 &&
    bannerAge < 1300
  ) {
    const pop = calm || bannerAge >= 100 ? 1 : 1.4 - (0.4 * bannerAge) / 100;
    g.globalAlpha = bannerAge < 950 ? 1 : 1 - (bannerAge - 950) / 350;
    outlined(
      g,
      info.banner === LEAD_BANNER ? "YOU LEAD!" : "OVERTAKEN",
      middle,
      warnY + (frame.down ? -col * 0.7 : col * 0.7),
      col * 0.3 * pop,
      info.banner === LEAD_BANNER ? GOLD : PINK,
      width,
    );
    g.globalAlpha = 1;
  }
}

export function drawField(
  frame: Frame,
  set: SpriteSet,
  field: Field,
  player: PlayerView,
  steps: Steps | undefined,
  state: RiderFeedback,
  info: FieldInfo,
): void {
  const ctx = prepareField(frame, set, field, player, steps, state, info);
  const { doubled, shielded } = ctx;
  drawLanes(ctx);
  drawEdges(ctx);
  drawTargets(ctx);
  if (steps) drawNotes(ctx, steps);
  drawFeedback(ctx);
  // ---- the judgment word, the combo under it ----
  drawJudgment(ctx);
  drawCombo(ctx);
  drawWarning(ctx);
  drawBanner(ctx);
  header(frame, field, player, info, doubled);
  readout(frame, field, player, info, shielded);
}
