import {
  BRANCH_IDS,
  NONE,
  RESOURCE_IDS,
  SHIP_CLASSES,
  STRUCTURE_IDS,
  teamScore,
  totalOf,
  type Rules,
  type ScoreLine,
  type Scoreboard,
  type World,
} from "../engine/index.js";
import { counts, held, planetName, ticks } from "./render-format.js";

const SCORE_COLUMNS = [
  "score",
  "economy",
  "military",
  "technology",
  "asteroids",
] as const;

const scoreRow = (name: string, line: ScoreLine): string =>
  name.padEnd(20) +
  SCORE_COLUMNS.map((column) => String(line[column]).padStart(11)).join("");

/** The public scoreboard: every team with its members under it, then the neutral planets. */
export function renderScoreboard(board: Scoreboard, self: number): string[] {
  const lines = [
    "Scoreboard".padEnd(20) +
      SCORE_COLUMNS.map((column) => column.padStart(11)).join(""),
  ];
  const planetRow = (id: number): string =>
    scoreRow(
      `    planet ${id}${id === self ? " (you)" : ""}`,
      board.players[id]!,
    );
  for (const team of board.teams) {
    lines.push(scoreRow(`  team ${team.team}`, team));
    for (const member of team.members) lines.push(planetRow(member));
  }
  const neutrals = board.players.filter((player) => player.team === NONE);
  if (neutrals.length > 0) lines.push("  neutral");
  for (const neutral of neutrals) lines.push(planetRow(neutral.planet));
  return lines;
}

/** A finished (or stopped) match: the result, then every team and planet. */
export function renderStandings(world: World, rules: Rules): string {
  const lines: string[] = [];
  const planetLine = (id: number): string => {
    const planet = world.planets[id]!;
    return (
      `  planet ${String(id).padStart(2)}  score ${String(planet.score).padStart(7)}` +
      ` (economy ${planet.parts.economy}, military ${planet.parts.military}, technology ${planet.parts.technology})` +
      `  asteroids ${String(totalOf(planet.asteroids)).padStart(3)}` +
      `  structures ${String(STRUCTURE_IDS.reduce((sum, structure) => sum + planet.structures[structure], 0)).padStart(2)}` +
      `  research ${String(BRANCH_IDS.reduce((sum, branch) => sum + planet.research[branch], 0)).padStart(2)}` +
      `  ships ${held(SHIP_CLASSES, planet.ships)}`
    );
  };
  if (world.result)
    lines.push(
      world.result.winner === NONE
        ? `Result: a draw after ${ticks(world.result.tick)}`
        : `Result: team ${world.result.winner} wins after ${ticks(world.result.tick)}`,
    );
  else lines.push(`Stopped at tick ${world.tick}, no result`);
  for (const team of world.teams) {
    lines.push(
      `Team ${team.id}  score ${teamScore(team, world.planets, rules)}` +
        `  commander ${planetName(team.commander)}  tax ${team.taxPercent}%` +
        `  fund ${counts(RESOURCE_IDS, team.fund)}`,
    );
    for (const member of team.members) lines.push(planetLine(member));
  }
  const neutrals = world.planets.filter((planet) => planet.kind === "neutral");
  if (neutrals.length > 0) lines.push("Neutral planets");
  for (const neutral of neutrals) lines.push(planetLine(neutral.id));
  return lines.join("\n");
}
