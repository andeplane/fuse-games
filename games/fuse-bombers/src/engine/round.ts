// The round simulation: `createRound` builds the initial state, `step` advances it one tick.

import { botInput, createBotMemory, validateBots } from "./bot.js";
import {
  DEG,
  GHOST_SKY,
  launcherPivot,
  launchState,
  TAU,
  turnLauncher,
} from "./geometry.js";
import {
  flyStep,
  GHOST_FLIGHT,
  GUNSHIP_FLIGHT,
  placeClear,
  separate,
  type FlightWorld,
} from "./flight.js";
import { segmentHit, solidAt, type ReadGrid } from "./grid.js";
import { DOWN, FIRE, isInput, LEFT, RIGHT, UP } from "./input.js";
import { hashSeed, int, range } from "./rng.js";
import { buildTempleGrid, spawnOrder } from "./temple-map.js";
import {
  DT,
  MAX_PLAYERS,
  MIN_PLAYERS,
  resolveTuning,
  secondsToTicks,
  WORLD_WIDTH,
  type Tuning,
} from "./tuning.js";
import type {
  Castle,
  CastleView,
  Ghost,
  GhostView,
  RoundConfig,
  RoundResult,
  RoundState,
  RoundView,
  Rocket,
  TickEvent,
} from "./types.js";
import { spawnGate, updateCrates, updateGates } from "./round-pickups.js";
import { updateRockets, explode } from "./round-rockets.js";

export { gateBox, crateBox } from "./round-pickups.js";
export { damageScale } from "./round-rockets.js";

const NO_GATES: readonly number[] = [];
const STEER = UP | DOWN | LEFT | RIGHT;

/** Flight's view of each round's grid, made once per grid object (a clone gets its own), so no step allocates one. */
const worlds = new WeakMap<ReadGrid, FlightWorld>();
function terrainWorld(grid: ReadGrid): FlightWorld {
  let world = worlds.get(grid);
  if (!world) {
    world = {
      width: grid.width,
      height: grid.height,
      solidAt: (x, y) => solidAt(grid, x, y),
    };
    worlds.set(grid, world);
  }
  return world;
}

// ---------------------------------------------------------------------------------------------
// Creation

export function createRound(config: RoundConfig): RoundState {
  const n = config.playerCount;
  if (!Number.isInteger(n) || n < MIN_PLAYERS || n > MAX_PLAYERS) {
    throw new RangeError(
      `playerCount must be an integer in ${MIN_PLAYERS}..${MAX_PLAYERS}`,
    );
  }
  if (!Number.isFinite(config.seed))
    throw new RangeError("seed must be a finite number");
  const seats = validateBots(config.bots, n);
  const tuning = resolveTuning(config.tuning);
  // The temple, with the gunships at rest at a spread set of its spawn anchors.
  const terrain = buildTempleGrid();
  const hp = tuning.castleHp[n] ?? 200;
  const castles: Castle[] = spawnOrder(n, config.seed).map(({ x, y }, id) => ({
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    thrust: 0,
    hp,
    maxHp: hp,
    alive: true,
    angle: 0,
    reloadTicks: secondsToTicks(tuning.initialReload),
    reloadTotalTicks: secondsToTicks(tuning.initialReload),
    reloadTime: tuning.reloadTime,
    units: tuning.startUnits,
    shieldHp: 0,
    megaReady: false,
    volleyLeft: 0,
    volleyAngle: 0,
    volleyMega: false,
    volleyCooldown: 0,
    lastHitBy: -1,
    stats: {
      volleys: 0,
      rocketsFired: 0,
      damageDealt: 0,
      kills: 0,
      gateSplits: 0,
      crates: 0,
      ghostBombs: 0,
      ghostDamage: 0,
    },
  }));
  for (const c of castles)
    placeClear(c, GUNSHIP_FLIGHT.shape, terrainWorld(terrain));

  const state: RoundState = {
    config,
    tuning,
    tick: 0,
    phase: "playing",
    result: null,
    fuseTicks: secondsToTicks(tuning.fuseTime),
    maxTicks: secondsToTicks(tuning.maxRoundTime),
    terrain,
    castles,
    rockets: [],
    gates: [],
    crates: [],
    ghosts: [],
    lastHeld: castles.map(() => 0),
    bots: seats.map((s) =>
      createBotMemory(s, config.seed, castles[s.id] ?? { x: 0, y: 0 }),
    ),
    events: [],
    nextCrateTick: secondsToTicks(tuning.firstCrateDelay),
    nextBombTick: 0,
    nextId: 1,
    rng: hashSeed(config.seed, 0x7e3a1e),
  };

  // Start each launcher somewhere random on its circle so castles do not turn in lockstep.
  for (const c of castles) c.angle = range(state, 0, TAU);
  const gateCount = tuning.gateCounts[n] ?? 3;
  for (let i = 0; i < gateCount; i++) {
    // Stagger initial lifetimes so gates do not all respawn at once.
    spawnGate(state, (i + 1) / gateCount);
  }
  state.events = [];
  return state;
}

