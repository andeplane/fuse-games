import { arenaOf, wrapDelta, wrapX, type Arena } from "./maps.js";
import { UNREACHABLE, flyToward } from "./nav.js";
import { chance, randInt, randSpread } from "./rng.js";
import { lethal } from "./shapes.js";
import {
  FLAP_THRUST,
  FLY_GRAVITY,
  FLY_GRAVITY_LIGHT,
  FLY_MAX_RISE,
  QUEEN_EGGS,
  S,
  UNIT,
} from "./tuning.js";
import type { BotMind, Input, Round, Unit } from "./types.js";
import { centreY, held, isMilitary } from "./units.js";
import { sign, reach, distance, enemiesOf, nearest } from "./bot-targets.js";
import type { LevelRules } from "./bot.js";

/** Steps a flyer looks ahead when deciding to flap. */
const FLAP_LOOK = 4;
/** The braking a flyer counts on when it falls toward a point: about what steady flapping gives, per step. */
const BRAKE = 120;

/**
 * Whether a flyer whose middle is at `y` should press now to get to height `to`. Below the point it wants to climb
 * in proportion to the distance. Above it, it lets itself fall as fast as it can still brake before the point.
 */
function wantsFlap(unit: Unit, y: number, to: number): boolean {
  let push = 0;
  for (const left of unit.flaps)
    push += Math.min(left, FLAP_LOOK) * FLAP_THRUST;
  const gravity = unit.light ? FLY_GRAVITY_LIGHT : FLY_GRAVITY;
  const soon = unit.vy + gravity * FLAP_LOOK - push;
  const drop = to - y;
  if (drop <= 0)
    return soon > Math.max(-FLY_MAX_RISE, Math.trunc(drop / FLAP_LOOK));
  return soon > 0 && soon * soon > 2 * BRAKE * drop;
}
/** Steps of its own horizontal speed a flyer allows for when steering: about half its glide. */
const GLIDE_LOOK = 12;

/** A flyer standing on a platform walks unless its next point is this far above its middle. */
const WALK_BAND = 5 * S;

function aimFlyer(
  state: Round,
  mind: BotMind,
  level: LevelRules,
  goal: BotMind["goal"],
  target: number,
  x: number,
  y: number,
  dive = false,
): void {
  mind.goal = goal;
  mind.target = target;
  mind.tx = wrapX(x + randSpread(state, level.aimError) * S);
  mind.ty = Math.max(9 * S, y + randSpread(state, level.aimError) * S);
  mind.dive = dive;
}

/** How far above a military target a Queen comes in, to dive on it. */
const DIVE_APPROACH = Math.trunc((UNIT * 5) / 2);

/** Aim at a target: level with it for a sword, or above it for a Queen who means to dive on a fighter. */
function hunt(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
  target: Unit,
  above: boolean,
): void {
  const lift =
    above && unit.kind === "queen" && (isMilitary(target) || target.riding)
      ? DIVE_APPROACH
      : 0;
  // A sword only reaches sideways: a Warrior over or under its target comes level beside it, not on top of it.
  const dx = wrapDelta(unit.x, target.x);
  const beside =
    unit.kind === "warrior" &&
    Math.abs(dx) < 2 * UNIT &&
    Math.abs(centreY(target) - centreY(unit)) >= SWORD_BAND
      ? (dx >= 0 ? 2 : -2) * UNIT
      : 0;
  aimFlyer(
    state,
    mind,
    level,
    "hunt",
    target.slot,
    target.x + target.vx * level.lead + beside,
    centreY(target) - lift,
    unit.kind === "queen",
  );
}

function hiveCentre(arena: Arena, team: number): { x: number; y: number } {
  const holes = arena.holes[team === 0 ? 0 : 1];
  const mid = holes[Math.trunc(holes.length / 2)]!;
  return { x: mid.x, y: mid.y };
}

/** A Queen goes for the other Queen only from this close, or when the other cannot answer. */
const QUEEN_DUEL = 40 * S;

/**
 * A Queen keeps this far from any enemy fighter whose sword is ready: wider than the line of a dash and the column
 * under a diving Queen, so she is never in either.
 */
const BUBBLE = 8 * UNIT;
/** Whether a unit could start an attack now. */
const armed = (unit: Unit): boolean =>
  unit.attack === 0 && !(unit.stun > 0 && unit.regular);

