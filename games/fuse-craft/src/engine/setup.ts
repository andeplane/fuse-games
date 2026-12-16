import { loadMap } from "./map.ts";
import {
  RULES,
  isAiStrategy,
  type MatchSettings,
  type RosterEntry,
  type World,
  type MapDefinition,
} from "./types.ts";

export const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
export const integer = (
  n: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const booleanSettings = [
  "powerups",
  "instantConstruction",
  "instantResearch",
] as const;
const allowedSettings: readonly string[] = [
  ...booleanSettings,
  "matchId",
  "aiStrategy",
];

export function validateSetup(
  raw: MapDefinition,
  settings: MatchSettings,
  roster: RosterEntry[],
): MapDefinition {
  const map = loadMap(raw);
  if (
    roster.length < 1 ||
    roster.length > RULES.maxPlayers ||
    new Set(roster.map((p) => p.id)).size !== roster.length ||
    new Set(roster.map((p) => p.slot)).size !== roster.length ||
    roster.some(
      (p) =>
        !/^[-a-zA-Z0-9_]{1,64}$/.test(p.id) ||
        !map.spawns.some((s) => s.slot === p.slot),
    )
  )
    throw new Error("roster: invalid players or spawn assignments");
  if (
    !record(settings) ||
    Object.keys(settings).some((key) => !allowedSettings.includes(key)) ||
    booleanSettings.some((key) => {
      const flag = settings[key];
      return flag !== undefined && typeof flag !== "boolean";
    }) ||
    (settings.aiStrategy !== undefined && !isAiStrategy(settings.aiStrategy)) ||
    (settings.matchId !== undefined &&
      (typeof settings.matchId !== "string" || settings.matchId.length > 128))
  )
    throw new Error("settings: invalid");
  return map;
}

export function createMatch(
  raw: MapDefinition,
  settings: MatchSettings = {},
  roster: RosterEntry[] = [{ id: "player-1", slot: 0 }],
): World {
  const map = validateSetup(raw, settings, roster);
  const w: World = {
    formatVersion: 1,
    rulesVersion: RULES.version,
    matchId: settings.matchId ?? "sandbox",
    tick: 0,
    map,
    settings: structuredClone(settings),
    players: [],
    structures: [],
    particles: [],
    nextEntityId: 1,
    powerups: [],
    powerupSerial: 0,
    outcomes: [],
    victory: null,
    timeline: [],
    events: [],
    winnerId: null,
    finished: false,
  };
  for (const r of [...roster].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const cell = map.spawns.find((s) => s.slot === r.slot)!.cellIndex;
    w.players.push({
      ...r,
      alive: true,
      autoExpand: false,
      particleKind: "pulse",
      biomass: 60_000,
      insight: 0,
      sequence: -1,
      queue: [],
      worker: {
        mode: "idle",
        cell,
        from: cell,
        to: cell,
        departedAt: 0,
        arrivesAt: 0,
        recoverAt: 0,
      },
      research: [],
      researchJob: null,
      priorities: {},
      miningRemainders: {},
      statistics: {
        biomassEarned: 0,
        insightEarned: 0,
        built: 0,
        damage: 0,
        lost: 0,
        sitesLost: 0,
      },
      buffs: [],
      territory: 0,
      dominanceSince: null,
    });
    w.structures.push({
      id: w.nextEntityId++,
      cell,
      ownerId: r.id,
      kind: "brain",
      hp: 240,
      connected: true,
    });
    for (let i = 0; i < RULES.particleCount; i++)
      w.particles.push({
        kind: "pulse",
        id: w.nextEntityId++,
        ownerId: r.id,
        cell,
        destination: cell,
        from: cell,
        to: cell,
        departedAt: 0,
        arrivesAt: 0,
        recoverAt: 0,
        mode: "stationed",
        attack: 2,
        speed: RULES.particleSpeed,
      });
  }
  return w;
}