/** The read-only view of a round (the same object, typed so consumers cannot mutate it). */
export function view(state: RoundState): RoundView {
  return state;
}

/** True when the castle would fire if its button were pressed this tick. */
export function isLoaded(c: CastleView): boolean {
  return c.alive && c.reloadTicks === 0 && c.volleyLeft === 0;
}

/** The ghost bomber of player `owner`, if their castle has been destroyed. */
export function ghostOf(
  state: RoundView,
  owner: number,
): GhostView | undefined {
  return state.ghosts.find((g) => g.owner === owner);
}

/**
 * True when the ghost would drop a bomb on a fire press this tick: it is reloaded and the blimp is in the open. A
 * bomb released inside rock would blow up at the drop point that very step, so the press is ignored (and the reload
 * kept) until the blimp, which flies through rock, comes out of it. Pass the round's `terrain`.
 */
export function isGhostLoaded(g: GhostView, terrain: ReadGrid): boolean {
  return g.reloadTicks === 0 && !solidAt(terrain, g.x, g.y);
}

/** Fuse progress in [0, 1] (1 = burnt out, sudden death). */
export function fuseProgress(state: RoundView): number {
  return Math.min(1, state.tick / Math.max(1, state.fuseTicks));
}

// ---------------------------------------------------------------------------------------------
// Step

/** Seat `id`'s input bits this step: `held[id]` when it is valid input (`isInput`), else 0 (nothing held). */
function bitsOf(held: readonly number[], id: number): number {
  const bits = held[id];
  return isInput(bits) ? bits | 0 : 0; // `| 0` turns -0 into 0, so the state never holds -0
}

/** Whether seat `id`'s fire button went down this step: `FIRE` held now and not on the latest step. */
function firePressed(
  state: RoundState,
  held: readonly number[],
  id: number,
): boolean {
  const before = state.lastHeld[id] ?? 0;
  return (bitsOf(held, id) & FIRE) !== 0 && (before & FIRE) === 0;
}

/** `held` with each bot seat's entry replaced by the bits its bot holds (what `held` says for a bot seat is ignored). */
function withBots(state: RoundState, held: readonly number[]): number[] {
  const input = state.castles.map((c) => bitsOf(held, c.id));
  for (const m of state.bots) input[m.id] = botInput(state, m);
  return input;
}

/**
 * Advances the round by one tick. `held[i]` is the input bits player i holds this tick (`UP | DOWN | LEFT | RIGHT |
 * FIRE` from input.ts); a missing entry, or one that is not an integer of those bits, holds nothing. The seats
 * `config.bots` names hold what their bots decide (`botInput`, from the state before this step), whatever `held`
 * says. The directions steer the gunship (or the ghost), and a fire press is the rising edge of `FIRE` against the previous step's bits,
 * so holding fire never fires again. Mutates `state` in place and returns this tick's events (also stored on
 * `state.events`). Stepping a finished round keeps rockets and gunships flying for the aftermath but no longer
 * fires, damages or changes the result.
 */
export function step(
  state: RoundState,
  held: readonly number[] = [],
): readonly TickEvent[] {
  const input = state.bots.length > 0 ? withBots(state, held) : held;
  state.events = [];
  const tick = state.tick;

  if (state.phase === "playing" && tick >= state.fuseTicks) {
    state.phase = "sudden-death";
    state.nextBombTick = tick;
    state.events.push({ type: "sudden-death-started", tick });
  }

  updateCastles(state, input);
  flyGunships(state, input);
  updateGhosts(state, input);
  for (let id = 0; id < state.lastHeld.length; id++)
    state.lastHeld[id] = bitsOf(input, id);
  updateGates(state);
  updateCrates(state);
  if (state.phase === "sudden-death") dropBombs(state);
  updateRockets(state);
  checkRoundOver(state);

  state.tick = tick + 1;
  return state.events;
}