/** Whether a bot teammate is already hunting `slot`. */
function claimed(state: Round, unit: Unit, slot: number): boolean {
  return state.units.some(
    (mate) =>
      mate !== unit &&
      mate.team === unit.team &&
      !mate.dead &&
      !state.humans[mate.slot] &&
      state.bots[mate.slot]!.goal === "hunt" &&
      state.bots[mate.slot]!.target === slot,
  );
}

interface FlyerPlan {
  state: Round;
  unit: Unit;
  arena: Arena;
  level: LevelRules;
  mind: BotMind;
  queen: boolean;
  pressed: boolean;
  caution: number;
  filled: number;
  royal: Unit;
  soldiers: Unit[];
}
function canDuel({ queen, level, caution, royal, pressed, unit }: FlyerPlan) {
  // A Queen who has lost no egg goes for the other Queen when the other cannot answer: her sword is cooling down,
  // she stands on a floor (a dive comes from above), or she looks the other way.
  return (
    queen &&
    level.duel &&
    caution === 0 &&
    !royal.dead &&
    royal.invuln === 0 &&
    !held(royal) &&
    (pressed ||
      !armed(royal) ||
      royal.ground >= 0 ||
      wrapDelta(unit.x, royal.x) * royal.facing < 0)
  );
}
function evade(
  { level, caution, soldiers, royal, unit, queen, state, mind }: FlyerPlan,
  duel: boolean,
): boolean {
  // A sword that is cooling down cannot answer one that is ready; a Queen on her last life answers none.
  const radius = Math.trunc((level.awareness * S * (2 + caution)) / 2);
  const ready = soldiers.filter(
    (enemy) => (armed(enemy) || lethal(enemy)) && !(duel && enemy === royal),
  );
  const threat = nearest(
    unit,
    ready.filter(
      (enemy) =>
        (distance(unit, enemy) < radius && (!armed(unit) || caution >= 2)) ||
        (queen && distance(unit, enemy) < BUBBLE),
    ),
  );
  if (threat && unit.invuln === 0) {
    // Get away from it: sideways and up.
    const away = wrapDelta(unit.x, threat.x) >= 0 ? 1 : -1;
    aimFlyer(
      state,
      mind,
      level,
      "evade",
      threat.slot,
      unit.x + away * 44 * S,
      centreY(threat) - 22 * S,
    );

    return true;
  }
  return false;
}
function defendQueen({ state, unit, mind, level, soldiers }: FlyerPlan) {
  // The Queen is on her last life: her Warriors stay with her and meet whoever comes for her.
  const own = state.units[unit.team]!;
  const raider = nearest(
    own,
    soldiers.filter((enemy) => distance(own, enemy) < 90 * S),
  );
  if (raider) hunt(state, unit, mind, level, raider, false);
  else if (!own.dead)
    aimFlyer(state, mind, level, "guard", own.slot, own.x, centreY(own));

  return !!raider || !own.dead;
}
function claimGate(
  { state, unit, mind, level, soldiers, caution, arena }: FlyerPlan,
  prey: Unit | undefined,
): boolean {
  let gate = -1,
    gateCost = UNREACHABLE * S;
  arena.gates.forEach((at, index) => {
    const owned = state.gates[index]!;
    if (owned.owner === unit.team) return;
    const guarded = soldiers.some(
      (enemy) =>
        reach(wrapDelta(enemy.x, at.x), centreY(enemy) - at.y) <
        (30 + 20 * caution) * S,
    );
    if (guarded) return;
    const cost =
      reach(wrapDelta(at.x, unit.x), at.y - centreY(unit)) +
      (at.kind === "speed" ? 80 * S : 0) -
      (owned.owner >= 0 ? 60 * S : 0) -
      (owned.user >= 0 ? 100 * S : 0);
    if (cost < gateCost) {
      gate = index;
      gateCost = cost;
    }
  });
  if (gate >= 0 && (!prey || gateCost < distance(unit, prey) + 40 * S)) {
    const at = arena.gates[gate]!;
    aimFlyer(state, mind, level, "claim", gate, at.x, at.y - 8 * S);

    return true;
  }
  return false;
}

