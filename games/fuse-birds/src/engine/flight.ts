import {
  BODY_Y,
  GRAVITY,
  MAX_AMMO,
  PRACTICE_RULES,
  UNIT,
  type Fact,
  type Match,
  type Player,
  type Projectile,
} from "./types.js";
import {
  advanceProjectile,
  blastProfile,
  damageAt,
  collectsCrate,
  outside,
  sweep,
  type Contact,
} from "./physics.js";
import { carve } from "./terrain.js";

type Impact = { projectile: Projectile; hit: Contact };

function hurt(p: Player, amount: number, facts: Fact[]): void {
  if (p.hp <= 0 || amount <= 0) return;
  const damage = Math.min(p.hp, amount);
  p.hp -= damage;
  facts.push({
    type: "damage",
    actor: p.id,
    amount: damage,
    x: p.x / UNIT,
    y: p.y / UNIT,
  });
  if (p.hp === 0) {
    facts.push({
      type: "eliminated",
      actor: p.id,
      x: p.x / UNIT,
      y: p.y / UNIT,
    });
  }
}

function advanceShots(state: Match, facts: Fact[]) {
  const impacts: Impact[] = [],
    next: Projectile[] = [];
  for (const p of state.projectiles) {
    const immediateSplit = p.kind === "scatter" && p.vy >= 0;
    const hit = immediateSplit
      ? sweep(state.terrain, p.x, p.y, 0, 0, {
          players: state.players,
          crates: state.crates,
          ignore: p.owner,
        })
      : advanceProjectile(
          p,
          state.wind,
          state.terrain,
          state.players,
          state.crates,
        );
    if (hit) {
      impacts.push({ projectile: p, hit });
      continue;
    }
    if (outside(p) || state.step >= p.expires || p.y / UNIT >= state.water)
      continue;
    if (p.kind === "scatter" && p.vy >= 0) {
      for (const offset of [-320, 0, 320])
        next.push({
          ...p,
          id: state.nextEntity++,
          kind: "fragment",
          vx: p.vx + offset,
          vy: Math.max(70, p.vy),
          cleared: true,
        });
      facts.push({
        type: "split",
        x: p.x / UNIT,
        y: p.y / UNIT,
        actor: p.owner,
      });
    } else {
      next.push(p);
    }
  }
  impacts.sort(
    (a, b) =>
      a.hit.time.n * b.hit.time.d - b.hit.time.n * a.hit.time.d ||
      a.projectile.id - b.projectile.id,
  );
  return { impacts, next };
}

// Evaluate every impact against the original landscape before applying damage or carving.
function collectImpacts(state: Match, impacts: readonly Impact[]) {
  const damages = new Map<string, number>(),
    collected = new Map<number, string>();
  for (const { projectile: p, hit } of impacts) {
    const { radius } = blastProfile(p.kind);
    for (const bird of state.players)
      if (bird.hp > 0) {
        const damage = damageAt(state.terrain, hit, bird, p.kind);
        damages.set(bird.id, (damages.get(bird.id) ?? 0) + damage);
      }
    for (const c of state.crates) {
      if (collectsCrate(state.terrain, hit, c, radius))
        if (!collected.has(c.id)) collected.set(c.id, p.owner);
    }
  }
  return { damages, collected };
}

function awardCrates(
  state: Match,
  collected: ReadonlyMap<number, string>,
  facts: Fact[],
) {
  for (const c of [...state.crates].sort((a, b) => a.id - b.id)) {
    const id = collected.get(c.id),
      owner = state.players.find((b) => b.id === id && b.hp > 0);
    if (owner) {
      const amount = owner.ammo < MAX_AMMO ? 1 : 0;
      owner.ammo = Math.min(MAX_AMMO, owner.ammo + 1);
      facts.push({
        type: "pickup",
        actor: owner.id,
        amount,
        x: c.x / UNIT,
        y: c.y / UNIT,
      });
    }
  }
  state.crates = state.crates.filter((c) => !collected.has(c.id));
}

export function projectilesStep(state: Match, facts: Fact[]): void {
  const { impacts, next } = advanceShots(state, facts);
  const { damages, collected } = collectImpacts(state, impacts);
  if (state.rules !== PRACTICE_RULES)
    for (const bird of state.players)
      hurt(bird, damages.get(bird.id) ?? 0, facts);
  awardCrates(state, collected, facts);
  for (const { projectile: p, hit } of impacts) {
    const { radius } = blastProfile(p.kind);
    carve(
      state.terrain,
      Math.round(hit.x / UNIT),
      Math.round(hit.y / UNIT),
      radius,
    );
    facts.push({
      type: "blast",
      actor: p.owner,
      x: hit.x / UNIT,
      y: hit.y / UNIT,
      radius,
    });
  }
  state.projectiles = next;
}

export function environmentStep(state: Match, facts: Fact[]): void {
  // Launch positions are fixed for the round, including after terrain destruction.
  if (state.rules !== PRACTICE_RULES)
    for (const bird of state.players)
      if (bird.y + BODY_Y >= state.water * UNIT) hurt(bird, 100, facts);
  for (const c of state.crates) {
    c.vy = Math.min(110, c.vy + GRAVITY);
    const ground = sweep(state.terrain, c.x, c.y, 0, c.vy, {
      radius: 5 * UNIT,
    });
    if (ground) {
      c.y = ground.y - 1;
      c.vy = 0;
      c.grounded = true;
    } else {
      c.y += c.vy;
      c.grounded = false;
    }
  }
  state.crates = state.crates.filter((c) => c.y / UNIT + 5 < state.water);
}
