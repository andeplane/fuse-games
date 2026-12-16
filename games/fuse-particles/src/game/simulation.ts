import {
  type MapId,
  UPGRADES,
  type UpgradeId,
  type ResearchPath,
  type BattleAction,
  type Levels,
  type Core,
  type BattleState,
  CORE_HP,
  CAP,
  upgradeMax,
  pathSpecs,
  random,
  earn,
  battleOutcome,
} from "./battle-model.js";
import { index, positions, generateMap } from "./battle-map.js";
import { weights, sample } from "./battle-samples.js";
import { collide, towerEffects } from "./battle-effects.js";
import { spawn, moveParticles } from "./particles.js";
import { isBattleAction } from "./battle-guards.js";

export {
  MAPS,
  UPGRADES,
  PATHS,
  TICKS_PER_SECOND,
  CORE_HP,
  CORE_RADIUS,
  DUEL_BASE_WIDTH,
  BATTLE_TIMEOUT_TICKS,
  type MapId,
  type UpgradeId,
  type TowerKind,
  type ResearchPath,
  type BattleAction,
  type BattlePlayerSample,
  type BattleSample,
  type BattleState,
} from "./battle-model.js";
export { decodeBattle } from "./battle-checkpoint.js";
export { isBattleAction };

const upgradeBase: Levels = {
  health: 5,
  attack: 5,
  radius: 3,
  spawnRate: 8,
  speed: 7,
  maxParticles: 10,
  defense: 15,
  interestRate: 10,
};

function levels(): Levels {
  return {
    health: 0,
    attack: 0,
    radius: 0,
    spawnRate: 0,
    speed: 0,
    maxParticles: 0,
    defense: 0,
    interestRate: 0,
  };
}
function paths(): Record<ResearchPath, number> {
  return {
    territory_income: 0,
    territory_income_rate: 0,
    tower_regen: 0,
    tower_range: 0,
    laser_bounce: 0,
    laser_overcharge: 0,
    weakness_slow: 0,
    weakness_stun: 0,
  };
}

export function createBattle(
  seed: number,
  map: MapId,
  bots: boolean[],
): BattleState {
  if (!bots.length || bots.length > 4)
    throw new RangeError("A battle needs one to four cores");
  const cols = bots.length <= 2 ? 64 : 48,
    rows = bots.length <= 2 ? 32 : 48;
  const cores = positions(bots.length, cols, rows).map((point, i) => ({
    ...point,
    hp: CORE_HP,
    gold: 25,
    kills: 0,
    bot: bots[i]!,
    upgrades: levels(),
    research: { laser: false, weakness: false, nuke: false },
    paths: paths(),
    jobs: [],
    nukeReadyTick: 0,
    spawnCredit: 0,
    produced: 0,
    towerKills: 0,
    damage: 0,
    recentKills: [],
    lastKills: 0,
  }));
  const s: BattleState = {
    tick: 0,
    rng: seed >>> 0,
    nextId: 0,
    map,
    cols,
    rows,
    walls: Array<boolean>(cols * rows).fill(false),
    ownership: Array<number>(cols * rows).fill(-1),
    cores,
    particles: [],
    towers: [],
    sites: [],
    winner: null,
    samples: [],
    affinities: cores.map(() => [0, 0, 0, 0, 0, 0]),
  };
  generateMap(s);
  sample(s);
  return s;
}
export function upgradeCost(id: UpgradeId, level: number): number {
  return Math.floor(upgradeBase[id] * 1.3 ** level);
}
export function actionCost(
  s: BattleState,
  seat: number,
  a: BattleAction,
): number {
  const c = s.cores[seat];
  if (!c) return Infinity;
  switch (a.type) {
    case "upgrade":
      return upgradeCost(a.upgrade, c.upgrades[a.upgrade]);
    case "research":
      return 60;
    case "build":
      return 150;
    case "tower":
      return Math.floor(
        60 * 1.3 ** (s.towers.find((t) => t.site === a.site)?.level ?? 0),
      );
    case "path":
      return Math.floor(pathSpecs[a.path][0] * 1.3 ** c.paths[a.path]);
    case "nuke":
      return c.research.nuke ? 0 : 2000;
  }
}
function sameJob(a: BattleAction, b: BattleAction): boolean {
  if (a.type === "upgrade" && b.type === "upgrade")
    return a.upgrade === b.upgrade;
  if (a.type === "research" && b.type === "research")
    return a.tower === b.tower;
  if (a.type === "path" && b.type === "path") return a.path === b.path;
  if ("site" in a && "site" in b) return a.site === b.site;
  return a.type === "nuke" && b.type === "nuke";
}
export function eligibleSite(
  s: BattleState,
  seat: number,
  site: number,
): boolean {
  const p = s.sites[site];
  if (
    !p ||
    s.towers.some((t) => t.site === site) ||
    s.cores.some((c) =>
      c.jobs.some((j) => j.action.type === "build" && j.action.site === site),
    )
  )
    return false;
  const adjacent = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
    .map(([dx, dy]) => index(s, p.x + dx!, p.y + dy!))
    .filter((i) => !s.walls[i]);
  return adjacent.length > 0 && adjacent.every((i) => s.ownership[i] === seat);
}

