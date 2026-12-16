import { el as element } from "fuse-ui";
import { KILL_METHODS, type KillMethod } from "../engine/combat-stats.js";
import { WEAPONS } from "../engine/shot-log.js";
import type { CareerStats } from "../shared/career-stats.js";
import { number, details, metrics, section } from "./stats-elements.js";
const LABELS: Record<KillMethod, string> = {
  bomb: "Bomb",
  triple: "Triple bomb",
  five: "Five bomb",
  target: "Target bomb",
  gun: "Gun",
  shell: "Shell",
  trail: "Trail",
  rider: "Rider collision",
  wall: "Wall",
  unknown: "Other / unknown",
};
type MethodCounts = Pick<CareerStats["combat"], "kills" | "deaths">;
function combatBreakdown(stats: CareerStats, counts: MethodCounts) {
  const breakdown = details("Weapon & death breakdown"),
    table = element("table"),
    header = element("tr");
  for (const label of ["Method", "Kills", "Deaths", "Kills / use"])
    header.append(element("th", label));
  table.append(header);
  for (const method of KILL_METHODS) {
    const uses = WEAPONS.includes(method as (typeof WEAPONS)[number])
      ? stats.combat.uses[method as (typeof WEAPONS)[number]]
      : 0;
    if (!counts.kills[method] && !counts.deaths[method] && !uses) continue;
    const row = element("tr");
    row.append(
      element("td", LABELS[method]),
      element("td", number(counts.kills[method])),
      element("td", number(counts.deaths[method])),
      element(
        "td",
        uses
          ? `${(counts.kills[method] / uses).toFixed(2)} (${number(uses)} uses)`
          : "—",
      ),
    );
    table.append(row);
  }
  breakdown.append(
    table,
    element(
      "p",
      "Kills per use is efficiency, not accuracy. Uses include all shots in the selected games; targets cannot be assigned to missed shots.",
      "stats-muted",
    ),
  );
  return breakdown;
}
export function combatSection(stats: CareerStats) {
  const combat = section("COMBAT"),
    against = element("select");
  against.setAttribute("aria-label", "Combat opponent");
  for (const [value, label] of [
    ["all", "All opponents + hazards"],
    ["human", "Against humans"],
    ["ai", "Against AI"],
  ]) {
    const option = element("option", label);
    option.value = value!;
    against.append(option);
  }
  const combatBody = element("div");
  combat.append(against, combatBody);
  const renderCombat = (): void => {
    const mode = against.value as "all" | "human" | "ai",
      counts = mode === "all" ? stats.combat : stats.combat.versus[mode];
    const best = (kind: "kills" | "deaths") => {
      const key = [...KILL_METHODS].sort(
        (a, b) => counts[kind][b] - counts[kind][a],
      )[0]!;
      return counts[kind][key]
        ? `${LABELS[key]} · ${number(counts[kind][key])}`
        : "—";
    };
    const kills = Object.values(counts.kills).reduce((a, b) => a + b, 0),
      deaths = Object.values(counts.deaths).reduce((a, b) => a + b, 0);
    combatBody.replaceChildren(
      metrics([
        ["Signature weapon / method", best("kills")],
        ["Most often killed by", best("deaths")],
        ["Kills / deaths", `${number(kills)} / ${number(deaths)}`],
      ]),
    );
    combatBody.append(combatBreakdown(stats, counts));
  };
  against.onchange = renderCombat;
  renderCombat();
  combat.append(
    element(
      "p",
      `Detailed attribution: ${number(stats.detailMatches)} of ${number(stats.matches)} full games. Self-inflicted and uncredited deaths appear only under all opponents + hazards.`,
      "stats-muted",
    ),
  );
  return combat;
}
