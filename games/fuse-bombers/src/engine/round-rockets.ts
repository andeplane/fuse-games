import { atan2, cos, hypot, sin } from "./det-math.js";
import { castleCenter, DEG, GHOST_SKY, insideGate } from "./geometry.js";
import { GHOST_FLIGHT, placeClear } from "./flight.js";
import { carveCircle } from "./grid.js";
import { range } from "./rng.js";
import { DT, secondsToTicks, SUBSTEPS } from "./tuning.js";
import type {
  Castle,
  Gate,
  Ghost,
  RoundState,
  RoundView,
  Rocket,
  Vec2,
} from "./types.js";
import { collectCrates } from "./round-pickups.js";
import { advanceRocket } from "./rocket-contact.js";

/** Damage multiplier currently applied to everything (grows during sudden death). */
export function damageScale(state: RoundView): number {
  const sd = Math.max(0, state.tick - state.fuseTicks) * DT;
  return 1 + sd / state.tuning.damageRampTime;
}

function spawnGhost(state: RoundState, c: Castle): void {
  const t = state.tuning;
  if (!t.ghosts || state.ghosts.some((g) => g.owner === c.id)) return;
  const reload = secondsToTicks(t.ghostFirstReload);
  const ghost: Ghost = {
    owner: c.id,
    // At rest above the wreck (inside the world's edges), in play from the next step.
    x: c.x,
    y: Math.max(t.ghostMargin, c.y - t.ghostRise),
    vx: 0,
    vy: 0,
    thrust: 0,
    reloadTicks: reload,
    reloadTotalTicks: reload,
    spawnTick: state.tick + 1,
  };
  placeClear(ghost, GHOST_FLIGHT.shape, GHOST_SKY);
  state.ghosts.push(ghost);
  state.events.push({
    type: "ghost-spawned",
    tick: state.tick,
    owner: c.id,
    x: ghost.x,
    y: ghost.y,
  });
}

function ghostBombHit(
  state: RoundState,
  r: Rocket,
  castleIds: number[],
  damage: number,
): void {
  // Aftermath bombs still carve craters, but gameplay events stop with the round.
  if (state.phase === "over") return;
  state.events.push({
    type: "ghost-bomb-hit",
    tick: state.tick,
    owner: r.owner,
    rocketId: r.id,
    x: r.x,
    y: r.y,
    castleIds,
    damage,
  });
}

// Rockets

function rocketDamage(state: RoundState, r: Rocket): number {
  const t = state.tuning;
  const base = r.ghost
    ? t.ghostBombDamage
    : r.bomb
      ? t.bombDamage
      : t.rocketDamage;
  return (
    base * r.power * (r.mega ? t.megaDamageFactor : 1) * damageScale(state)
  );
}

export function updateRockets(state: RoundState): void {
  const rockets = state.rockets;
  const count = rockets.length;
  const born: Rocket[] = [];
  const maxAge = secondsToTicks(state.tuning.rocketMaxAge);
  let write = 0;
  for (let i = 0; i < count; i++) {
    const r = rockets[i];
    if (!r) continue;
    if (!simulateRocket(state, r, born, count)) continue;
    if (r.age <= maxAge) rockets[write++] = r;
    else rocketExploded(state, r, "expired");
  }
  rockets.length = write;
  for (const r of born) rockets.push(r);
}

/** Moves one rocket through this tick's sub-steps. Returns false when it is gone. */
function simulateRocket(
  state: RoundState,
  r: Rocket,
  born: Rocket[],
  liveCount: number,
): boolean {
  for (let s = 0; s < SUBSTEPS; s++) {
    if (advanceAndResolveContact(state, r)) return false;
    if (r.ghost) continue;
    for (const g of state.gates) {
      if (insideGate(g.x, g.y, g, r.x, r.y) && !r.gates.includes(g.id)) {
        splitRocket(state, r, g, born, liveCount);
      }
    }

    if (r.owner >= 0 && state.phase !== "over") {
      collectCrates(state, r);
    }
  }
  r.age++;
  return true;
}

/** Resolve one sub-step. An off-screen projectile vanishes without a hit event. */
function advanceAndResolveContact(state: RoundState, r: Rocket): boolean {
  const contact = advanceRocket(state, r, r.owner);
  if (!contact) return false;
  if (contact.castle) {
    const c = contact.castle;
    const dealt = damageCastle(state, c, rocketDamage(state, r), r, "direct");
    if (r.ghost) ghostBombHit(state, r, dealt ? [c.id] : [], dealt);
  } else if (contact.kind === "terrain") explode(state, r);
  return true;
}

