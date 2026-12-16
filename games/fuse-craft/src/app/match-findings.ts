import {
  dominanceCells,
  RULES,
  type World,
  type MatchEvent,
  type PlayerSample,
} from "../engine/index.js";
export interface ReportPlayer {
  id: string;
  name: string;
  color: string;
  winner: boolean;
  local: boolean;
}
export interface Finding {
  tone: "good" | "bad" | "neutral";
  text: string;
}
export function clock(ticks: number): string {
  const seconds = Math.floor(ticks / RULES.ticksPerSecond);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

interface Comparison {
  world: Readonly<World>;
  winner: ReportPlayer;
  winnerName: string;
  opponentId: string;
  opponentName: string;
  tone: "good" | "bad";
}
function compareGrowth(
  { world, winner, winnerName, opponentId, opponentName, tone }: Comparison,
  last: World["timeline"][number],
  out: Finding[],
) {
  const lead = world.timeline.find((sample) => {
    const a = sampleOf(sample, winner.id)?.territory ?? 0,
      b = sampleOf(sample, opponentId)?.territory ?? 0;
    return a >= b * 1.25 + 3;
  });
  if (lead)
    out.push({
      tone,
      text: `${winnerName} out-expanded ${opponentName} from ${clock(lead.tick)}: ${sampleOf(lead, winner.id)?.territory} cells to ${sampleOf(lead, opponentId)?.territory}.`,
    });
  const winnerEconomy = sampleOf(last, winner.id)?.biomassEarned ?? 0,
    subjectEconomy = sampleOf(last, opponentId)?.biomassEarned ?? 0;
  if (winnerEconomy > 0 && subjectEconomy > 0) {
    const ratio = winnerEconomy / subjectEconomy;
    if (ratio >= 1.15 || ratio <= 1 / 1.15)
      out.push({
        tone: ratio >= 1.15 ? tone : "neutral",
        text:
          ratio >= 1.15
            ? `${winnerName} earned ${Math.round((ratio - 1) * 100)}% more biomass than ${opponentName}.`
            : `${opponentName} earned more biomass, but ${winnerName} spent it better.`,
      });
  }
}
function compareCombat(
  { world, winner, winnerName, opponentId, opponentName, tone }: Comparison,
  out: Finding[],
) {
  const firstWeapon = (id: string) =>
    world.timeline.find((sample) => (sampleOf(sample, id)?.weapons ?? 0) > 0)
      ?.tick ?? null;
  const ww = firstWeapon(winner.id),
    sw = firstWeapon(opponentId);
  if (sw === null && ww !== null)
    out.push({
      tone,
      text: `${opponentName} never fielded a weapon; ${winnerName} had one by ${clock(ww)}.`,
    });
  else if (ww !== null && sw !== null && sw - ww >= 60 * RULES.ticksPerSecond)
    out.push({
      tone,
      text: `${winnerName} armed ${clock(sw - ww)} earlier than ${opponentName}.`,
    });
  const winnerStats = world.players.find((p) => p.id === winner.id)!.statistics,
    subjectStats = world.players.find((p) => p.id === opponentId)!.statistics;
  if (winnerStats.damage + subjectStats.damage > 0)
    out.push({
      tone: winnerStats.damage > subjectStats.damage ? tone : "neutral",
      text: `Damage dealt: ${winnerName} ${winnerStats.damage}, ${opponentName} ${subjectStats.damage}. Structures lost: ${winnerName} ${winnerStats.lost}, ${opponentName} ${subjectStats.lost}.`,
    });
}
function compareProjects(
  { world, winner, winnerName, opponentId, opponentName, tone }: Comparison,
  out: Finding[],
) {
  const count = (type: MatchEvent["type"], id: string) =>
    world.events.filter((e) => e.type === type && e.playerId === id).length;
  const wonProjects = count("researched", winner.id),
    otherProjects = count("researched", opponentId);
  if (wonProjects - otherProjects >= 2)
    out.push({
      tone,
      text: `${winnerName} finished ${wonProjects} research projects to ${opponentName}'s ${otherProjects}.`,
    });

  const wonClaims = count("claimed", winner.id),
    otherClaims = count("claimed", opponentId);
  if (wonClaims + otherClaims > 0)
    out.push({
      tone: "neutral",
      text: `Powerups claimed: ${winnerName} ${wonClaims}, ${opponentName} ${otherClaims}.`,
    });
}
/**
 * Why the match went the way it did, from the point of view of `subject`
 * (the local player, or the loser when watching), compared with the winner.
 */
export function findings(
  world: Readonly<World>,
  players: readonly ReportPlayer[],
  subjectId: string | null,
): Finding[] {
  const out: Finding[] = [];
  const winner = players.find((p) => p.winner);
  const name = (id: string) => players.find((p) => p.id === id)?.name ?? id;
  const last = world.timeline.at(-1);
  if (!winner || !last) {
    if (!winner && world.finished)
      out.push({
        tone: "neutral",
        text: "Every brain fell on the same tick: a draw.",
      });
    return out;
  }
  const subject =
    players.find((p) => p.id === subjectId && !p.winner) ??
    // Watching or winning: explain the strongest loser's defeat.
    [...players]
      .filter((p) => !p.winner)
      .sort(
        (a, b) =>
          (sampleOf(last, b.id)?.territory ?? 0) -
          (sampleOf(last, a.id)?.territory ?? 0),
      )[0];
  const won = players.find((p) => p.id === subjectId)?.winner ?? false;
  const tone = won ? "good" : "bad";
  const winnerName = name(winner.id);
  if (world.victory === "dominance")
    out.push({
      tone,
      text: `${winnerName} held ${sampleOf(last, winner.id)?.territory ?? 0} of ${dominanceCells(world)} cells needed for dominance for a full minute.`,
    });
  else {
    const hit = world.events.find(
      (e) => e.type === "brainHit" && e.playerId === winner.id,
    );
    out.push({
      tone,
      text: hit
        ? `${winnerName} first reached a rival brain at ${clock(hit.tick)} and destroyed the last one at ${clock(world.tick)}.`
        : `${winnerName} destroyed the last rival brain at ${clock(world.tick)}.`,
    });
  }
  if (!subject) return out;
  const opponentId = subject.id;
  const opponentName = name(opponentId);

  const comparison: Comparison = {
    world,
    winner,
    winnerName,
    opponentId,
    opponentName,
    tone,
  };
  compareGrowth(comparison, last, out);
  compareCombat(comparison, out);
  compareProjects(comparison, out);
  return out;
}

export function sampleOf(
  sample: { players: PlayerSample[] },
  id: string,
): PlayerSample | undefined {
  return sample.players.find((p) => p.id === id);
}
