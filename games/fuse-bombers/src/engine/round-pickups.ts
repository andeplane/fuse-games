import { CRATE_BOB, crateYAt, gatePositionAt } from "./geometry.js";
import { cellSolid, type Grid } from "./grid.js";
import { random, range, weighted } from "./rng.js";
import { skyZones, type Rect } from "./temple-map.js";
import { CARDS, secondsToTicks, type Card } from "./tuning.js";
import type { Castle, Crate, Gate, RoundState, Rocket } from "./types.js";

// Gates and crates

/** Tries per gate or crate at finding a spot in the sky before giving up until later. */
const PLACE_ATTEMPTS = 16;
/** Gates and crates prefer to keep this far from a living castle's hit circle. */
const CASTLE_CLEARANCE = 60;
/** A gate refill or a crate is tried again this often (in ticks, 0.5 s) when the sky had no room. */
const PLACE_RETRY_TICKS = 30;

/** Whether two boxes are at least `gap` apart along one axis (so they do not overlap). */
function apart(a: Rect, b: Rect, gap: number): boolean {
  return (
    a.x1 + gap <= b.x0 ||
    b.x1 + gap <= a.x0 ||
    a.y1 + gap <= b.y0 ||
    b.y1 + gap <= a.y0
  );
}

/** Whether no rock cell touches the box. */
function clearOfRock(grid: Grid, b: Rect): boolean {
  const c = grid.cell;
  for (let row = Math.floor(b.y0 / c); row * c < b.y1; row++)
    for (let col = Math.floor(b.x0 / c); col * c < b.x1; col++)
      if (cellSolid(grid, col, row)) return false;
  return true;
}

/** Whether the box keeps `CASTLE_CLEARANCE` from every living castle's hit circle. */
function clearOfCastles(state: RoundState, b: Rect): boolean {
  const reach = state.tuning.castleRadius + CASTLE_CLEARANCE;
  return state.castles.every((c) => {
    if (!c.alive) return true;
    const dx = Math.max(b.x0 - c.x, 0, c.x - b.x1);
    const dy = Math.max(b.y0 - c.y, 0, c.y - b.y1);
    return dx * dx + dy * dy >= reach * reach;
  });
}

/** The area a gate sweeps while drifting between `minX` and `maxX` and bobbing round `baseY`. */
export function gateBox(
  g: Pick<Gate, "minX" | "maxX" | "baseY" | "width" | "height" | "bobAmp">,
): Rect {
  return {
    x0: g.minX - g.width / 2,
    y0: g.baseY - g.height / 2 - g.bobAmp,
    x1: g.maxX + g.width / 2,
    y1: g.baseY + g.height / 2 + g.bobAmp,
  };
}

/** The area a crate covers while bobbing. */
export function crateBox(k: Pick<Crate, "x" | "baseY" | "radius">): Rect {
  return {
    x0: k.x - k.radius,
    y0: k.baseY - k.radius - CRATE_BOB,
    x1: k.x + k.radius,
    y1: k.baseY + k.radius + CRATE_BOB,
  };
}

/** A sky zone that fits a `w × h` box, picked with odds by area (one RNG draw), or undefined if none fits. */
function pickZone(state: RoundState, w: number, h: number): Rect | undefined {
  const fits = skyZones.filter((z) => z.x1 - z.x0 >= w && z.y1 - z.y0 >= h);
  if (fits.length === 0) return undefined;
  return weighted(state, fits, (z) => (z.x1 - z.x0) * (z.y1 - z.y0));
}

/**
 * Seeded spots in the map's sky zones until one is free: `make` turns a zone into a candidate and its box, which
 * must hold no rock and pass `free`. A spot that also keeps clear of the castles wins; otherwise the first free
 * one does, even when that puts it right over a castle: with 16 tries all near castles, a crate or gate on top of one
 * is intended (a crate there is just a card for whoever's rocket touches it, a gate a multiplier), better than none.
 * Undefined when the sky has no room (the caller tries again later).
 */