function selectTarget(
  { state, unit, level, filled, caution, queen, royal }: FlyerPlan,
  {
    open,
    workers,
    prey,
    duel,
  }: { open: Unit[]; workers: Unit[]; prey: Unit | undefined; duel: boolean },
) {
  // The enemy Queen first, then the nearest Warrior, then the nearest Worker; a target a teammate is already on is
  // left to it. A Queen who has lost an egg leaves the other Queen to her Warriors.
  const targets: Unit[] = [];
  // A hive that is filling is a threat like a snail near its goal: the carriers come first.
  const carrier = nearest(
    unit,
    workers.filter((enemy) => enemy.carrying),
  );
  if (carrier && filled >= level.carriers && caution < 2) targets.push(carrier);
  if (
    open.includes(royal) &&
    caution === 0 &&
    (!queen || duel || !armed(royal) || distance(unit, royal) < QUEEN_DUEL)
  )
    targets.push(royal);
  const fighter = nearest(
    unit,
    open.filter((enemy) => enemy.kind === "warrior"),
  );
  if (fighter && caution < 2) targets.push(fighter);
  if (prey) targets.push(prey);
  return (
    targets.find((enemy) => !claimed(state, unit, enemy.slot)) ?? targets[0]
  );
}

function pursue(plan: FlyerPlan, enemies: Unit[], duel: boolean) {
  const { state, unit, mind, level, arena, queen, royal } = plan;
  const open = enemies.filter((enemy) => enemy.invuln === 0);

  if (!queen && state.eggs[unit.team] === 1 && !royal.dead && defendQueen(plan))
    return;
  const workers = open.filter((enemy) => enemy.kind === "worker");
  const prey = nearest(unit, workers, (enemy) =>
    enemy.gate >= 0 ? -70 * S : enemy.carrying ? -40 * S : 0,
  );

  if (queen && claimGate(plan, prey)) return;
  const target = selectTarget(plan, { open, workers, prey, duel });
  if (target) {
    hunt(state, unit, mind, level, target, true);
    return;
  }
  const home = hiveCentre(arena, unit.team);
  aimFlyer(state, mind, level, "guard", -1, home.x, home.y);
}

export function decideFlyer(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
): void {
  const arena = arenaOf(state.mapId);
  const enemies = enemiesOf(state, unit);
  const queen = unit.kind === "queen";
  const eggs = state.eggs[unit.team]!;
  const filled = state.holes[1 - unit.team]!.filter(Boolean).length;
  // A hive that is nearly full leaves no time for care: a Queen with a life to spare goes back on the attack.
  const pressed = filled >= level.press && eggs > 1;
  // Otherwise a Queen grows more careful with every egg she loses.
  const caution = !queen || pressed ? 0 : QUEEN_EGGS - eggs;
  const soldiers = enemies.filter(isMilitary);
  if (!chance(state, level.smart)) {
    // A lapse. A Warrior charges whoever is nearest; a Queen, who has a game to lose, drifts home instead.
    const anyone = queen ? undefined : nearest(unit, enemies);
    const rest = queen
      ? hiveCentre(arena, unit.team)
      : { x: unit.x, y: centreY(unit) };
    if (anyone) hunt(state, unit, mind, level, anyone, false);
    else aimFlyer(state, mind, level, "guard", -1, rest.x, rest.y);
    return;
  }
  // A rider cannot fight back and wins the game if left alone: it comes before everything but a last life.
  const rider = state.units[state.snail.rider];
  if (rider && rider.team !== unit.team && rider.invuln === 0 && caution < 2) {
    hunt(state, unit, mind, level, rider, false);
    return;
  }
  const royal = state.units[1 - unit.team]!;

  const plan = {
    state,
    unit,
    mind,
    level,
    arena,
    queen,
    pressed,
    caution,
    filled,
    royal,
    soldiers,
  };
  const duel = canDuel(plan);
  if (evade(plan, duel)) return;
  pursue(plan, enemies, duel);
}
/** Steps a bot goes on wanting an attack it decided on, and holds a dive. */
const INTENT_STEPS = 10;
/** A sword is worth swinging at an enemy within 3 units ahead (plus the bot's own misjudgement) and 1 unit of height. */
const SWORD_REACH = 3 * UNIT,
  SWORD_BAND = UNIT;
/** An enemy fighter this close could strike on its next step. */
const DANGER_REACH = 2 * UNIT;

