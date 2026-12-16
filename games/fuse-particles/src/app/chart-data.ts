import type { BattleState, BattleSample } from "../game/simulation.js";
import { TEAM_COLORS } from "./arena.js";
export const color = (team: number) => TEAM_COLORS[team] ?? TEAM_COLORS[0];
export const STRATEGIES = [
  "Balanced",
  "Rush",
  "Economy",
  "Fortress",
  "Glass",
  "Tank",
];
export const number = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
type Player = BattleSample["players"][number];
export type Metric = {
  name: string;
  unit: string;
  values: (number | null)[][];
  step?: boolean;
  note?: string;
};
export type Profile = { name: string; team: number; affinity: number[] };
export type Chart = Metric | Profile;
export const isProfile = (chart: Chart): chart is Profile =>
  "affinity" in chart;

export function series(
  battle: BattleState,
  players: number,
  names: readonly string[],
) {
  const samples = battle.samples;
  const defs: [string, string, keyof Player, boolean?, string?][] = [
    ["Army Size", "Units", "army"],
    ["Military Power", "Power", "power"],
    [
      "Kills / Min",
      "Kills per minute",
      "kpm",
      false,
      "30-second rolling window",
    ],
    ["Base HP", "HP", "hp"],
    ["Gold (Unspent)", "Gold", "gold"],
    ["Total Gold Produced", "Gold", "produced"],
    ["Total Upgrade Levels", "Levels", "totalUpgrades", true],
    ["Population Cap Pressure", "% of cap", "capPressure"],
    ["Damage / Second", "Damage per second", "dps"],
    ["Frontline Position", "Cells from home", "frontline"],
    ["Tower Count", "Towers", "towers", true],
    ["Tower Kills (Cumulative)", "Kills", "towerKills", true],
  ];
  const metric = (
    name: string,
    unit: string,
    get: (p: Player) => number | null,
    step = false,
    note?: string,
  ): Metric => ({
    name,
    unit,
    step,
    note,
    values: samples.map((s) => s.players.slice(0, players).map(get)),
  });
  const timeline = defs.map(([name, unit, key, step, note]) =>
    metric(
      name,
      unit,
      (p) => {
        const value = p[key];
        return typeof value === "number" && Number.isFinite(value)
          ? key === "capPressure"
            ? 100 * value
            : value
          : null;
      },
      step,
      note,
    ),
  );
  timeline.push(metric("Territory", "Owned cells", (p) => p.territory));
  const upgradeDefs = [
    ["Health", "health"],
    ["Attack", "attack"],
    ["Radius", "radius"],
    ["Spawn Rate", "spawnRate"],
    ["Speed", "speed"],
    ["Max Particles", "maxParticles"],
    ["Defense", "defense"],
    ["Interest Rate", "interestRate"],
  ] as const;
  const upgrades = upgradeDefs.map(([name, id]) =>
    metric(`${name} Level`, "Level", (p) => p.upgrades[id], true),
  );
  const profiles: Profile[] = battle.affinities
    .slice(0, players)
    .map((affinity, team) => ({
      name: `Strategy Profile — ${names[team] ?? `Player ${team + 1}`}`,
      team,
      affinity,
    }));
  return { timeline, upgrades, profiles };
}
