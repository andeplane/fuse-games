import {
  MIN_FEET,
  SPEED_CAP,
  incrementCounter,
  createWorld,
  createCombat,
  cancel,
  endDash,
  S,
  BODY,
  HALF,
  type World,
  type Tuning,
} from "./world.js";
import { step, type Boost } from "./step.js";
import { stepHazards } from "./hazards.js";
import { gain } from "./zones.js";
import { PUSH_TICKS } from "./zone-rules.js";
import { stepCombat } from "./combat.js";
import {
  clearPower,
  freshPower,
  stepPowerUps,
  tickPower,
} from "./power-ups.js";
import {
  DASH_KNOCK,
  DASH_LIFT,
  HARPOON_LIFT,
  HARPOON_PULL,
  bonusRefill,
} from "./power-rules.js";
import { finishContest, COUNTDOWN_TICKS, ROUND_TICKS } from "./contest.js";
import { freshKit, pruneBombEvents, stepBombs } from "./bomb.js";
import { FALL_SHIELD, KO_SHIELD } from "./bomb-rules.js";
import { freshMind } from "./bot-mind.js";

import { inPlay, type Arena, type Keeper } from "./arena-state.js";

/** What a keeper's power does in the movement kernel; a fresh object every call. */
export function boostOf(
  keeper: Pick<Keeper, "power">,
  jumpMode: Tuning["jumpMode"],
): Boost {
  const kind = keeper.power.kind;
  if (kind !== "triple" && kind !== "dash") return { refill: 0, dash: false };
  return { refill: bonusRefill(kind, jumpMode), dash: kind === "dash" };
}
/** Body boxes touch, with a little slack so a fast dash cannot skip a rival. */
function bodiesTouch(a: World, b: World): boolean {
  const slack = 4 * S;
  return (
    Math.abs(a.x - b.x) < 2 * HALF + slack &&
    a.feet - BODY < b.feet + slack &&
    b.feet - BODY < a.feet + slack
  );
}
interface Impact {
  by: Keeper;
  target: string;
  vx: number;
  vy: number;
  x: number;
  y: number;
  /** A Harpoon hit: pull toward `by` instead of the pushed impulse. */
  pull: boolean;
}

function startRound(arena: Arena, connected: Keeper[]) {
  const c = arena.contest;
  c.phase = "active";
  c.elapsed = 0;
  c.entries = connected.map((k) => ({
    id: k.id,
    slot: k.slot,
    score: 0,
    out: false,
  }));
  arena.combat = createCombat(arena.tuning.experiment, arena.tuning.map);
  arena.hit = null;
  // Every pad is ready with a fresh draw for the round.
  for (const pad of arena.pads) {
    pad.cooldown = 0;
    pad.cycle = (pad.cycle + 1) >>> 0;
  }
  arena.pickupEvents = [];
  arena.shieldPops = [];
  arena.bombs = [];
  arena.blasts = [];
  arena.knockouts = [];
  for (const k of arena.keepers) {
    k.world = createWorld(arena.tuning, k.slot);
    k.world.tick = arena.tick - 1;
    k.hits = 0;
    k.spawnGuard = FALL_SHIELD;
    k.power = freshPower();
    k.bomb = freshKit();
    k.pushedBy = "";
    k.pushed = 0;
    if (k.mind) k.mind = freshMind();
  }
}
function prepareContest(arena: Arena) {
  const c = arena.contest;
  const connected = arena.keepers.filter((k) => k.connected);
  if (c.phase === "waiting" && connected.length >= 2) c.phase = "countdown";
  if (c.phase === "countdown") {
    if (connected.length < 2) {
      c.phase = "waiting";
      c.elapsed = 0;
    } else if (++c.elapsed === COUNTDOWN_TICKS) {
      startRound(arena, connected);
    }
  }
  if (c.phase === "active") {
    for (const entry of c.entries)
      if (!arena.keepers.some((k) => k.id === entry.id && k.connected))
        entry.out = true;
  }
}

