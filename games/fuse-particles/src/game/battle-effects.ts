import {
  type Point,
  type Core,
  type Particle,
  type Tower,
  type BattleState,
  PIXELS,
  DT,
  q,
  earn,
} from "./battle-model.js";
import { distance2, index, blocked } from "./battle-map.js";

function defense(s: BattleState, p: Particle) {
  const level = s.cores[p.owner]!.upgrades.defense;
  return s.ownership[index(s, p.x, p.y)] === p.owner
    ? Math.min(0.6, 0.05 + level * 0.02)
    : Math.min(0.25, level * 0.018);
}
function hit(
  s: BattleState,
  p: Particle,
  owner: number,
  raw: number,
  tower = false,
) {
  if (p.hp <= 0) return;
  const dmg = raw * (1 - defense(s, p)),
    c = s.cores[owner]!;
  c.damage += Math.min(dmg, p.hp);
  p.hp = q(p.hp - dmg);
  if (p.hp <= 0) {
    earn(c, 1);
    c.kills++;
    if (tower) c.towerKills++;
  }
}
function unitDamage(
  s: BattleState,
  target: Particle,
  attacker: Particle,
  weak: number,
) {
  const speed =
    1 + (0.3 * Math.max(0, attacker.speed - target.speed)) / (180 / PIXELS);
  const scaling =
    1 +
    ((0.05 * target.maxHp) / 5) * (1 - Math.min(1, defense(s, target) * 4.5));
  return s.tick < attacker.stunnedUntil
    ? 0
    : attacker.attack * weak * speed * scaling;
}

function resolvePair(
  s: BattleState,
  a: Particle,
  b: Particle,
  weak: Map<number, number>,
) {
  if (a.owner === b.owner || b.hp <= 0) return;
  const bx = b.x - a.x,
    by = b.y - a.y,
    dist = Math.hypot(bx, by),
    overlap = a.radius + b.radius - dist;
  if (overlap <= 0) return;
  const nx = dist ? bx / dist : 1,
    ny = dist ? by / dist : 0;
  const da = unitDamage(s, b, a, weak.get(a.id) ?? 1),
    db = unitDamage(s, a, b, weak.get(b.id) ?? 1);
  hit(s, a, b.owner, db);
  hit(s, b, a.owner, da);
  const dot = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  a.vx = q(a.vx - dot * nx);
  a.vy = q(a.vy - dot * ny);
  b.vx = q(b.vx + dot * nx);
  b.vy = q(b.vy + dot * ny);
  const ax = q(a.x - (nx * overlap) / 2),
    ay = q(a.y - (ny * overlap) / 2),
    bxx = q(b.x + (nx * overlap) / 2),
    byy = q(b.y + (ny * overlap) / 2);
  if (!blocked(s, ax, ay)) {
    a.x = ax;
    a.y = ay;
  }
  if (!blocked(s, bxx, byy)) {
    b.x = bxx;
    b.y = byy;
  }
}

function collideNearby(
  s: BattleState,
  a: Particle,
  buckets: Map<number, Particle[]>,
  weak: Map<number, number>,
) {
  const x = Math.floor(a.x),
    y = Math.floor(a.y);
  for (let dy = -1; dy <= 1 && a.hp > 0; dy++)
    for (let dx = -1; dx <= 1 && a.hp > 0; dx++) {
      if (x + dx < 0 || x + dx >= s.cols || y + dy < 0 || y + dy >= s.rows)
        continue;
      const bucket = buckets.get((y + dy) * s.cols + x + dx);
      if (!bucket) continue;
      for (const b of bucket) {
        if (a.hp <= 0) break;
        resolvePair(s, a, b, weak);
      }
    }
}

export function collide(s: BattleState, weak: Map<number, number>) {
  const buckets = new Map<number, Particle[]>();
  for (const a of s.particles) {
    if (a.hp <= 0) continue;
    // Search around the original cell. Register the particle at its position after all collisions.
    collideNearby(s, a, buckets, weak);
    const i = index(s, a.x, a.y),
      bucket = buckets.get(i);
    if (bucket) bucket.push(a);
    else buckets.set(i, [a]);
  }
}

interface Targets {
  tower: Tower;
  site: Point;
  levels: Core["paths"];
  enemies: Particle[];
}

function applyLaser(
  s: BattleState,
  { tower: t, site: p, levels, enemies }: Targets,
) {
  enemies.sort((a, b) => distance2(a, p) - distance2(b, p));
  t.shots++;
  const overcharge =
    levels.laser_overcharge > 0 &&
    t.shots % (9 - levels.laser_overcharge) === 0;
  for (const [i, e] of enemies.slice(0, 1 + levels.laser_bounce).entries())
    hit(
      s,
      e,
      t.owner,
      (5 + 2 * t.level) * (overcharge ? 3 : 1) * (i === 0 ? 1 : 0.7),
      true,
    );
  t.nextShot = s.tick + Math.max(1, Math.round(20 / (2.5 + 0.4 * t.level)));
}

function applyWeakness(
  s: BattleState,
  { tower: t, site: p, levels, enemies }: Targets,
  slow: Map<number, number>,
  weak: Map<number, number>,
) {
  for (const e of enemies) {
    const factor = Math.max(0, 0.75 - t.level * 0.07);
    weak.set(e.id, Math.min(weak.get(e.id) ?? 1, factor));
    slow.set(
      e.id,
      Math.min(slow.get(e.id) ?? 1, 1 - 0.12 * levels.weakness_slow),
    );
    hit(s, e, t.owner, (1.5 + t.level * 0.07) * DT, true);
  }
  if (levels.weakness_stun && enemies.length && s.tick >= t.nextShot) {
    enemies.sort((a, b) => distance2(a, p) - distance2(b, p))[0]!.stunnedUntil =
      s.tick + 20;
    t.nextShot = s.tick + 200 - 30 * levels.weakness_stun;
  }
}

function damageTower(s: BattleState, { tower: t, site: p, enemies }: Targets) {
  for (const e of enemies) {
    if (t.hp <= 0) break;
    if (e.hp <= 0 || distance2(e, p) > (0.5 + e.radius) ** 2) continue;
    t.hp -= 0.5 * e.attack;
    if (t.hp <= 0) {
      s.cores[e.owner]!.kills++;
      earn(s.cores[e.owner]!, 1);
    }
  }
}

export function towerEffects(
  s: BattleState,
  slow: Map<number, number>,
  weak: Map<number, number>,
) {
  for (const t of s.towers) {
    const c = s.cores[t.owner]!,
      p = s.sites[t.site]!,
      levels = c.paths,
      laser = t.kind === "laser";
    const range = ((laser ? 150 : 140) + 25 * levels.tower_range) / PIXELS;
    t.hp = Math.min(
      (laser ? 50 : 40) + (laser ? 10 : 8) * t.level,
      t.hp + 2 * levels.tower_regen * DT,
    );
    const enemies = s.particles.filter(
      (e) => e.hp > 0 && e.owner !== t.owner && distance2(p, e) < range * range,
    );
    const targets = { tower: t, site: p, levels, enemies };
    // The effect may reorder the same list used for contact damage.
    if (laser && t.nextShot <= s.tick && enemies.length) applyLaser(s, targets);
    else if (!laser) applyWeakness(s, targets, slow, weak);
    damageTower(s, targets);
  }
  s.towers = s.towers.filter((t) => t.hp > 0);
}
