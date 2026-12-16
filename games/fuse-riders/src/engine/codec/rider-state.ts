import { MAX_RANGE_LEVEL } from "../bomb-launch.js";
import { MAX_PLAYERS } from "../tuning.js";
import {
  MAX_TRAIL_SEGMENTS,
  TRAIL_DECAY_PAUSE_TICKS,
  trailSegmentsConnect,
} from "../trail-lifecycle.js";
import { MAX_EXTRA_BOMBS } from "../launch-modifiers.js";
import { MAX_POWER_PICKUPS, POWER_TUNING } from "../power-progression.js";
import {
  AIM_SLOW_MAX_TICKS,
  AIM_SLOW_RAMP_TICKS,
  MAX_SPEED_EFFECT_STACK,
  isRiderColor,
  type GameState,
  type PlayerState,
} from "../game.js";
import {
  EFFECT_KINDS,
  effectsAreCanonical,
  type ActiveEffect,
} from "../effects.js";
import { WEAPON_KINDS } from "../weapons.js";
import { isAvatarId } from "../avatar-id.js";
import { GUN_AIM_MAX } from "../gun.js";
import {
  type Guard,
  record,
  integer,
  range,
  count,
  text,
  name,
  boolean,
  optional,
  array,
  shape,
  position,
} from "./guards.js";

export const MAX_CHECKPOINT_TRAILS = MAX_TRAIL_SEGMENTS;
const trail: Guard = (v) =>
  shape({
    x1: position,
    y1: position,
    x2: position,
    y2: position,
    createdTick: integer,
    expiresAtTick: integer,
    detached: optional(
      shape({ id: (v) => integer(v) && v !== 0, decayStartTick: integer }),
    ),
  })(v) &&
  record(v) &&
  (v.expiresAtTick as number) > (v.createdTick as number);
/** One entry per timed effect application; the ordering and per-kind bounds are checked with the game (`effectsAreCanonical`). */
const activeEffects: Guard = array(
  shape({
    kind: (v) =>
      typeof v === "string" && (EFFECT_KINDS as readonly string[]).includes(v),
    sinceTick: integer,
    untilTick: integer,
  } satisfies Record<keyof ActiveEffect, Guard>),
  EFFECT_KINDS.length * MAX_SPEED_EFFECT_STACK,
);
/** Each weapon at most once, in `WEAPON_KINDS` order, which is the order arming keeps. */
const armedWeapons: Guard = (v) =>
  Array.isArray(v) &&
  v.every(
    (kind, index) =>
      (WEAPON_KINDS as readonly unknown[]).includes(kind) &&
      (index === 0 ||
        WEAPON_KINDS.indexOf(v[index - 1]) < WEAPON_KINDS.indexOf(kind)),
  );
const playerFields = {
  id: text,
  name,
  slot: count(MAX_PLAYERS - 1),
  color: isRiderColor,
  avatarId: isAvatarId,
  connected: boolean,
  x: position,
  y: position,
  angle: range(-Math.PI * 2, Math.PI * 2),
  alive: boolean,
  roundWins: integer,
  bombReadyAtTick: integer,
  bombChargeStartedTick: optional(integer),
  gunAim: optional(range(-GUN_AIM_MAX, GUN_AIM_MAX)),
  armed: armedWeapons,
  extraBombs: count(MAX_EXTRA_BOMBS),
  fuseLevel: count(2),
  powerPickups: count(MAX_POWER_PICKUPS),
  reloadDurationTicks: (v) =>
    integer(v) &&
    range(POWER_TUNING.minReloadTicks, POWER_TUNING.baseReloadTicks)(v),
  aimSlowTicks: count(AIM_SLOW_RAMP_TICKS),
  aimSlowSpentTicks: count(AIM_SLOW_MAX_TICKS),
  effects: activeEffects,
  rangeLevel: count(MAX_RANGE_LEVEL),
  grip: boolean,
  drunkHeadingOffset: range(-Math.PI, Math.PI),
  shielded: boolean,
  trail: array(trail, MAX_CHECKPOINT_TRAILS),
} satisfies Record<keyof PlayerState, Guard>;
export const player = shape(playerFields);
function validPlayer(game: GameState, p: PlayerState): boolean {
  if (
    p.alive &&
    (!game.roundParticipants.has(p.id) || !game.matchStats.has(p.id))
  )
    return false;
  if (
    p.bombChargeStartedTick !== undefined &&
    p.bombChargeStartedTick > game.tick
  )
    return false;
  // A raised Gun sight is a held charge on a living rider; the rules never leave one anywhere else.
  if (
    p.gunAim !== undefined &&
    (!p.alive || p.bombChargeStartedTick === undefined)
  )
    return false;
  if (
    !effectsAreCanonical(p.effects, game.tick) ||
    p.trail.some((t) => t.createdTick > game.tick)
  )
    return false;
  return true;
}

type Segment = PlayerState["trail"][number];
function validDetached(
  game: GameState,
  segment: Segment,
  previous: Segment | undefined,
  pieceIds: Set<number>,
): boolean {
  const piece = segment.detached!;
  if (
    piece.id >= game.nextTrailPieceId ||
    piece.decayStartTick > game.tick + TRAIL_DECAY_PAUSE_TICKS ||
    piece.decayStartTick < segment.createdTick + TRAIL_DECAY_PAUSE_TICKS
  )
    return false;
  if (previous?.detached?.id === piece.id) {
    if (
      previous.detached.decayStartTick !== piece.decayStartTick ||
      !trailSegmentsConnect(previous, segment)
    )
      return false;
  } else {
    if (pieceIds.has(piece.id)) return false;
    pieceIds.add(piece.id);
  }
  return true;
}

function validTrail(
  game: GameState,
  p: PlayerState,
  pieceIds: Set<number>,
): boolean {
  let active = false;
  for (let i = 0; i < p.trail.length; i++) {
    const segment = p.trail[i]!,
      previous = p.trail[i - 1];
    if (previous && previous.createdTick > segment.createdTick) return false;
    const piece = segment.detached;
    if (!piece) {
      if (!p.alive) return false;
      active = true;
      continue;
    }
    if (active || !validDetached(game, segment, previous, pieceIds))
      return false;
  }
  return true;
}

export function validRiders(game: GameState): boolean {
  const slots = new Set<number>();
  // A colour is the rider's own rather than its seat's, and the fold keeps it unique: a restored room that seats two
  // riders in one colour never folded from a log this build would produce, so it is refused like any other bad state.
  // Heads are not checked here, because the rule that keeps them unique exempts the AI riders and a `GameState` alone
  // cannot tell an AI rider from a human; `decodeRoom` checks them where the room's bot list is in hand.
  const colors = new Set<string>();
  const pieceIds = new Set<number>();
  for (const [id, p] of game.players) {
    if (
      id !== p.id ||
      slots.has(p.slot) ||
      colors.has(p.color) ||
      !isRiderColor(p.color) ||
      !game.leaderboard.has(id)
    )
      return false;
    colors.add(p.color);
    slots.add(p.slot);
    if (!validPlayer(game, p) || !validTrail(game, p, pieceIds)) return false;
  }
  return true;
}
