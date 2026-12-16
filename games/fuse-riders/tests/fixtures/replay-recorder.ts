import {
  BotController,
  botDisplayName,
  type BotDifficulty,
} from "../../src/engine/bot-controller.js";
import {
  applyTick,
  BOT_NAMES,
  createRoomState,
  freeSlot,
  type RoomState,
} from "../../src/engine/apply-tick.ts";
import {
  ACTION,
  BOT,
  CANCEL,
  JOIN,
  LEAVE,
  PRESENCE,
  PRESS,
  RELEASE,
  STEER,
  SETTINGS,
  type Entry,
} from "../../src/engine/input-log.ts";
import {
  defaultRoomSettings,
  type RoomSettings,
} from "../../src/engine/room-settings.js";
import {
  AIM_SLOW_MAX_TICKS,
  OVERTIME_START_TICK,
  TICK_HZ,
  riderMotionStep,
  type GameState,
  type PlayerState,
} from "../../src/engine/game.js";
import {
  edgesOpen,
  segmentObstacleDistanceSquared,
} from "../../src/engine/arena-map.js";
import { GUN_RADIUS } from "../../src/engine/gun.js";
import { SHELL_SPEED } from "../../src/engine/shell.js";
import type { GameEvent } from "../../src/shared/protocol.js";
import {
  coverageObserver,
  emptyCoverage,
  isObstacleMap,
  unmet,
  type Requirement,
} from "./replay-coverage.js";
import { streamReader, type Recording } from "./replay-log.js";
import { effectUntil } from "../../src/engine/effects.ts";
import { isArmed } from "../../src/engine/weapons.ts";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

/** Three rounds: one to leave in, one played a rider short, one with a bot in the empty seat. */
const ROSTER_MATCH_LENGTH = 3;
const MATCH_LENGTH = 2;
/** How long a scripted human holds a gun for a clean line before it fires the way a bot does. */
const GUN_PATIENCE_TICKS = 160;
/** How long a wrap duel is ridden inside its overtime walls before a rider is given to them. */
const WALLED_TICKS = 40;
/** Longer than the aiming slowdown's whole budget. */
const LONG_HOLD_TICKS = AIM_SLOW_MAX_TICKS + 6;
const GUN_SIGHT = 600;
const SHELL_SIGHT = 320;
/** A round this old has tired thumbs: the wandering grows with the square of its age in these. */
const TIRING_TICKS = 120;

/** What the room is asked for while `wanted` is still to be reached: ordinary settings, and nothing else. */
function settingsFor(wanted: readonly Requirement[]): RoomSettings {
  const focus = wanted[0];
  const stage = focus?.stage ?? "play";
  const weights: RoomSettings["weights"] = {};
  // What drops is whatever is still waited for, in proportion to how much is waiting on it.
  if (stage === "play")
    for (const entry of wanted)
      for (const pickup of entry.pickups)
        weights[pickup] = (weights[pickup] ?? 0) + 1;
  return {
    ...defaultRoomSettings(),
    length:
      stage === "roster"
        ? ROSTER_MATCH_LENGTH
        : stage === "play"
          ? MATCH_LENGTH
          : 1,
    map:
      focus?.map ??
      wanted.find((entry) => entry.map && entry.stage === stage)?.map ??
      "rotate",
    // A duel is two riders and nothing else on the board.
    ...(stage !== "play" && stage !== "roster" ? { weights } : {}),
    ...(Object.keys(weights).length ? { weights } : {}),
  };
}

/**
 * A rival that a projectile leaving along the barrel `delay` ticks from now, at `speed` units a tick, would meet:
 * the rival is led by the time the projectile takes to reach it, as if it rode straight on.
 */