function placeInSky<S>(
  state: RoundState,
  size: readonly [number, number],
  make: (zone: Rect) => { spot: S; box: Rect },
  free: (box: Rect) => boolean,
): S | undefined {
  let fallback: S | undefined;
  for (let attempt = 0; attempt < PLACE_ATTEMPTS; attempt++) {
    const zone = pickZone(state, size[0], size[1]);
    if (!zone) return undefined;
    const { spot, box } = make(zone);
    if (!free(box) || !clearOfRock(state.terrain, box)) continue;
    if (clearOfCastles(state, box)) return spot;
    fallback ??= spot;
  }
  return fallback;
}

/**
 * A gate drifts and bobs inside one sky zone, in a box that holds no rock and keeps `gateSpacing` from every
 * other live gate's box and clear of the crates present when it spawns (crates avoid gates in turn), so gates
 * never overlap rock, each other or crates. Keeping clear of castles is a preference.
 */
export function spawnGate(state: RoundState, lifeFraction = 1): boolean {
  const t = state.tuning;
  const [w, h, bob] = [t.gateWidth, t.gateHeight, t.gateBobAmp];
  const gates = state.gates.map(gateBox);
  const crates = state.crates.map(crateBox);
  const spot = placeInSky(
    state,
    [w, h + 2 * bob],
    (zone) => {
      const half = Math.min(t.gateDriftRange, (zone.x1 - zone.x0 - w) / 2);
      const cx = range(state, zone.x0 + w / 2 + half, zone.x1 - w / 2 - half);
      const baseY = range(state, zone.y0 + h / 2 + bob, zone.y1 - h / 2 - bob);
      const [minX, maxX] = [cx - half, cx + half];
      const shape = { minX, maxX, baseY, width: w, height: h, bobAmp: bob };
      return { spot: { minX, maxX, baseY }, box: gateBox(shape) };
    },
    (box) =>
      gates.every((g) => apart(g, box, t.gateSpacing)) &&
      crates.every((k) => apart(k, box, 10)),
  );
  if (!spot) return false;
  const { multiplier } = weighted(state, t.gateMultipliers, (m) => m.weight);
  const life = range(state, t.gateLife[0], t.gateLife[1]) * lifeFraction;
  const gate: Gate = {
    id: state.nextId++,
    multiplier,
    x: 0,
    y: 0,
    width: w,
    height: h,
    spawnTick: state.tick,
    expireTick: state.tick + Math.max(1, secondsToTicks(life)),
    x0: range(state, spot.minX, spot.maxX),
    vx:
      range(state, t.gateDriftSpeed[0], t.gateDriftSpeed[1]) *
      (random(state) < 0.5 ? -1 : 1),
    minX: spot.minX,
    maxX: spot.maxX,
    baseY: spot.baseY,
    bobAmp: bob,
    bobPeriodTicks: secondsToTicks(t.gateBobPeriod * range(state, 0.8, 1.2)),
    bobPhase: range(state, 0, Math.PI * 2),
  };
  const p = gatePositionAt(gate, state.tick);
  gate.x = p.x;
  gate.y = p.y;
  state.gates.push(gate);
  state.events.push({
    type: "gate-spawned",
    tick: state.tick,
    gateId: gate.id,
    multiplier,
  });
  return true;
}

export function updateGates(state: RoundState): void {
  const tick = state.tick;
  let expired = 0;
  for (let i = 0; i < state.gates.length; i++) {
    const g = state.gates[i];
    if (!g) continue;
    if (tick >= g.expireTick) {
      state.events.push({ type: "gate-expired", tick, gateId: g.id });
      state.gates.splice(i, 1);
      i--;
      expired++;
      continue;
    }
    const p = gatePositionAt(g, tick);
    g.x = p.x;
    g.y = p.y;
  }
  // Expired gates respawn at once; gates that found no room earlier try again every so often.
  const count = state.tuning.gateCounts[state.castles.length] ?? 5;
  const retry = tick % PLACE_RETRY_TICKS === 0;
  const missing = count - state.gates.length;
  for (let i = 0; i < missing && (i < expired || retry); i++)
    if (!spawnGate(state)) break;
}