// ---------------------------------------------------------------------------------------------
// Castles

function volleyInterval(c: Castle, t: Tuning): number {
  const fit = Math.floor(t.volleyMaxTime / DT / Math.max(1, c.units));
  return Math.max(2, Math.min(t.volleyIntervalTicks, fit));
}

function updateCastles(state: RoundState, held: readonly number[]): void {
  const t = state.tuning;
  const tick = state.tick;
  const over = state.phase === "over";
  for (const c of state.castles) {
    if (!c.alive) continue;

    // Fire at the angle the player saw when pressing, and from where the ship was then (flight comes after).
    if (!over && firePressed(state, held, c.id) && isLoaded(c)) {
      c.volleyLeft = c.units;
      c.volleyAngle = c.angle;
      c.volleyMega = c.megaReady;
      c.megaReady = false;
      c.volleyCooldown = 0;
      c.reloadTicks = secondsToTicks(c.reloadTime);
      c.reloadTotalTicks = c.reloadTicks;
      c.stats.volleys++;
      state.events.push({
        type: "fired",
        tick,
        castleId: c.id,
        angle: c.angle,
        units: c.units,
        mega: c.volleyMega,
      });
    }

    if (c.volleyLeft > 0) {
      if (over) c.volleyLeft = 0;
      else if (c.volleyCooldown > 0) c.volleyCooldown--;
      else {
        launchRocket(state, c);
        c.volleyLeft--;
        c.volleyCooldown = volleyInterval(c, t) - 1;
      }
    }

    c.angle = turnLauncher(c.angle, t);
    if (c.reloadTicks > 0) c.reloadTicks--;
  }
}

/** Every living gunship flies one step on its held directions; then overlapping ones are parted, in seat order. */
function flyGunships(state: RoundState, held: readonly number[]): void {
  const world = terrainWorld(state.terrain);
  for (const c of state.castles) {
    if (!c.alive) continue;
    c.thrust = bitsOf(held, c.id) & STEER;
    flyStep(c, c.thrust, GUNSHIP_FLIGHT, world);
  }
  const living = state.castles.filter((c) => c.alive);
  separate(living, GUNSHIP_FLIGHT.shape, world);
}

/**
 * The launcher angle a castle will have after `ticks` more steps (it turns at a steady rate, so this is
 * exact, bit for bit). `futureAngle(state, id, 0)` is the current angle, the one a press on the next
 * step fires at. Bots use this to plan around their reaction time.
 */
export function futureAngle(
  state: RoundView,
  castleId: number,
  ticks: number,
): number {
  const c = state.castles[castleId];
  if (!c) throw new RangeError(`no castle ${castleId}`);
  let angle = c.angle;
  for (let i = 0; i < ticks; i++) angle = turnLauncher(angle, state.tuning);
  return angle;
}

function launchRocket(state: RoundState, c: Castle): void {
  const t = state.tuning;
  if (state.rockets.length >= t.maxRockets) return;
  const angle = c.volleyAngle + range(state, -t.spreadDeg, t.spreadDeg) * DEG;
  const speed =
    t.launchSpeed * (1 + range(state, -t.speedJitter, t.speedJitter));
  const l = launchState(c, t, angle, speed);
  const rocket: Rocket = {
    id: state.nextId++,
    owner: c.id,
    x: l.x,
    y: l.y,
    vx: l.vx,
    vy: l.vy,
    power: 1,
    mega: c.volleyMega,
    bomb: false,
    ghost: false,
    gates: NO_GATES,
    age: 0,
  };
  c.stats.rocketsFired++;
  // Rock on the barrel (pivot to tip: a gunship flown up against a wall) stops the rocket where the barrel enters
  // it, so it blows up on the near face instead of starting beyond the wall.
  const pivot = launcherPivot(c, t);
  const wall = segmentHit(state.terrain, pivot.x, pivot.y, l.x, l.y);
  if (!wall) {
    state.rockets.push(rocket);
    return;
  }
  rocket.x = wall.x;
  rocket.y = wall.y;
  explode(state, rocket);
}

// ---------------------------------------------------------------------------------------------
// Ghost bombers