function canResearchPath(c: Core, path: ResearchPath) {
  if (c.paths[path] >= pathSpecs[path][2]) return false;
  if (path === "territory_income") return true;
  if (path === "territory_income_rate") return c.paths.territory_income > 0;
  if (path.startsWith("laser_")) return c.research.laser;
  if (path.startsWith("weakness_")) return c.research.weakness;
  return c.research.laser || c.research.weakness;
}

export function canActBattle(
  s: BattleState,
  seat: number,
  a: BattleAction,
): boolean {
  const c = s.cores[seat];
  if (
    !c ||
    c.hp <= 0 ||
    s.winner !== null ||
    !isBattleAction(a) ||
    c.gold < actionCost(s, seat, a) ||
    c.jobs.some((j) => sameJob(j.action, a))
  )
    return false;
  switch (a.type) {
    case "upgrade":
      return c.upgrades[a.upgrade] < upgradeMax[a.upgrade];
    case "research":
      return !c.research[a.tower];
    case "tower":
      return s.towers.some(
        (t) => t.site === a.site && t.owner === seat && t.level < 5,
      );
    case "build":
      return (
        c.research[a.tower] &&
        s.towers.filter((t) => t.owner === seat).length +
          c.jobs.filter((j) => j.action.type === "build").length <
          5 &&
        eligibleSite(s, seat, a.site)
      );
    case "nuke":
      return s.tick >= c.nukeReadyTick;
    case "path":
      return canResearchPath(c, a.path);
  }
}
function jobSeconds(action: BattleAction) {
  switch (action.type) {
    case "upgrade":
      return 0.5;
    case "research":
      return 20;
    case "build":
      return 3;
    case "tower":
      return 5;
    case "path":
      return pathSpecs[action.path][1];
    case "nuke":
      return 300;
  }
}

export function actBattle(
  s: BattleState,
  seat: number,
  a: BattleAction,
): boolean {
  if (!canActBattle(s, seat, a)) return false;
  const c = s.cores[seat]!;
  c.gold -= actionCost(s, seat, a);
  if (a.type === "nuke" && c.research.nuke) {
    const count =
      s.particles.filter((p) => p.owner !== seat).length +
      s.towers.filter((t) => t.owner !== seat).length;
    s.particles = s.particles.filter((p) => p.owner === seat);
    s.towers = s.towers.filter((t) => t.owner === seat);
    earn(c, Math.floor(count / 4));
    c.nukeReadyTick = s.tick + 600 * 20;
    return true;
  }
  const seconds = jobSeconds(a);
  c.jobs.push({ action: { ...a }, ready: s.tick + seconds * 20 });
  return true;
}
function finishJobs(s: BattleState, c: Core, seat: number) {
  for (const { action: a, ready } of c.jobs) {
    if (ready > s.tick) continue;
    switch (a.type) {
      case "upgrade":
        c.upgrades[a.upgrade]++;
        break;
      case "research":
        c.research[a.tower] = true;
        break;
      case "path":
        c.paths[a.path]++;
        break;
      case "build":
        s.towers.push({
          site: a.site,
          owner: seat,
          kind: a.tower,
          hp: a.tower === "laser" ? 50 : 40,
          level: 0,
          nextShot: s.tick,
          shots: 0,
        });
        break;
      case "tower": {
        const t = s.towers.find((t) => t.site === a.site && t.owner === seat);
        if (t) {
          t.level++;
          t.hp += t.kind === "laser" ? 10 : 8;
        }
        break;
      }
      case "nuke":
        c.research.nuke = true;
        break;
    }
  }
  if (c.jobs.length) c.jobs = c.jobs.filter((j) => j.ready > s.tick);
}

