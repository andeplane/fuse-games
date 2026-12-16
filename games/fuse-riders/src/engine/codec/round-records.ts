import { MAX_RANGE_LEVEL } from "../bomb-launch.js";
import { MAX_PLAYERS } from "../tuning.js";
import { parseCombat } from "../combat-stats.js";
import { POINT_UNIT } from "../leaderboard.js";
import { MAX_EXTRA_BOMBS, MAX_VOLLEY_BOMBS } from "../launch-modifiers.js";
import { MAX_POWER_PICKUPS } from "../power-progression.js";
import { type GameState } from "../game.js";
import { type MatchPlayerStatsState } from "../match-stats.js";
import { WEAPONS, type RoundShot } from "../shot-log.js";
import {
  MAX_MOMENTS_PER_KIND,
  MOMENT_KINDS,
  type Moment,
  type MomentKind,
} from "../moments.js";
import {
  type Guard,
  integer,
  range,
  count,
  text,
  name,
  boolean,
  optional,
  array,
  shape,
} from "./guards.js";

const statsFields = {
  combat: optional((v) => parseCombat(v) !== undefined),
  playerId: text,
  name,
  slot: count(MAX_PLAYERS - 1),
  color: text,
  roundsPlayed: integer,
  roundWins: integer,
  matchScoreUnits: integer,
  roundsDrawn: integer,
  survivalTicks: integer,
  longestSurvivalTicks: integer,
  distanceUnits: range(0, Number.MAX_SAFE_INTEGER),
  bombsPlaced: integer,
  bombsExploded: integer,
  eliminations: integer,
  deathsByCause: shape({
    wall: integer,
    trail: integer,
    explosion: integer,
    rider: integer,
  }),
  pickupsCollected: integer,
  powerPickups: integer,
  starPickups: integer,
  beerPickups: integer,
  inkPickups: integer,
  triplePickups: integer,
  fivePickups: integer,
  targetPickups: integer,
  shieldPickups: integer,
  portalPickups: integer,
  portalTransits: integer,
  invulnerableTicks: integer,
  wallBounces: integer,
  earlyExits: integer,
  currentRoundSurvivalTicks: integer,
} satisfies Record<keyof MatchPlayerStatsState, Guard>;
export const stats = shape(statsFields);
const momentFields = {
  kind: (v) => typeof v === "string" && MOMENT_KINDS.includes(v as MomentKind),
  round: (v) => integer(v) && (v as number) > 0,
  tick: integer,
  elapsed: integer,
  playerId: text,
  targetIds: array(text, MAX_PLAYERS - 1),
  value: integer,
} satisfies Record<keyof Moment, Guard>;
export const moment = shape(momentFields);
/** A rider dies once per round, so one pull can kill every other rider and no more. */
export const shotRecord = shape({
  shot: (v) => integer(v) && v !== 0,
  shooterId: text,
  weapon: (v) =>
    typeof v === "string" && (WEAPONS as readonly string[]).includes(v),
  elapsed: integer,
  bombs: (v) => count(MAX_VOLLEY_BOMBS)(v) && v !== 0,
  power: count(MAX_POWER_PICKUPS),
  extraBombs: count(MAX_EXTRA_BOMBS),
  fuseLevel: count(2),
  rangeLevel: count(MAX_RANGE_LEVEL),
  grip: boolean,
  kills: array(shape({ victimId: text, elapsed: integer }), MAX_PLAYERS - 1),
} satisfies Record<keyof RoundShot, Guard>);
function validStatistics(game: GameState): boolean {
  for (const [id, entry] of game.leaderboard) if (id !== entry.id) return false;
  for (const entry of game.matchStats.values())
    if (
      entry.combat &&
      Object.keys({ ...entry.combat.victims, ...entry.combat.killers }).some(
        (id) => !game.matchStats.has(id),
      )
    )
      return false;
  for (const [id, entry] of game.matchStats)
    if (
      id !== entry.playerId ||
      !game.leaderboard.has(id) ||
      entry.matchScoreUnits % POINT_UNIT !== 0 ||
      entry.matchScoreUnits > entry.roundsPlayed * MAX_PLAYERS * POINT_UNIT
    )
      return false;
  return true;
}
function validRoundClock(game: GameState): boolean {
  for (const [id, entry] of game.roundParticipants)
    if (
      id !== entry.id ||
      !game.matchStats.has(id) ||
      (entry.eliminatedAtTick !== undefined &&
        entry.eliminatedAtTick > game.tick)
    )
      return false;
  if (game.roundStartedTick !== undefined && game.roundStartedTick > game.tick)
    return false;
  if (
    ["countdown", "roundOver", "matchOver"].includes(game.phase) &&
    game.phaseEndsAtTick === undefined
  )
    return false;
  if (game.phase !== "lobby" && game.roundParticipants.size < 2) return false;
  if (game.phase === "playing" && game.roundStartedTick === undefined)
    return false;
  return true;
}
function validPlacements(game: GameState): boolean {
  if (
    new Set(game.matchFinishers).size !== game.matchFinishers.length ||
    game.matchFinishers.some((id) => !game.matchStats.has(id))
  )
    return false;
  if (game.phase !== "matchOver" && game.matchFinishers.length) return false;
  const placements = new Set<string>();
  for (const entry of game.roundPlacements) {
    if (
      !game.roundParticipants.has(entry.playerId) ||
      placements.has(entry.playerId)
    )
      return false;
    placements.add(entry.playerId);
  }
  if (
    game.roundWinnerId !== undefined &&
    !game.roundParticipants.has(game.roundWinnerId)
  )
    return false;
  if (
    game.matchWinnerId !== undefined &&
    !game.leaderboard.has(game.matchWinnerId)
  )
    return false;
  return true;
}
export function validShots(game: GameState): boolean {
  // Moments name riders by match statistics, which outlive a seat; the lobby has cleared both.
  if (
    game.phase === "lobby" &&
    (game.moments.length > 0 || game.shots.length > 0)
  )
    return false;
  // The round in play names issued pulls and seated riders. The decided round may outlive both — a new round restarts
  // bomb ids and the lobby clears match statistics — so it is held only to its own consistency and to the clock.
  if (
    !consistentShots(game.shots) ||
    game.shots.some(
      (shot) =>
        shot.shot >= game.nextBombId ||
        !game.matchStats.has(shot.shooterId) ||
        shot.kills.some((kill) => !game.matchStats.has(kill.victimId)),
    )
  )
    return false;
  return true;
}
export function validDecidedRound(game: GameState): boolean {
  const decided = game.decidedRound;
  if (
    decided &&
    (!consistentShots(decided.shots) ||
      decided.tick > game.tick ||
      (decided.matchId === game.matchId && decided.round > game.round))
  )
    return false;
  if (decided?.rating) {
    const { standings, finishers } = decided.rating;
    const ids = new Set(standings.map((p) => p.playerId));
    if (
      (decided.rating.durationTicks !== undefined &&
        decided.rating.durationTicks > decided.tick) ||
      standings.length < 2 ||
      ids.size !== standings.length ||
      new Set(finishers).size !== finishers.length ||
      finishers.some((id) => !ids.has(id) || id.startsWith("bot:")) ||
      standings.some(
        (p) =>
          p.place > standings.length ||
          !/^#[0-9a-fA-F]{6}$/.test(p.color) ||
          p.scoreUnits > standings.length * POINT_UNIT,
      )
    )
      return false;
  }
  return true;
}
export function validMoments(game: GameState): boolean {
  const perKind = new Map<string, number>();
  for (const m of game.moments) {
    if (
      m.round > game.round ||
      m.tick > game.tick ||
      m.elapsed > m.tick ||
      !game.matchStats.has(m.playerId)
    )
      return false;
    const targets = new Set(m.targetIds);
    if (
      targets.size !== m.targetIds.length ||
      targets.has(m.playerId) ||
      m.targetIds.some((id) => !game.matchStats.has(id))
    )
      return false;
    const kept = (perKind.get(m.kind) ?? 0) + 1;
    if (kept > MAX_MOMENTS_PER_KIND) return false;
    perKind.set(m.kind, kept);
  }
  return true;
}
/** One entry per pull; a rider is killed at most once per round, never by its own pull and never before the pull. */
function consistentShots(shots: readonly RoundShot[]): boolean {
  const shotIds = new Set<number>(),
    victims = new Set<string>();
  for (const shot of shots) {
    if (shotIds.has(shot.shot)) return false;
    shotIds.add(shot.shot);
    for (const kill of shot.kills) {
      if (
        kill.victimId === shot.shooterId ||
        victims.has(kill.victimId) ||
        kill.elapsed < shot.elapsed
      )
        return false;
      victims.add(kill.victimId);
    }
  }
  return true;
}
export function validStandings(game: GameState): boolean {
  return (
    validStatistics(game) && validRoundClock(game) && validPlacements(game)
  );
}
