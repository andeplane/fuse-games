import {
  MAPS,
  type Point,
  type Job,
  type Core,
  type Particle,
  type Tower,
  type BattlePlayerSample,
  type BattleSample,
  type BattleState,
  CORE_HP,
  BATTLE_TIMEOUT_TICKS,
  PIXELS,
  CAP,
  battleOutcome,
} from "./battle-model.js";
import { distance2, index, blocked, positions } from "./battle-map.js";

import {
  integer,
  number,
  list,
  fields,
  enumeration,
  validLevels,
  validPaths,
  bool,
  siteId,
  kind,
  isBattleAction,
} from "./battle-guards.js";

const count = integer(0, 1e9),
  amount = number(0, 1e9),
  coord = number(0, 64);
const tick = integer(0, BATTLE_TIMEOUT_TICKS);
const futureTick = integer(0, BATTLE_TIMEOUT_TICKS + 12000);
const validPoint = fields<Point>({ x: coord, y: coord });
const validJob = fields<Job>({ action: isBattleAction, ready: futureTick });
const validCore = fields<Core>({
  x: coord,
  y: coord,
  hp: integer(0, CORE_HP),
  gold: count,
  kills: count,
  bot: bool,
  upgrades: validLevels,
  research: fields({ laser: bool, weakness: bool, nuke: bool }),
  paths: validPaths,
  jobs: list(validJob, 0, 32),
  nukeReadyTick: futureTick,
  spawnCredit: integer(0, CAP * 40 + 40),
  produced: count,
  towerKills: count,
  damage: amount,
  recentKills: list(count, 0, 30),
  lastKills: count,
});
const seatId = integer(0, 3);
const validParticle = fields<Particle>({
  x: coord,
  y: coord,
  owner: seatId,
  target: seatId,
  id: count,
  born: tick,
  vx: number(-100, 100),
  vy: number(-100, 100),
  radius: number(3 / PIXELS, 10 / PIXELS),
  speed: number(180 / PIXELS, 40),
  hp: number(Number.MIN_VALUE, 50),
  maxHp: number(5, 50),
  attack: number(2, 62),
  stunnedUntil: futureTick,
});
const validTower = fields<Tower>({
  owner: seatId,
  site: siteId,
  kind,
  hp: number(Number.MIN_VALUE, 101),
  level: integer(0, 5),
  nextShot: futureTick,
  shots: count,
});
const validPlayerSample = fields<BattlePlayerSample>({
  army: integer(0, CAP),
  power: amount,
  kpm: amount,
  hp: integer(0, CORE_HP),
  gold: amount,
  produced: amount,
  totalUpgrades: count,
  capPressure: number(0, 1),
  dps: amount,
  frontline: (v): v is number | null => v === null || number(0, 90)(v),
  towers: integer(0, 5),
  towerKills: count,
  territory: integer(0, 2304),
  upgrades: validLevels,
});
const validSample = fields<BattleSample>({
  timeSec: number(0, BATTLE_TIMEOUT_TICKS / 20),
  players: list(validPlayerSample, 1, 4),
});
const validState = fields<BattleState>({
  tick,
  rng: integer(0, 0xffffffff),
  nextId: count,
  map: enumeration(MAPS),
  cols: integer(48, 64),
  rows: integer(32, 48),
  walls: list(bool, 2048, 2304),
  ownership: list(integer(-1, 3), 2048, 2304),
  cores: list(validCore, 1, 4),
  particles: list(validParticle, 0, CAP),
  towers: list(validTower, 0, 6),
  sites: list(validPoint, 6, 6),
  winner: (v): v is number | null => v === null || integer(-1, 3)(v),
  samples: list(validSample, 1, BATTLE_TIMEOUT_TICKS / 100 + 2),
  affinities: list(list(integer(0, 100), 6, 6), 1, 4),
});

function validBoard(raw: BattleState) {
  const n = raw.cores.length,
    { cols, rows } = raw;
  if (
    cols !== (n > 2 ? 48 : 64) ||
    rows !== (n > 2 ? 48 : 32) ||
    raw.walls.length !== cols * rows ||
    raw.ownership.length !== cols * rows ||
    raw.winner !== battleOutcome(raw) ||
    raw.affinities.length !== n
  )
    return false;
  if (raw.ownership.some((v, i) => v >= n || (v >= 0 && raw.walls[i])))
    return false;
  return true;
}

function validOrigins(raw: BattleState) {
  const origins = positions(raw.cores.length, raw.cols, raw.rows);
  if (
    raw.cores.some(
      (c, i) =>
        distance2(c, origins[i]!) !== 0 ||
        c.jobs.some((j) => j.ready <= raw.tick && c.hp > 0),
    )
  )
    return false;
  return true;
}

function validUnits(raw: BattleState) {
  const ids = new Set<number>(),
    n = raw.cores.length;
  for (const p of raw.particles) {
    if (
      ids.has(p.id) ||
      p.id >= raw.nextId ||
      p.owner >= n ||
      p.target >= n ||
      p.born > raw.tick ||
      blocked(raw, p.x, p.y) ||
      p.hp > p.maxHp
    )
      return false;
    ids.add(p.id);
  }
  return true;
}

function validSites(raw: BattleState) {
  const { cols, rows } = raw;
  for (const [i, site] of raw.sites.entries()) {
    if (
      site.x !== Math.round(cols * (((i % 3) + 1) / 4)) + 0.5 ||
      site.y !== Math.round(rows * (i < 3 ? 1 / 3 : 2 / 3)) + 0.5 ||
      !raw.walls[index(raw, site.x, site.y)]
    )
      return false;
  }
  return true;
}

function uniqueBuildSites(raw: BattleState) {
  const occupied = new Set<number>(),
    n = raw.cores.length;
  for (const t of raw.towers) {
    if (t.owner >= n || occupied.has(t.site)) return false;
    occupied.add(t.site);
  }
  for (const c of raw.cores)
    for (const j of c.jobs)
      if (j.action.type === "build") {
        if (occupied.has(j.action.site)) return false;
        occupied.add(j.action.site);
      }
  return true;
}

function validHistory(raw: BattleState) {
  const n = raw.cores.length;
  let previous = -1;
  for (const sm of raw.samples) {
    if (
      sm.players.length !== n ||
      sm.timeSec <= previous ||
      sm.timeSec > raw.tick / 20
    )
      return false;
    previous = sm.timeSec;
  }
  return true;
}

export function decodeBattle(raw: unknown): BattleState | undefined {
  if (!validState(raw)) return;
  if (
    !validBoard(raw) ||
    !validOrigins(raw) ||
    !validUnits(raw) ||
    !validSites(raw) ||
    !uniqueBuildSites(raw) ||
    !validHistory(raw)
  )
    return;
  return structuredClone(raw);
}