function territory(s: BattleState) {
  const occupants = new Map<number, number>();
  for (const p of s.particles) {
    const key = index(s, p.x, p.y);
    occupants.set(key, (occupants.get(key) ?? 0) | (1 << p.owner));
  }
  for (const [i, mask] of occupants) {
    const old = s.ownership[i]!;
    if (old >= 0 && (1 << old) & mask) continue;
    // A simultaneous contested arrival leaves the previous claim in place.
    if ((mask & (mask - 1)) === 0) s.ownership[i] = Math.log2(mask);
  }
}
function tryBotTower(s: BattleState, seat: number) {
  const tower = random(s) < 0.5 ? "laser" : "weakness";
  if (!s.cores[seat]!.research[tower])
    return actBattle(s, seat, { type: "research", tower });
  for (let site = 0; site < s.sites.length; site++)
    if (actBattle(s, seat, { type: "build", tower, site })) return true;
  return false;
}

function botAction(s: BattleState, seat: number) {
  const c = s.cores[seat]!;
  if (c.gold >= 60 && random(s) < 0.16 && tryBotTower(s, seat)) return;
  const candidates = UPGRADES.map(
    (upgrade) => ({ type: "upgrade", upgrade }) as const,
  ).filter((a) => canActBattle(s, seat, a));
  if (!candidates.length) return;
  const profile = weights[seat % weights.length]!;
  const scores = candidates.map(
    (a) =>
      ((profile[UPGRADES.indexOf(a.upgrade)] ?? 1) * (0.5 + random(s))) /
      (1 + c.upgrades[a.upgrade]),
  );
  actBattle(s, seat, candidates[scores.indexOf(Math.max(...scores))]!);
}

function creditIncome(s: BattleState, c: Core, seat: number) {
  if (s.tick % 600 === 0)
    earn(
      c,
      Math.floor(c.gold * Math.min(0.05, c.upgrades.interestRate * 0.0025)),
    );
  if (c.paths.territory_income && s.tick % 100 === 0)
    earn(
      c,
      Math.floor(
        s.ownership.filter((o) => o === seat).length *
          (0.003 + 0.002 * c.paths.territory_income_rate) *
          5,
      ),
    );
}

function spawnParticles(
  s: BattleState,
  c: Core,
  seat: number,
  counts: number[],
) {
  c.spawnCredit += 10 + c.upgrades.spawnRate;
  while (c.spawnCredit >= 40) {
    c.spawnCredit -= 40;
    if (
      counts[seat]! < 1000 + 50 * c.upgrades.maxParticles &&
      s.particles.length < CAP
    ) {
      spawn(s, seat);
      counts[seat]!++;
    }
  }
}

function stepCores(s: BattleState) {
  const counts = s.cores.map(() => 0);
  for (const p of s.particles) counts[p.owner]!++;
  for (let offset = 0; offset < s.cores.length; offset++) {
    const seat = (s.tick + offset) % s.cores.length,
      c = s.cores[seat]!;
    if (c.hp <= 0) continue;
    finishJobs(s, c, seat);
    if (c.bot && s.tick % 20 === 1) botAction(s, seat);
    creditIncome(s, c, seat);
    spawnParticles(s, c, seat, counts);
  }
}

export function tickBattle(s: BattleState): void {
  if (s.winner !== null) return;
  s.tick++;
  stepCores(s);
  const slow = new Map<number, number>(),
    weak = new Map<number, number>();
  towerEffects(s, slow, weak);
  moveParticles(s, slow);
  collide(s, weak);
  s.particles = s.particles.filter((p) => p.hp > 0 && s.cores[p.owner]!.hp > 0);
  s.towers = s.towers.filter((t) => s.cores[t.owner]!.hp > 0);
  territory(s);
  s.winner = battleOutcome(s);
  // Counters are captured every second, while chart points use a five-second cadence.
  if (s.tick % 100 === 0 || s.winner !== null) sample(s);
  if (s.tick % 20 === 0)
    for (const c of s.cores) {
      c.recentKills.push(c.kills);
      if (c.recentKills.length > 30) c.recentKills.shift();
    }
}