function updateGuard(keeper: Keeper, wasReturning: boolean, reset: boolean) {
  const w = keeper.world;
  const blasted =
    keeper.bomb.fate === "bomb" ||
    keeper.bomb.fate === "self" ||
    keeper.bomb.fate === "hazard";
  keeper.spawnGuard =
    wasReturning && !w.respawn
      ? blasted
        ? KO_SHIELD
        : FALL_SHIELD
      : reset
        ? FALL_SHIELD
        : Math.max(0, keeper.spawnGuard - 1);
  if (reset || w.respawn) clearPower(keeper);
  else tickPower(keeper);
}

function recordFall(arena: Arena, keeper: Keeper) {
  const w = keeper.world;
  keeper.bomb.fate = "fall";
  keeper.bomb.by = "";
  // A push is never credited across a death.
  keeper.pushed = 0;
  keeper.pushedBy = "";
  if (arena.tuning.rules !== "free") {
    const entry = arena.contest.entries.find((e) => e.id === keeper.id)!;
    if (arena.tuning.rules === "elimination") {
      entry.out = true;
      cancel(w);
    } else entry.score -= 2;
  }
}

interface MovementFrame {
  playing: boolean;
  victims: { id: string; x: number; feet: number }[];
  pending: Impact[];
  dashers: Keeper[];
}

function moveKeeper(arena: Arena, keeper: Keeper, frame: MovementFrame) {
  const { playing, victims, pending, dashers } = frame;
  const w = keeper.world;
  if (arena.tuning.rules !== "free") w.input.reset = false;
  w.combat = arena.combat;
  keeper.pushed = Math.max(0, keeper.pushed - 1);
  if (!keeper.pushed) keeper.pushedBy = "";
  const oldDeaths = w.deaths;
  const wasReturning = w.respawn > 0,
    wasDashing = w.dash > 0,
    reset = w.input.reset && !w.previous.reset;
  if (playing && inPlay(arena, keeper)) {
    const pull = keeper.power.kind === "harpoon";
    step(
      w,
      {
        rivals: victims.filter((v) => v.id !== keeper.id),
        hit: (target, vx, vy, x, y) =>
          pending.push({ by: keeper, target, vx, vy, x, y, pull }),
      },
      boostOf(keeper, arena.tuning.jumpMode),
    );
    if (wasDashing || w.dash > 0) dashers.push(keeper);
    updateGuard(keeper, wasReturning, reset);
  } else {
    cancel(w);
    w.tick++;
  }
  // A personal return does not reset shared props. With one keeper, retain the solo reset behavior.
  if (reset && arena.keepers.length === 1) arena.combat = w.combat;
  w.combat = arena.combat;

  if (w.deaths > oldDeaths) recordFall(arena, keeper);
}

function dashImpact(dasher: Keeper, rival: Keeper): Impact {
  const w = dasher.world;
  // sqrt of an exact integer sum rounds alike on every engine; hypot need not.
  const dx = rival.world.x - w.x,
    dy = rival.world.feet - w.feet,
    d = Math.sqrt(dx * dx + dy * dy),
    ux = d ? dx / d : w.facing,
    uy = d ? dy / d : 0;
  return {
    by: dasher,
    target: rival.id,
    vx: Math.round(ux * DASH_KNOCK * S),
    vy: Math.min(
      -DASH_LIFT * S,
      Math.round(uy * DASH_KNOCK * S) - DASH_LIFT * S,
    ),
    x: Math.round((w.x + rival.world.x) / 2),
    y: Math.max(
      MIN_FEET,
      Math.round((w.feet + rival.world.feet) / 2 - BODY / 2),
    ),
    pull: false,
  };
}

function open(arena: Arena, k: Keeper) {
  return inPlay(arena, k) && !k.world.respawn && !k.spawnGuard;
}

function resolveDashes(arena: Arena, { dashers, pending }: MovementFrame) {
  // Dash bump: a dash that touches rivals after everyone moved knocks each of
  // them away from the dasher once, and ends.
  for (const dasher of dashers) {
    const w = dasher.world;
    if (w.respawn || !inPlay(arena, dasher)) continue;
    let bumped = false;
    for (const rival of arena.keepers) {
      if (
        rival === dasher ||
        !open(arena, rival) ||
        !bodiesTouch(w, rival.world)
      )
        continue;
      pending.push(dashImpact(dasher, rival));
      bumped = true;
    }
    if (bumped) endDash(w);
  }
}