/**
 * A crate bobs in a sky zone, clear of rock, of every live gate's box and of other crates. Returns false when the sky
 * had no room.
 */
function spawnCrate(state: RoundState): boolean {
  const t = state.tuning;
  const r = t.crateRadius;
  const gates = state.gates.map(gateBox);
  const crates = state.crates.map(crateBox);
  const spot = placeInSky(
    state,
    [2 * r, 2 * (r + CRATE_BOB)],
    (zone) => {
      const x = range(state, zone.x0 + r, zone.x1 - r);
      const baseY = range(
        state,
        zone.y0 + r + CRATE_BOB,
        zone.y1 - r - CRATE_BOB,
      );
      return { spot: { x, baseY }, box: crateBox({ x, baseY, radius: r }) };
    },
    (box) =>
      gates.every((g) => apart(g, box, 10)) &&
      crates.every((k) => apart(k, box, 100)),
  );
  if (!spot) return false;
  const card = weighted(state, CARDS, (c) => t.cardWeights[c]);
  const crate: Crate = {
    id: state.nextId++,
    card,
    x: spot.x,
    y: 0,
    radius: r,
    baseY: spot.baseY,
    bobPhase: range(state, 0, Math.PI * 2),
    spawnTick: state.tick,
  };
  crate.y = crateYAt(crate.baseY, crate.bobPhase, crate.spawnTick, state.tick);
  state.crates.push(crate);
  state.events.push({
    type: "crate-spawned",
    tick: state.tick,
    crateId: crate.id,
    card,
    x: crate.x,
    y: crate.y,
  });
  return true;
}

export function updateCrates(state: RoundState): void {
  const t = state.tuning;
  const max = t.crateCounts[state.castles.length] ?? 2;
  if (
    state.phase !== "over" &&
    state.crates.length < max &&
    state.tick >= state.nextCrateTick
  ) {
    // A sky with no room (rock carved away, gates in the way) is tried again soon, not after a full respawn wait.
    state.nextCrateTick =
      state.tick +
      (spawnCrate(state)
        ? secondsToTicks(range(state, t.crateRespawn[0], t.crateRespawn[1]))
        : PLACE_RETRY_TICKS);
  }
  for (const k of state.crates)
    k.y = crateYAt(k.baseY, k.bobPhase, k.spawnTick, state.tick);
}

function applyCard(state: RoundState, c: Castle, card: Card): void {
  const t = state.tuning;
  switch (card) {
    case "unit":
      c.units = Math.min(t.maxUnits, c.units + 1);
      break;
    case "shield":
      c.shieldHp = Math.min(t.shieldMax, c.shieldHp + t.shieldPerCard);
      break;
    case "rapid":
      c.reloadTime = Math.max(t.minReloadTime, c.reloadTime * t.rapidFactor);
      break;
    case "repair":
      c.hp = Math.min(c.maxHp, c.hp + t.repairAmount);
      break;
    case "mega":
      c.megaReady = true;
      break;
  }
}

export function collectCrates(state: RoundState, r: Rocket): void {
  const t = state.tuning;
  const crateR = t.crateRadius + t.rocketRadius;
  for (let k = 0; k < state.crates.length; k++) {
    const crate = state.crates[k];
    if (!crate) continue;
    const dx = r.x - crate.x;
    const dy = r.y - crate.y;
    if (dx * dx + dy * dy < crateR * crateR) {
      const owner = state.castles[r.owner];
      if (!owner?.alive) continue;
      state.crates.splice(k, 1);
      k--;
      applyCard(state, owner, crate.card);
      owner.stats.crates++;
      state.nextCrateTick = Math.max(
        state.nextCrateTick,
        state.tick +
          secondsToTicks(range(state, t.crateRespawn[0], t.crateRespawn[1])),
      );
      state.events.push({
        type: "crate-taken",
        tick: state.tick,
        crateId: crate.id,
        card: crate.card,
        castleId: owner.id,
        x: crate.x,
        y: crate.y,
      });
    }
  }
}