function linedUp(
  game: Readonly<GameState>,
  player: PlayerState,
  {
    speed,
    delay,
    reach,
    tolerance,
  }: { speed: number; delay: number; reach: number; tolerance: number },
): boolean {
  const headingX = Math.cos(player.angle),
    headingY = Math.sin(player.angle);
  const pace = (rider: PlayerState): number =>
    riderMotionStep(rider, game.tick, game.roundStartedTick).distance;
  const fromX = player.x + headingX * pace(player) * delay,
    fromY = player.y + headingY * pace(player) * delay;
  return [...game.players.values()].some((rival) => {
    if (rival.id === player.id || !rival.alive) return false;
    const gap = Math.hypot(rival.x - fromX, rival.y - fromY);
    const lead = delay + gap / speed;
    const toX = rival.x + Math.cos(rival.angle) * pace(rival) * lead - fromX,
      toY = rival.y + Math.sin(rival.angle) * pace(rival) * lead - fromY;
    const along = toX * headingX + toY * headingY;
    return (
      along > 30 &&
      along < reach &&
      Math.abs(toX * headingY - toY * headingX) < tolerance
    );
  });
}
/**
 * Scenery standing in the line of the barrel, with more of it behind under a higher id: the shot whose stopping
 * point depends on the order the obstacles are read in.
 */
function gunFacesScenery(
  game: Readonly<GameState>,
  player: PlayerState,
): boolean {
  const headingX = Math.cos(player.angle),
    headingY = Math.sin(player.angle);
  const reach = game.width + game.height;
  const inLine = game.obstacles
    .filter(
      (obstacle) =>
        segmentObstacleDistanceSquared(obstacle, {
          x1: player.x,
          y1: player.y,
          x2: player.x + headingX * reach,
          y2: player.y + headingY * reach,
        }) <=
        GUN_RADIUS * GUN_RADIUS,
    )
    .sort(
      (a, b) => (a.x - b.x) * headingX + (a.y - b.y) * headingY || a.id - b.id,
    );
  const nearest = inLine[0];
  return (
    nearest !== undefined &&
    Math.hypot(nearest.x - player.x, nearest.y - player.y) < GUN_SIGHT &&
    inLine.some((obstacle) => obstacle.id > nearest.id)
  );
}

interface Hand {
  gesture: number;
  latest: number;
  flags: number;
  wanderUntil: number;
  wander: number;
  restlessness: number;
  steadyUntil: number;
  joustAfter: number;
  armedSince?: number;
}
const hand = (restlessness: number): Hand => ({
  gesture: 0,
  latest: 0,
  flags: 0,
  wanderUntil: 0,
  wander: 0,
  restlessness,
  steadyUntil: 0,
  joustAfter: 0,
});

const creator = "creator",
  rider = "rider";