function applyImpact(arena: Arena, impact: Impact) {
  const victim = arena.keepers.find((k) => k.id === impact.target)!;
  if (victim.world.respawn || victim.spawnGuard || !inPlay(arena, victim))
    return;
  let { vx, vy } = impact;
  // Toward the hooking keeper instead of away, lifted off the ground. A
  // hooker who fell out this step is already below the arena, so the rival
  // gets the ordinary push instead of a pull into the pit.
  if (impact.pull && !impact.by.world.respawn) {
    const by = impact.by.world,
      dx = by.x - victim.world.x,
      dy = by.feet - victim.world.feet,
      d = Math.sqrt(dx * dx + dy * dy) || 1;
    vx = Math.round((dx / d) * HARPOON_PULL * S);
    vy = Math.round((dy / d) * HARPOON_PULL * S) - HARPOON_LIFT * S;
  }
  const cap = SPEED_CAP;
  victim.world.vx = Math.max(-cap, Math.min(cap, victim.world.vx + vx));
  victim.world.vy = Math.max(-cap, Math.min(cap, victim.world.vy + vy));
  victim.world.grounded = false;
  victim.world.coyote = 0;
  victim.pushedBy = impact.by.id;
  victim.pushed = PUSH_TICKS;
  impact.by.hits = incrementCounter(impact.by.hits);
  if (arena.tuning.rules === "score") {
    // Three times from inside the crown zone (12B).
    arena.contest.entries.find((e) => e.id === impact.by.id)!.score += gain(
      arena.tuning,
      impact.by.world.x,
      impact.by.world.feet,
    );
    victim.spawnGuard = FALL_SHIELD;
  }
  arena.hit = {
    tick: arena.tick,
    by: impact.by.id,
    target: victim.id,
    x: impact.x,
    y: impact.y,
  };
}

/** Stable slot order owns contested props; player impulses use pre-step hurt shapes and commit together. */
export function stepArena(arena: Arena, running = true): void {
  arena.tick++;
  pruneBombEvents(arena);
  const competitive = arena.tuning.rules !== "free",
    c = arena.contest;

  if (competitive && running) prepareContest(arena);
  const canPlay = (k: Keeper) => inPlay(arena, k);
  const playing = running && (!competitive || c.phase === "active");

  const victims = arena.keepers
    .filter((k) => open(arena, k))
    .map((k) => ({ id: k.id, x: k.world.x, feet: k.world.feet }));
  const pending: Impact[] = [];
  const dashers: Keeper[] = [];

  const frame = { playing, victims, pending, dashers };
  for (const keeper of arena.keepers) moveKeeper(arena, keeper, frame);
  resolveDashes(arena, frame);
  for (const impact of pending) applyImpact(arena, impact);
  if (playing && arena.keepers.some(canPlay)) {
    const holder = arena.keepers[0]!.world;
    holder.combat = arena.combat;
    stepCombat(
      holder,
      arena.keepers.filter(canPlay).map((k) => k.world),
    );
    stepPowerUps(arena, canPlay);
    stepBombs(arena, canPlay);
    stepHazards(arena, canPlay);
  }
  for (const k of arena.keepers) k.world.combat = arena.combat;
  if (competitive && playing) {
    c.elapsed++;
    if (
      c.elapsed >= ROUND_TICKS ||
      c.entries.filter((e) => !e.out).length <= 1
    ) {
      finishContest(c, arena.tuning.rules);
      // Powers end with the round; the pickup tally stays for the results.
      for (const k of arena.keepers) {
        cancel(k.world);
        clearPower(k);
      }
      arena.bombs = [];
    }
  }
}
export {
  createArena,
  inPlay,
  syncKeepers,
  type Keeper,
  type Arena,
  type HitEvent,
  type Member,
} from "./arena-state.js";
export { encodeArena, decodeArena } from "./arena-codec.js";
