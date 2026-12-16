import { hypot2, sin, cos, atan2 } from "./deterministic-math.js";
import {
  sortedPlayers,
  type GameState,
  type InputIntent,
  type PlayerState,
} from "./game.js";
import {
  bombLaunchDistance,
  BOMB_MIN_LAUNCH_DISTANCE,
  bombMaxLaunchDistance,
} from "./bomb-launch.js";
import { GUN_AIM_STEP, isAimingGun } from "./gun.js";
import { edgesOpen } from "./arena-map.js";
import { wrapDelta } from "./wrap.js";
import { canCollect } from "./pickups.js";
import { armedProjectile } from "./weapons.js";
import { BOT_LOOKAHEAD_TICKS, chooseSteering } from "./bot-steering.js";

export { BOT_LOOKAHEAD_TICKS } from "./bot-steering.js";
export { BOT_MAX_NEARBY_TRAILS } from "./bot-forecast.js";
export const BOT_ID_PREFIX = "bot:";
/** Ticks a lapse of attention lasts. Keyed off the tick number, so it is replayed, never remembered. */
export const BOT_BLUNDER_WINDOW = 4;

export type BotDifficulty = "easy" | "medium" | "hard";
export const BOT_DIFFICULTIES = ["easy", "medium", "hard"] as const;
/**
 * lookaheadTicks is how far the rider plans, aimError how far off it points a Gun's sight, and blunderRate how often
 * it stops steering well for a moment, the way a distracted human does. Every knob must be a pure function of folded
 * state: the controller runs inside the fold on every device, and a rollback replays it without restoring anything it
 * kept for itself, so a remembered decision would replay differently than it was first played and diverge the room.
 */
export interface BotTier {
  lookaheadTicks: number;
  aimError: number;
  blunderRate: number;
}
export const BOT_TIERS: Record<BotDifficulty, BotTier> = {
  easy: { lookaheadTicks: 8, aimError: 260, blunderRate: 0.35 },
  medium: { lookaheadTicks: 16, aimError: 110, blunderRate: 0.1 },
  hard: { lookaheadTicks: BOT_LOOKAHEAD_TICKS, aimError: 0, blunderRate: 0 },
};
const DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};
/** New riders are unlabelled and full strength; explicit tiers remain for replay fixtures and benchmarks. */
export function botDisplayName(
  base: string,
  difficulty?: BotDifficulty,
): string {
  return difficulty
    ? `AI ${base} · ${DIFFICULTY_LABELS[difficulty]}`
    : `AI ${base}`;
}
/** A name with no tier is full strength: the tiers add weaker riders, they never quietly downgrade an existing one. */
export function botDifficulty(name: string): BotDifficulty {
  return (
    BOT_DIFFICULTIES.find((difficulty) =>
      name.endsWith(`· ${DIFFICULTY_LABELS[difficulty]}`),
    ) ?? "hard"
  );
}
export interface BotDependencies {
  random: (seed: number, id: string, tick: number) => number;
}
/** Stateless separate random stream: AI decisions never consume pickup randomness. */
export function botRandom(seed: number, id: string, tick: number): number {
  let hash = (seed ^ tick) >>> 0;
  for (let i = 0; i < id.length; i++)
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x45d9f3b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  return ((hash ^ (hash >>> 16)) >>> 0) / 0x100000000;
}
const NEUTRAL: InputIntent = { left: false, right: false, bomb: false };
/** The longest a bot holds a Gun's trigger: its planner does not know the hold locks steering, so it stays brief. */
const BOT_GUN_AIM_TICKS = 4;
function angleDifference(a: number, b: number): number {
  return atan2(sin(a - b), cos(a - b));
}

function closest<T extends { x: number; y: number }>(
  player: PlayerState,
  candidates: T[],
) {
  return candidates.reduce<T | undefined>(
    (best, candidate) =>
      !best ||
      hypot2(candidate.x - player.x, candidate.y - player.y) <
        hypot2(best.x - player.x, best.y - player.y)
        ? candidate
        : best,
    undefined,
  );
}

function shotDirection(
  game: Readonly<GameState>,
  player: PlayerState,
  nearest: PlayerState,
) {
  // Thrown across an open edge when that is the short way to the target.
  const open = edgesOpen(game);
  const towardX = open
      ? wrapDelta(nearest.x - player.x, game.width)
      : nearest.x - player.x,
    towardY = open
      ? wrapDelta(nearest.y - player.y, game.height)
      : nearest.y - player.y;
  const distance = hypot2(towardX, towardY);
  const bearing = atan2(towardY, towardX);
  return { distance, bearing };
}