type Wanted = readonly Requirement[];
type Log = (member: string, ...body: unknown[]) => void;
interface RecordingContext {
  state: RoomState;
  log: Log;
  hands: Record<string, Hand>;
  coverage: ReturnType<typeof emptyCoverage>;
}
interface Flight {
  game: GameState;
  member: string;
  player: PlayerState;
  stage: Requirement["stage"];
  tick: number;
  held: Hand;
  elapsed: number;
  intent: ReturnType<BotController["input"]>;
}
type Draw = () => number;
function joustFlags(game: GameState, rival: PlayerState, player: PlayerState) {
  const pace = riderMotionStep(
    rival,
    game.tick,
    game.roundStartedTick,
  ).distance;
  const lead = Math.hypot(rival.x - player.x, rival.y - player.y) / (2 * pace);
  const bearing = Math.atan2(
    rival.y + Math.sin(rival.angle) * pace * lead - player.y,
    rival.x + Math.cos(rival.angle) * pace * lead - player.x,
  );
  const off = Math.atan2(
    Math.sin(bearing - player.angle),
    Math.cos(bearing - player.angle),
  );
  return off > 0.02 ? 2 : off < -0.02 ? 1 : 0;
}
function wander(
  { held, stage, tick, elapsed }: Flight,
  random: Draw,
  flags: number,
) {
  if (tick < held.wanderUntil) return held.wander;
  if (
    // A duel is sat out with a steady hand; any other round tires the thumbs as it ages.
    stage !== "duel" &&
    random() < held.restlessness * (1 + (elapsed / TIRING_TICKS) ** 2)
  ) {
    held.wanderUntil = tick + 2 + Math.floor(random() * 6);
    held.wander = Math.floor(random() * 4);
    flags = held.wander;
  }
  return flags;
}
function steer(flight: Flight, random: Draw) {
  const { game, member, player, elapsed, held, stage, intent } = flight;
  let flags = (intent.left ? 1 : 0) | (intent.right ? 2 : 0);
  const rival = game.players.get(member === creator ? rider : creator);
  // A head that meets the trail behind another head dies by `trail`, which outranks `rider`, so riding straight at
  // each other mostly ends on the trail. The joust is ridden as a broadside instead: the creator holds a straight
  // line and the second rider steers for where the creator's head is going to be, which brings it in across the
  // bows with both trails behind the meeting. Each one sets off at a moment of its own, so a miss is not repeated.
  if (elapsed === 0) held.joustAfter = Math.floor(random() * 30);
  if (stage === "joust" && rival?.alive && elapsed >= held.joustAfter) {
    flags = member === creator ? 0 : joustFlags(game, rival, player);
  } else flags = wander(flight, random, flags);
  // Two planners on an empty board mirror each other move for move, down to dying on the same tick. The second
  // rider opens every duel with a turn of its own length, and the symmetry never forms.
  if (stage === "duel" && member === rider && elapsed < held.joustAfter)
    flags = 2;
  return flags;
}
function clearShot(
  game: GameState,
  player: PlayerState,
  coverage: RecordingContext["coverage"],
) {
  // Both leave on the release, a tick after the press: a bullet along its held sight, a shell along the heading.
  return isArmed(player, "gun")
    ? linedUp(game, player, {
        speed: Infinity,
        delay: 1,
        reach: GUN_SIGHT,
        tolerance: 8,
      }) ||
        (isObstacleMap(game.map) &&
          coverage.gunScreenedStops === 0 &&
          gunFacesScenery(game, player))
    : linedUp(game, player, {
        speed: SHELL_SPEED / TICK_HZ,
        delay: 2,
        reach: SHELL_SIGHT,
        tolerance: 14,
      });
}
function aim(
  { game, held, tick, intent, player }: Flight,
  coverage: RecordingContext["coverage"],
) {
  const armed = isArmed(player, "gun") || isArmed(player, "shell");
  held.armedSince = armed ? (held.armedSince ?? tick) : undefined;
  let press = intent.bombCommands?.some(({ action }) => action === "press");
  if (armed && game.tick >= player.bombReadyAtTick && !held.gesture) {
    const lined = clearShot(game, player, coverage);
    press = lined || (press && tick - held.armedSince! > GUN_PATIENCE_TICKS);
    // Either leaves along the heading the tick ends on, so the shot is taken with the wheel straight.
    if (lined) held.steadyUntil = tick + (isArmed(player, "gun") ? 1 : 3);
  }
  return press;
}
function holdSteady(
  { held, tick, game, player, stage, member, elapsed }: Flight,
  coverage: RecordingContext["coverage"],
) {
  if (tick < held.steadyUntil) return true;
  // A Star is for riding at the wall with: straight on until it turns the rider back.
  if (
    coverage.immuneBounces === 0 &&
    !edgesOpen(game) &&
    effectUntil(player, "star") - game.tick > 10
  )
    return true;
  // Once a wrap duel has walls, the second rider stops dodging them: that is the death the walls are there for.
  return (
    stage === "duel" &&
    member === rider &&
    game.map === "wrap" &&
    elapsed > OVERTIME_START_TICK + WALLED_TICKS
  );
}
function adjustCharge(
  { held, member, game, player, intent }: Flight,
  { log, coverage }: RecordingContext,
  random: Draw,
) {
  const release = intent.bombCommands?.some(
    ({ action }) => action === "release",
  );
  if (player.bombChargeStartedTick === undefined) {
    // The press found no bomb to charge, or the gun took it outright: the thumb comes off.
    log(member, CANCEL, held.gesture);
    held.gesture = 0;
    return;
  }
  if (release) {
    // The bots never hold a charge past its reach. Until the aiming slowdown has run out of budget once, the second
    // rider keeps its thumb down well past that, and lets the aim walk back and forth.
    if (
      member === rider &&
      coverage.aimSpentTicks === 0 &&
      game.tick - player.bombChargeStartedTick < LONG_HOLD_TICKS
    )
      return;
    log(member, RELEASE, held.gesture);
    held.gesture = 0;
    return;
  }
  if (random() < 0.02) {
    log(member, CANCEL, held.gesture);
    held.gesture = 0;
    return;
  }
  if (random() < 0.02) {
    // A second press over a held one: the fold cancels the charge and starts another.
    held.gesture = ++held.latest;
    log(member, PRESS, held.gesture);
  }
}
function updateHand(flight: Flight, context: RecordingContext, random: Draw) {
  const { game, held, member, stage } = flight;
  const { log, coverage } = context;
  let flags = steer(flight, random);
  let press = aim(flight, coverage);
  if (holdSteady(flight, coverage)) flags = 0;
  // A duel is sat out, all the way into overtime, and a joust needs no bombs.
  if (stage === "joust" || stage === "duel") press = false;
  if (flags !== held.flags) {
    held.flags = flags;
    log(member, STEER, flags);
  }
  const ownsBomb = [...game.bombs.values()].some(
    (bomb) => bomb.ownerId === member && !bomb.shell,
  );
  if (held.gesture) adjustCharge(flight, context, random);
  else if (press && !ownsBomb) {
    held.gesture = ++held.latest;
    log(member, PRESS, held.gesture);
  }
}
type Pilot = {
  context: RecordingContext;
  planner: BotController;
  random: Draw;
};
function fly(
  { context, planner, random }: Pilot,
  member: string,
  stage: Requirement["stage"],
  tick: number,
) {
  const { state, hands } = context;
  const game = state.game,
    held = hands[member]!,
    player = game.players.get(member);
  if (game.phase !== "playing") {
    // Every round boundary and room action drops held gestures in the fold, so the hand lets go as well.
    held.gesture = 0;
    held.armedSince = undefined;
    return;
  }
  if (!player?.alive || !player.connected || !state.folds.has(member)) return;
  // Sitting a duel out means riding for room, not for the other rider: the planner is shown a board whose only
  // living rider is this one, and still sees every trail on it.
  const intent = planner.input(
    stage === "duel"
      ? {
          ...game,
          players: new Map(
            [...game.players].map(([id, seated]) => [
              id,
              id === member ? seated : { ...seated, alive: false },
            ]),
          ),
        }
      : game,
    member,
  );
  const elapsed = game.tick - (game.roundStartedTick ?? game.tick);
  updateHand(
    { game, member, player, stage, tick, held, elapsed, intent },
    context,
    random,
  );
}
type RoundTime = { tick: number; elapsed: number };
class MatchDirector {
  private logged = "";
  private matches = 0;
  /** The roster script: the rider leaves, a bot takes the seat, the rider takes it back. */
  private roster: "idle" | "leaving" | "left" | "filled" | "done" = "idle";
  private blinkUntil = 0;
  private readonly fillIn = "bot:4";
  /**
   * Three strengths of AI. The full-strength rider plans 32 ticks ahead, which is most of what a replayed tick costs,
   * so it rides the opening match only and a second medium rider has its seat after that.
   */
  private strongest: BotDifficulty | undefined;
  constructor(
    private readonly context: RecordingContext,
    private readonly seed: number,
  ) {}
  private seatBot(id: string, slot: number, tier?: BotDifficulty) {
    const { log } = this.context;
    log(creator, BOT, "add", id, botDisplayName(BOT_NAMES[slot]!, tier), slot);
  }
  seatBots() {
    const { state } = this.context;
    const slot = freeSlot(state.game);
    ([this.strongest, "medium", "easy"] as const).forEach((tier, index) =>
      this.seatBot(`bot:${index + 1}`, slot + index, tier),
    );
  }
  settle(wanted: Wanted) {
    const { log } = this.context;
    const settings = JSON.stringify(settingsFor(wanted));
    if (settings === this.logged) return;
    this.logged = settings;
    log(creator, SETTINGS, JSON.parse(settings));
  }
  private disruptMatch({ tick, elapsed }: RoundTime, wanted: Wanted): boolean {
    const { coverage, state, log } = this.context,
      game = state.game;
    // A connection that drops and comes back within the round: absent, then present, under the same stream.
    if (
      coverage.reconnections === 0 &&
      !this.blinkUntil &&
      this.matches > 0 &&
      elapsed === 50 &&
      game.players.get(rider)?.alive
    ) {
      log(creator, PRESENCE, rider, false, 1);
      this.blinkUntil = tick + 25;
    }
    // Walking out of a round in play, bombs in the air and all.
    if (coverage.abandonedRounds === 0 && this.matches > 1 && elapsed === 150) {
      log(creator, ACTION, "lobby", `abandon-${this.seed}-${++this.matches}`);
      this.settle(wanted);
      log(creator, ACTION, "start", `coverage-${this.seed}-${this.matches}`);
      return true;
    }
    return false;
  }
  private changePresence({ tick, elapsed }: RoundTime) {
    const { state, log, hands } = this.context,
      game = state.game;
    if (this.blinkUntil && tick === this.blinkUntil) {
      log(creator, PRESENCE, rider, true, 1);
      hands[rider]!.flags = 0;
      hands[rider]!.gesture = 0;
    }
    if (
      this.roster === "leaving" &&
      game.phase === "playing" &&
      game.round === 1 &&
      elapsed === 40
    ) {
      log(creator, LEAVE, rider);
      this.roster = "left";
    }
    if (
      this.roster === "left" &&
      !game.players.has(rider) &&
      game.players.size === 4
    ) {
      this.seatBot(this.fillIn, freeSlot(game), "easy");
      this.roster = "filled";
    }
  }
  private afterMatch(wanted: Wanted) {
    const { state, log, hands } = this.context,
      game = state.game;
    if (this.roster === "filled") {
      log(creator, BOT, "remove", this.fillIn);
      log(creator, JOIN, rider, "Rider", 1, "fox", 1);
      hands[rider]!.flags = 0;
      hands[rider]!.gesture = 0;
      this.roster = "done";
      // The seat is taken back on this very tick, so what is asked for next no longer includes it.
      wanted = wanted.filter((entry) => entry.stage !== "roster");
      if (!wanted.length) return;
    }
    const stage = wanted[0]!.stage;
    if (stage === "roster" && this.roster === "idle") this.roster = "leaving";
    const dueling = stage !== "play" && stage !== "roster";
    this.matches++;
    const swap = !dueling && !this.strongest && state.bots.size > 0;
    if (dueling === (state.bots.size === 0) && this.matches % 2 && !swap) {
      this.settle(wanted);
      log(creator, ACTION, "rematch", `coverage-${this.seed}-${this.matches}`);
      return;
    }
    this.returnToLobby(wanted, { dueling, swap });
  }
  private returnToLobby(
    wanted: Wanted,
    { dueling, swap }: { dueling: boolean; swap: boolean },
  ) {
    const { state, log } = this.context,
      game = state.game;
    // The other way out of a finished match is by way of the lobby, which is also where bots come and go.
    log(creator, ACTION, "lobby", `lobby-${this.seed}-${this.matches}`);
    if (dueling)
      for (const id of [...state.bots].sort()) log(creator, BOT, "remove", id);
    else if (swap) {
      const seat = game.players.get("bot:1")!.slot;
      this.strongest = "medium";
      log(creator, BOT, "remove", "bot:1");
      this.seatBot("bot:1", seat, this.strongest);
    } else if (state.bots.size === 0) this.seatBots();
    this.settle(wanted);
    log(creator, ACTION, "start", `coverage-${this.seed}-${this.matches}`);
  }
  direct(tick: number, wanted: Wanted): "stop" | undefined {
    const { state } = this.context;
    const game = state.game;
    const over =
      game.phase === "matchOver" && game.tick >= (game.phaseEndsAtTick ?? 0);
    if (!wanted.length) {
      // Whatever is in play is played out, so the recording ends on a decided match rather than mid-air.
      return game.phase === "matchOver" || game.phase === "lobby"
        ? "stop"
        : undefined;
    }
    const elapsed = game.tick - (game.roundStartedTick ?? game.tick);
    if (
      game.phase === "playing" &&
      wanted[0]!.stage === "play" &&
      this.disruptMatch({ tick, elapsed }, wanted)
    )
      return;
    this.changePresence({ tick, elapsed });
    // Settings asked for mid-match reach the next round; a finished match waits for its recap to run out.
    if (game.phase !== "matchOver") this.settle(wanted);
    if (!over) return;
    this.afterMatch(wanted);
  }
}
/**
 * Seeded recording: two scripted humans and three AI riders of three strengths.
 *
 * The humans are flown by the bots' own planner, read from the state a player would be looking at, and everything
 * they do reaches the room as the log entries a device would send: steering flags, press, release and cancel.
 * On top of that come the things only a human stream does — a wandering thumb, a cancelled charge, a second press
 * over a held one — and the things only a human decides: holding a gun for a clean line, putting a bullet into a
 * rock, sitting out a duel until the walls come in, riding across the other rider's bows.
 *
 * With `coverMechanics` the creator also directs the room, through ordinary settings, start, rematch, lobby, bot and
 * roster entries, until every requirement in `REQUIREMENTS` has been seen in play: five riders first, then a match the
 * second human walks out of, then duels with the bots sent home, where a round can afford to run into overtime.
 * Nothing here writes simulation state.
 */