function splitRocket(
  state: RoundState,
  r: Rocket,
  g: Gate,
  born: Rocket[],
  liveCount: number,
): void {
  const t = state.tuning;
  r.gates = [...r.gates, g.id];
  const n = g.multiplier;
  const room = Math.max(
    0,
    t.maxRockets - t.splitReserve - (liveCount + born.length),
  );
  const created = Math.min(n - 1, room);
  // Children the cap would not allow are folded into the power of the ones that exist, so the
  // swarm hits just as hard even when it is drawn with fewer rockets.
  r.power *= n / (created + 1);
  if (r.owner >= 0) {
    const owner = state.castles[r.owner];
    if (owner) owner.stats.gateSplits++;
  }
  state.events.push({
    type: "gate-split",
    tick: state.tick,
    gateId: g.id,
    multiplier: n,
    owner: r.owner,
    x: r.x,
    y: r.y,
    created,
  });
  if (created === 0) return;

  const speed = hypot(r.vx, r.vy);
  const dir = atan2(r.vy, r.vx);
  const fan = Math.min(t.splitFanMaxDeg, t.splitFanPerChildDeg * (n - 1)) * DEG;
  const slots = created + 1;
  const parentSlot = Math.floor(created / 2);
  for (let j = 0; j < slots; j++) {
    const a = dir + fan * (j / created - 0.5) + range(state, -0.3, 0.3) * DEG;
    const v =
      speed * (1 + range(state, -t.splitSpeedJitter, t.splitSpeedJitter));
    if (j === parentSlot) {
      r.vx = cos(a) * v;
      r.vy = sin(a) * v;
      continue;
    }
    born.push({
      id: state.nextId++,
      owner: r.owner,
      x: r.x,
      y: r.y,
      vx: cos(a) * v,
      vy: sin(a) * v,
      power: r.power,
      mega: r.mega,
      bomb: r.bomb,
      ghost: r.ghost,
      gates: r.gates,
      age: r.age,
    });
  }
}

export function explode(state: RoundState, r: Rocket): void {
  const t = state.tuning;
  const base = r.ghost
    ? t.ghostCraterRadius
    : r.bomb
      ? t.bombCraterRadius
      : t.craterRadius * (r.mega ? t.megaCraterFactor : 1);
  const radius = base * Math.min(2.5, Math.sqrt(r.power));
  if (!crater(state, r, radius)) rocketExploded(state, r, "ground");
  const reach = radius + t.castleRadius;
  const damage = rocketDamage(state, r) * t.splashFactor;
  const hits: number[] = [];
  let dealt = 0;
  for (const c of state.castles) {
    if (!c.alive || c.id === r.owner) continue;
    const center = castleCenter(c);
    const dx = r.x - center.x;
    const dy = r.y - center.y;
    if (dx * dx + dy * dy >= reach * reach) continue;
    const d = damageCastle(state, c, damage, r, "splash");
    if (d > 0) hits.push(c.id);
    dealt += d;
  }
  if (r.ghost) ghostBombHit(state, r, hits, dealt);
}

function rocketExploded(
  state: RoundState,
  r: Rocket,
  cause: "ground" | "expired",
): void {
  state.events.push({
    type: "rocket-exploded",
    tick: state.tick,
    owner: r.owner,
    x: r.x,
    y: r.y,
    cause,
  });
}

/** Carves a crater and reports it. Returns false when the terrain did not change. */
function crater(
  state: RoundState,
  source: Rocket,
  radius: number,
  { x, y }: Vec2 = source,
): boolean {
  const changed = carveCircle(state.terrain, x, y, radius);
  if (!changed) return false;
  state.events.push({
    type: "crater",
    tick: state.tick,
    owner: source.owner,
    x,
    y,
    radius,
    col0: changed.col0,
    row0: changed.row0,
    col1: changed.col1,
    row1: changed.row1,
  });
  return true;
}

/** Damages a castle with rocket `r`'s explosion; returns the damage dealt (0 when it had no effect). */
function damageCastle(
  state: RoundState,
  c: Castle,
  amount: number,
  r: Rocket,
  kind: "direct" | "splash",
): number {
  if (state.phase === "over" || !c.alive || amount <= 0) return 0;
  const owner = r.owner;
  const attacker = owner >= 0 ? state.castles[owner] : undefined;
  if (attacker) {
    attacker.stats.damageDealt += amount;
    if (r.ghost) attacker.stats.ghostDamage += amount;
  }
  const base = {
    type: "hit" as const,
    tick: state.tick,
    castleId: c.id,
    owner,
    x: r.x,
    y: r.y,
    splash: kind === "splash",
  };
  if (c.shieldHp > 0) {
    c.shieldHp = Math.max(0, c.shieldHp - amount);
    state.events.push({ ...base, damage: amount, shielded: true });
    if (c.shieldHp === 0)
      state.events.push({
        type: "shield-popped",
        tick: state.tick,
        castleId: c.id,
      });
    return amount;
  }
  c.hp = Math.max(0, c.hp - amount);
  c.lastHitBy = owner;
  state.events.push({ ...base, damage: amount, shielded: false });
  if (c.hp > 0) return amount;

  c.alive = false;
  c.shieldHp = 0;
  c.volleyLeft = 0;
  c.vx = c.vy = c.thrust = 0;
  if (attacker && attacker !== c) attacker.stats.kills++;
  state.events.push({
    type: "castle-destroyed",
    tick: state.tick,
    castleId: c.id,
    by: owner,
    x: c.x,
    y: c.y,
  });
  // The wreck blows a big crater where it flew (harmless in open air).
  crater(state, r, state.tuning.wreckCraterRadius, c);
  spawnGhost(state, c);
  return amount;
}
