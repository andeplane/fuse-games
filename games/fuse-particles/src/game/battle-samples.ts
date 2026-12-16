import {
  UPGRADES,
  type Core,
  type Particle,
  type BattleState,
  PIXELS,
  q,
} from "./battle-model.js";
import { distance2 } from "./battle-map.js";

// Source profile weights in UPGRADES order.
export const weights = [
  [1.5, 1.8, 0.5, 2, 1.6, 1, 0.8, 0.5],
  [0.5, 1.8, 0.3, 3, 1.9, 1, 0, 0],
  [0.8, 2, 0.3, 2, 1.5, 1.5, 0.3, 2],
  [2, 1.8, 0.3, 1.5, 1.2, 0.8, 2, 1.5],
  [0.3, 1.6, 0.4, 1.5, 1.6, 1, 0, 0],
  [2.5, 2, 0.5, 2.2, 1.2, 1.5, 1.7, 0.8],
];

function frontline(s: BattleState, c: Core, i: number, army: Particle[]) {
  const progress = army
    .map((p) =>
      s.cores.length === 2
        ? i === 0
          ? p.x
          : s.cols - p.x
        : Math.sqrt(distance2(c, p)),
    )
    .sort((a, b) => b - a)
    .slice(0, 20);
  return progress.length
    ? progress.reduce((a, b) => a + b, 0) / progress.length
    : null;
}

function sampleAffinity(s: BattleState, c: Core, i: number, towers: number) {
  const scores = weights.map((profile, j) => {
    const base = UPGRADES.reduce(
      (v, k, idx) => v + c.upgrades[k] * profile[idx]!,
      0,
    );
    return Math.max(
      0,
      base +
        (j === 3
          ? towers * 2
          : j === 2
            ? c.produced / 500
            : j === 1
              ? -3 * towers
              : 0),
    );
  });
  const best = Math.max(1, ...scores);
  s.affinities[i] = scores.map((v) => Math.round((100 * v) / best));
}

export function sample(s: BattleState) {
  const previous = s.samples.at(-1)?.timeSec ?? 0,
    seconds = s.tick / 20 - previous;
  const players = s.cores.map((c, i) => {
    const army = s.particles.filter((p) => p.owner === i),
      towers = s.towers.filter((t) => t.owner === i).length;
    const front = frontline(s, c, i, army);
    sampleAffinity(s, c, i, towers);
    const elapsed = Math.min(30, s.tick / 20);
    const last = c.recentKills.length < 30 ? 0 : c.recentKills[0]!;
    const kpm = elapsed > 0 ? ((c.kills - last) * 60) / elapsed : 0;
    const data = {
      army: army.length,
      power: q(
        army.reduce(
          (v, p) =>
            v +
            p.hp * 0.6 +
            p.attack * 1.2 +
            p.speed * PIXELS * 0.4 +
            p.radius * PIXELS * 0.2,
          0,
        ),
      ),
      kpm,
      hp: c.hp,
      gold: c.gold,
      produced: c.produced,
      totalUpgrades: Object.values(c.upgrades).reduce((a, b) => a + b, 0),
      capPressure: army.length / (1000 + c.upgrades.maxParticles * 50),
      dps: seconds > 0 ? c.damage / seconds : 0,
      frontline: front,
      towers,
      towerKills: c.towerKills,
      territory: s.ownership.filter((o) => o === i).length,
      upgrades: { ...c.upgrades },
    };
    c.damage = 0;
    c.lastKills = c.kills;
    return data;
  });
  s.samples.push({ timeSec: s.tick / 20, players });
}