function chargeTicks(
  game: Readonly<GameState>,
  player: PlayerState,
  distance: number,
) {
  const maxChargeTicks = game.settings.bombChargeTicks;
  let wantedCharge =
    armedProjectile(player) !== undefined
      ? 1
      : Math.max(
          1,
          Math.min(
            maxChargeTicks,
            Math.round(
              ((distance - BOMB_MIN_LAUNCH_DISTANCE) /
                (bombMaxLaunchDistance(player.rangeLevel) -
                  BOMB_MIN_LAUNCH_DISTANCE)) *
                maxChargeTicks,
            ),
          ),
        );
  if (game.settings.aimBounce && armedProjectile(player) === undefined) {
    // The eased curve is nonlinear. Pick the closest attainable first-swing distance.
    let error = Infinity;
    for (let ticks = 1; ticks <= maxChargeTicks; ticks++) {
      const candidate = Math.abs(
        bombLaunchDistance(ticks, maxChargeTicks, true, player.rangeLevel) -
          distance,
      );
      if (candidate <= error) {
        wantedCharge = ticks;
        error = candidate;
      }
    }
  }
  return wantedCharge;
}

function aimGun(
  player: PlayerState,
  heldTicks: number,
  straightSafe: boolean,
  { bearing, miss }: { bearing: number; miss: number },
): InputIntent {
  // A held Gun runs straight and steers its sight, so the hold is kept short: swing toward the target, then fire.
  // If riding straight on is now the shorter life, the sight fires where it points and the steering comes back.
  const off = angleDifference(bearing + miss, player.angle + player.gunAim!);
  const release =
    !straightSafe ||
    Math.abs(off) <= GUN_AIM_STEP / 2 ||
    heldTicks >= BOT_GUN_AIM_TICKS;
  return release
    ? {
        left: false,
        right: false,
        bomb: false,
        bombCommands: [{ action: "release" }],
      }
    : { left: off < 0, right: off > 0, bomb: true };
}

function bombIntent(
  game: Readonly<GameState>,
  player: PlayerState,
  intent: InputIntent,
  { distance, bearing }: ReturnType<typeof shotDirection>,
): InputIntent {
  if (player.bombChargeStartedTick !== undefined) {
    const wantedCharge = chargeTicks(game, player, distance);
    const release = game.tick - player.bombChargeStartedTick >= wantedCharge;
    return {
      ...intent,
      bomb: !release,
      ...(release ? { bombCommands: [{ action: "release" }] } : {}),
    };
  }
  if (
    distance < bombMaxLaunchDistance(player.rangeLevel) + 100 &&
    Math.abs(angleDifference(bearing, player.angle)) < 0.6
  ) {
    return {
      ...intent,
      bomb: true,
      bombCommands: [{ action: "press" }],
    };
  }
  return intent;
}

/** A bounded controller which can only ask the normal simulation to steer/fire. */
export class BotController {
  constructor(private dependencies: BotDependencies = { random: botRandom }) {}
  input(game: Readonly<GameState>, id: string): InputIntent {
    const player = game.players.get(id);
    if (game.phase !== "playing" || !player?.alive || !player.connected)
      return { ...NEUTRAL };
    const enemies = sortedPlayers(game).filter(
      (candidate) => candidate.id !== id && candidate.alive,
    );
    const nearest = closest(player, enemies);
    const pickup = closest(
      player,
      [...game.pickups]
        .sort((a, b) => a.id - b.id)
        .filter((candidate) => canCollect(candidate.type, player)),
    );
    const target = pickup ?? nearest;
    const tier = BOT_TIERS[botDifficulty(player.name)];
    const steering = chooseSteering(game, player, enemies, {
      target,
      random: this.dependencies.random(game.seed, id, game.tick),
      lookahead: tier.lookaheadTicks,
    });
    const chosen = this.withLapse(game, id, tier, steering.direction);
    const intent: InputIntent = {
      left: chosen < 0,
      right: chosen > 0,
      bomb: false,
    };
    if (!nearest || game.tick < player.bombReadyAtTick) return intent;
    const aim = shotDirection(game, player, nearest);
    if (player.bombChargeStartedTick !== undefined && isAimingGun(player)) {
      // One fixed miss per shot: the cooldown stamp is stable while charging, so a weak rider commits to its bad aim.
      const draw = this.dependencies.random(
        game.seed,
        id + ":gun",
        player.bombReadyAtTick,
      );
      const scatter = (Math.max(0, Math.min(1, draw)) * 2 - 1) * tier.aimError;
      return aimGun(
        player,
        game.tick - player.bombChargeStartedTick,
        steering.straightSafe,
        { bearing: aim.bearing, miss: scatter / Math.max(aim.distance, 1) },
      );
    }
    return bombIntent(game, player, intent, aim);
  }
  private withLapse(
    game: Readonly<GameState>,
    id: string,
    tier: BotTier,
    planned: number,
  ) {
    // A lapse holds for a whole window so it costs something, and both draws come from the tick, not from memory.
    if (!tier.blunderRate) return planned;
    const window = Math.floor(game.tick / BOT_BLUNDER_WINDOW);
    if (
      this.dependencies.random(game.seed, id + ":lapse", window) <
      tier.blunderRate
    ) {
      const swerve = this.dependencies.random(
        game.seed,
        id + ":swerve",
        window,
      );
      return swerve < 1 / 3 ? 0 : swerve < 2 / 3 ? -1 : 1;
    }
    return planned;
  }
}
