import {
  type Particle,
  type BattleState,
  CORE_RADIUS,
  DUEL_BASE_WIDTH,
  PIXELS,
  DT,
  q,
  random,
} from "./battle-model.js";
import { distance2, index, blocked } from "./battle-map.js";

function chooseTarget(s: BattleState, owner: number): number {
  const enemies = s.cores.flatMap((c, i) =>
    c.hp > 0 && i !== owner ? [i] : [],
  );
  return enemies.length
    ? enemies[Math.floor(random(s) * enemies.length)]!
    : owner;
}
export function spawn(s: BattleState, owner: number) {
  const c = s.cores[owner]!,
    u = c.upgrades,
    target = chooseTarget(s, owner),
    enemy = s.cores[target]!;
  const speed = (180 + 20 * u.speed) / PIXELS;
  const angle =
    Math.atan2(enemy.y - c.y, enemy.x - c.x) +
    (random(s) - 0.5) * Math.PI * 0.8;
  let x = c.x,
    y = c.y;
  if (s.cores.length <= 2)
    y = s.rows * (0.25 + Math.floor(random(s) * 3) * 0.25);
  const hp = 5 + 0.8 * u.health;
  s.particles.push({
    id: s.nextId++,
    born: s.tick,
    owner,
    target,
    x,
    y,
    hp,
    maxHp: hp,
    attack: 2 + 1.2 * u.attack,
    vx: q(Math.cos(angle) * speed),
    vy: q(Math.sin(angle) * speed),
    radius: (3 + u.radius) / PIXELS,
    speed,
    stunnedUntil: 0,
  });
}
function drift(s: BattleState, p: Particle, magnitude: number) {
  let x = (random(s) * 2 - 1) * magnitude,
    y = (random(s) * 2 - 1) * magnitude;
  const home = s.cores[p.owner]!,
    enemy = s.cores[p.target]!;
  const dx = enemy.x - home.x,
    dy = enemy.y - home.y,
    norm = dx * dx + dy * dy;
  const projection = x * dx + y * dy;
  if (projection < 0 && norm > 0 && random(s) < 0.65) {
    x -= (2 * projection * dx) / norm;
    y -= (2 * projection * dy) / norm;
  }
  const vx = p.vx + x,
    vy = p.vy + y,
    len = Math.hypot(vx, vy) || 1;
  p.vx = q((vx / len) * p.speed);
  p.vy = q((vy / len) * p.speed);
}
function move(s: BattleState, p: Particle, slow: number) {
  if (s.cores[p.target]!.hp <= 0) p.target = chooseTarget(s, p.owner);
  const tile = s.ownership[index(s, p.x, p.y)]!;
  const dt = DT * slow * (tile >= 0 && tile !== p.owner ? 0.8 : 1);
  drift(s, p, 0.3 * p.speed * dt);
  const nx = q(p.x + p.vx * dt);
  if (blocked(s, nx, p.y)) {
    p.vx = -p.vx;
    drift(s, p, 10 / PIXELS);
  } else p.x = nx;
  let ny = p.y + p.vy * dt;
  if (s.cores.length <= 2 && (ny < p.radius || ny > s.rows - p.radius)) {
    const span = s.rows - 2 * p.radius;
    ny = p.radius + ((((ny - p.radius) % span) + span) % span);
  }
  ny = q(ny);
  if (blocked(s, p.x, ny)) {
    p.vy = -p.vy;
    drift(s, p, 10 / PIXELS);
  } else p.y = ny;
  deflectAtHome(s, p);
}

function deflectAtHome(s: BattleState, p: Particle) {
  const c = s.cores[p.owner]!;
  if (s.cores.length <= 2) {
    if (Math.abs(p.x - c.x) < 2.3125)
      p.vx = Math.abs(p.vx) * (p.owner === 0 ? 1 : -1);
  } else if (distance2(p, c) < 9) {
    const dx = s.cols / 2 - c.x,
      dy = s.rows / 2 - c.y,
      dot = p.vx * dx + p.vy * dy;
    if (dot < 0) {
      p.vx = q(p.vx - (2 * dot * dx) / (dx * dx + dy * dy));
      p.vy = q(p.vy - (2 * dot * dy) / (dx * dx + dy * dy));
    }
  }
}

function touchCores(s: BattleState, p: Particle) {
  for (const [seat, c] of s.cores.entries()) {
    if (seat === p.owner || c.hp <= 0) continue;
    const reached =
      s.cores.length === 2
        ? seat === 0
          ? p.x < DUEL_BASE_WIDTH
          : p.x >= s.cols - DUEL_BASE_WIDTH
        : distance2(c, p) < CORE_RADIUS ** 2;
    if (reached) {
      c.hp--;
      s.cores[p.owner]!.damage++;
      p.hp = 0;
      break;
    }
  }
}

export function moveParticles(s: BattleState, slow: Map<number, number>) {
  for (const p of s.particles) {
    if (p.hp <= 0) continue;
    move(s, p, slow.get(p.id) ?? 1);
    touchCores(s, p);
    if (s.tick - p.born >= 200 && distance2(p, s.cores[p.owner]!) < 100) {
      p.hp = 0;
      s.cores[p.owner]!.spawnCredit += 40;
    }
  }
}