function updateGhosts(state: RoundState, held: readonly number[]): void {
  for (const g of state.ghosts) {
    // A ghost born this step (from a barrel blast) plays from the next one.
    if (g.spawnTick > state.tick) continue;
    // Drop from where the player saw the blimp (its position after the previous tick).
    if (
      state.phase !== "over" &&
      firePressed(state, held, g.owner) &&
      isGhostLoaded(g, state.terrain)
    )
      dropGhostBomb(state, g);
    g.thrust = bitsOf(held, g.owner) & STEER;
    flyStep(g, g.thrust, GHOST_FLIGHT, GHOST_SKY);
    if (g.reloadTicks > 0) g.reloadTicks--;
  }
}

function dropGhostBomb(state: RoundState, g: Ghost): void {
  const t = state.tuning;
  g.reloadTicks = secondsToTicks(t.ghostReload);
  g.reloadTotalTicks = g.reloadTicks;
  // Ghost bombs bypass `maxRockets`: there are at most a handful, and a press must never be eaten.
  const id = state.nextId++;
  state.rockets.push({
    id,
    owner: g.owner,
    x: g.x,
    y: g.y,
    vx: g.vx,
    vy: g.vy + t.ghostBombSpeed,
    power: 1,
    mega: false,
    bomb: false,
    ghost: true,
    gates: NO_GATES,
    age: 0,
  });
  const owner = state.castles[g.owner];
  if (owner) owner.stats.ghostBombs++;
  state.events.push({
    type: "ghost-bomb-dropped",
    tick: state.tick,
    owner: g.owner,
    rocketId: id,
    x: g.x,
    y: g.y,
  });
}

// ---------------------------------------------------------------------------------------------
// Sudden death

function dropBombs(state: RoundState): void {
  const t = state.tuning;
  if (state.tick < state.nextBombTick) return;
  const sd = (state.tick - state.fuseTicks) * DT;
  const u = Math.min(1, sd / t.bombRampTime);
  const interval =
    t.bombIntervalStart + (t.bombIntervalMin - t.bombIntervalStart) * u;
  state.nextBombTick = state.tick + Math.max(1, secondsToTicks(interval));
  const alive = state.castles.filter((c) => c.alive);
  if (alive.length === 0 || state.rockets.length >= t.maxRockets) return;
  const target = alive[int(state, 0, alive.length - 1)];
  if (!target) return;
  const scatter = t.bombScatter[0] + (t.bombScatter[1] - t.bombScatter[0]) * u;
  const x = Math.min(
    WORLD_WIDTH - 10,
    Math.max(10, target.x + range(state, -scatter, scatter)),
  );
  state.rockets.push({
    id: state.nextId++,
    owner: -1,
    x,
    y: bombStartY(state.terrain, x, target.y, t.bombHeight),
    vx: range(state, -40, 40),
    vy: range(state, 40, 120),
    power: 1,
    mega: false,
    bomb: true,
    ghost: false,
    gates: NO_GATES,
    age: 0,
  });
}

/**
 * Where a sudden-death bomb above a castle at height `y` appears: `height` above it, but never above the top of the
 * world, and just under the rock when the column above the castle has a ceiling.
 */
export function bombStartY(
  grid: ReadGrid,
  x: number,
  y: number,
  height: number,
): number {
  const top = Math.max(grid.cell, y - height);
  const roof = segmentHit(grid, x, y, x, top);
  return roof && roof.t > 0 ? roof.y + grid.cell / 2 : top;
}

// ---------------------------------------------------------------------------------------------
// Round end

function checkRoundOver(state: RoundState): void {
  if (state.phase === "over") return;
  const alive = state.castles.filter((c) => c.alive);
  let result: RoundResult | null = null;
  const tick = state.tick;
  if (alive.length === 1 && alive[0]) {
    result = { winner: alive[0].id, reason: "last-standing", tick };
  } else if (alive.length === 0) {
    result = { winner: null, reason: "wipeout", tick };
  } else if (tick + 1 >= state.maxTicks) {
    let best = -1;
    let winner: number | null = null;
    for (const c of alive) {
      if (c.hp > best) {
        best = c.hp;
        winner = c.id;
      } else if (c.hp === best) {
        winner = null;
      }
    }
    result = { winner, reason: "timeout", tick };
  }
  if (!result) return;
  state.phase = "over";
  state.result = result;
  for (const c of state.castles) c.volleyLeft = 0;
  state.events.push({ type: "round-over", tick, result });
}