export function makeRecording(
  seed: number,
  ticks: number,
  coverMechanics = false,
  /** For whoever is tuning the recorder: every tick's outcome, and the requirements it met. */
  report?: (
    state: Readonly<RoomState>,
    events: readonly GameEvent[],
    met: readonly string[],
  ) => void,
): Recording {
  const random = mulberry32(seed);
  const entries: Record<string, Entry[]> = { creator: [], rider: [] };
  const seqs: Record<string, number> = { creator: 0, rider: 0 };
  let tick = 0;
  const log = (member: string, ...body: unknown[]) => {
    entries[member]!.push([++seqs[member]!, tick, ...body] as Entry);
  };
  const state = createRoomState("replay", defaultRoomSettings()),
    bots = new BotController(),
    planner = new BotController();
  const hands: Record<string, Hand> = {
    creator: hand(0.004),
    rider: hand(0.012),
  };
  const coverage = emptyCoverage();
  const observe = coverageObserver(coverage);
  const streams = streamReader(entries);
  const context: RecordingContext = { state, log, hands, coverage };
  const director = new MatchDirector(context, seed);
  const pilot = { context, random, planner };
  for (tick = 1; tick <= ticks; tick++) {
    const wanted = coverMechanics ? unmet(coverage) : [];
    if (tick === 1) {
      log(creator, JOIN, creator, "Creator", 0, "robot", 1);
      log(creator, JOIN, rider, "Rider", 1, "fox", 1);
    }
    if (tick === 2) director.seatBots();
    if (tick === 3) {
      if (coverMechanics) director.settle(wanted);
      log(creator, ACTION, "start", `match-${tick}`);
    }
    if (coverMechanics && tick > 3) {
      if (director.direct(tick, wanted) === "stop")
        return { matchId: "replay", creator, ticks: tick - 1, entries };
    } else if (
      state.game.phase === "matchOver" &&
      state.game.tick >= (state.game.phaseEndsAtTick ?? 0)
    )
      log(creator, ACTION, "rematch", `match-${tick}`);
    const stage = wanted[0]?.stage ?? "play";
    fly(pilot, creator, stage, tick);
    fly(pilot, rider, stage, tick);
    const after = observe(state);
    const events = applyTick(state, creator, streams(tick), bots);
    after(events);
    if (report) {
      const left = unmet(coverage).map((entry) => entry.key);
      report(
        state,
        events,
        wanted.map((entry) => entry.key).filter((key) => !left.includes(key)),
      );
    }
  }
  if (coverMechanics)
    throw Object.assign(
      new Error(
        `Coverage incomplete at ${ticks} ticks: ${unmet(coverage)
          .map((entry) => entry.key)
          .join(", ")}`,
      ),
      { recording: { matchId: "replay", creator, ticks, entries } },
    );
  return { matchId: "replay", creator, ticks, entries };
}