function diveOpening(
  unit: Unit,
  enemy: Unit,
  mind: BotMind,
  { dx, dy }: { dx: number; dy: number },
) {
  const deep = enemy.kind === "queen" ? 4 * UNIT : SWORD_REACH + mind.noise;
  return (
    unit.kind === "queen" &&
    unit.ground < 0 &&
    Math.abs(dx) < UNIT &&
    dy > UNIT &&
    dy < deep
  );
}
function mustParry(enemy: Unit, mind: BotMind, dx: number) {
  // A fighter close enough to strike first, or a sword already coming this way: strike back, so the swords glance.
  return (
    isMilitary(enemy) &&
    (lethal(enemy)
      ? enemy.facing === -sign(dx)
      : armed(enemy) && Math.abs(dx) < DANGER_REACH + (mind.noise >> 1))
  );
}
/**
 * The opening a flyer sees this step, if any: which way to swing its sword (-1 or 1), or 2 for a dive. A Warrior
 * swings when an enemy is level, within reach and it is already moving at it; a Queen dives when one is under her.
 */
function opening(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
): number {
  for (const enemy of enemiesOf(state, unit)) {
    if (enemy.invuln > 0) continue;
    const dx = wrapDelta(enemy.x, unit.x),
      dy = centreY(enemy) - centreY(unit);

    if (diveOpening(unit, enemy, mind, { dx, dy }))
      return chance(state, level.swing) ? 2 : 0;
    if (Math.abs(dy) >= SWORD_BAND || Math.abs(dx) >= SWORD_REACH + mind.noise)
      continue;
    const closing = sign(unit.vx) === sign(dx) && dx !== 0;
    if (closing && chance(state, level.swing)) return sign(dx) || 1;
    if (mustParry(enemy, mind, dx) && chance(state, level.parry))
      return sign(dx) || unit.facing;
  }
  return 0;
}

function steerAttack(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
  dir: number,
) {
  if (mind.strike > 0) mind.strike -= 1;
  if (mind.plunge > 0) mind.plunge -= 1;
  const seen =
    armed(unit) || unit.diving ? opening(state, unit, mind, level) : 0;
  if (seen === 2) mind.plunge = INTENT_STEPS;
  else if (seen !== 0) {
    mind.strike = INTENT_STEPS;
    dir = seen;
  }
  const attack = mind.strike > 0 && armed(unit);
  if (attack) mind.strike = 0;

  return { dir, attack };
}

function flightInput(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
  {
    dir,
    attack,
    dx,
    y,
    point,
  }: {
    dir: number;
    attack: boolean;
    dx: number;
    y: number;
    point: { y: number };
  },
): Input {
  // A Queen also dives to get down: when her next point is well below and nearly under her.
  const drop =
    mind.dive &&
    unit.ground < 0 &&
    Math.abs(dx) < UNIT &&
    point.y > y + 2 * UNIT;
  const dive = unit.kind === "queen" && (mind.plunge > 0 || drop);
  if (mind.flapWait > 0) mind.flapWait -= 1;
  // Flap when coasting would leave the unit below where it wants to be. On a platform with nothing to climb
  // for, it walks instead.
  const sinking = wantsFlap(unit, y, point.y);
  const walking = unit.ground >= 0 && point.y > y - WALK_BAND;
  const flap = !dive && sinking && !walking && mind.flapWait === 0;
  if (flap)
    mind.flapWait = level.flapMin + randInt(state, level.flapJitter + 1);
  return {
    left: dir < 0,
    right: dir > 0,
    down: dive,
    held: flap,
    pressed: flap,
    attack,
  };
}

export function steerFlyer(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
): Input {
  const y = centreY(unit);
  const point = flyToward(state.mapId, unit.x, y, mind.tx, mind.ty);
  const dx = wrapDelta(point.x, unit.x);
  // A flyer glides on when it lets go, so it steers for where the glide would take it.
  const ahead = dx - unit.vx * GLIDE_LOOK;
  let dir: number = Math.abs(ahead) > 2 * S ? sign(ahead) : 0;
  const under = arenaOf(state.mapId).solids[unit.ground];
  // Standing right over a point below it: off the nearer end of the platform.
  if (under && dir === 0 && point.y > y + WALK_BAND)
    dir = 2 * wrapDelta(unit.x, under.x) >= under.w ? 1 : -1;

  const action = steerAttack(state, unit, mind, level, dir);
  return flightInput(state, unit, mind, level, { ...action, dx, y, point });
}
