import { el as element } from "fuse-ui";
import {
  careerFor,
  emptyCareer,
  GAME_GROUPS,
  gameGroup,
  mergeCareer,
  type CareerStats,
  type GameGroup,
} from "../shared/career-stats.js";
import { newRating, type Rivalries } from "fuse-platform/rating";
import type { HistoryEntry, UserProfile } from "../platform.js";
import { ratingCard } from "./player-rating.js";
export { ratingCard, leaderboardTable } from "./player-rating.js";
import { number, date, metrics, section, details } from "./stats-elements.js";
import { combatSection } from "./stats-combat.js";
export interface StatsPage {
  profile?: UserProfile;
  matches: HistoryEntry[];
  rivals?: Rivalries;
}
const percent = (value: number, total: number): string =>
  total ? `${Math.round((100 * value) / total)}%` : "—";
const duration = (ticks: number): string => {
  const seconds = Math.round(ticks / 20);
  return seconds >= 3600
    ? `${(seconds / 3600).toFixed(1)}h`
    : seconds >= 60
      ? `${Math.floor(seconds / 60)}m ${seconds % 60}s`
      : `${seconds}s`;
};
function bars(
  counts: readonly number[],
  labels: readonly string[],
): HTMLElement {
  const wrap = element("div", "", "stats-bars"),
    max = Math.max(1, ...counts),
    total = counts.reduce((a, b) => a + b, 0);
  counts.forEach((n, i) => {
    const row = element("div", "", "stats-bar");
    const track = element("span", "", "stats-track"),
      fill = element("i");
    fill.style.width = `${(100 * n) / max}%`;
    track.append(fill);
    row.append(
      element("span", labels[i] ?? String(i + 1)),
      track,
      element("span", `${number(n)} · ${percent(n, total)}`),
    );
    wrap.append(row);
  });
  return wrap;
}
function rivalrySection(page: StatsPage): HTMLElement {
  const rivals = section(
      "RIVALRIES",
      "All time · signed-in humans · unaffected by the game filters",
    ),
    columns = element("div", "", "stats-rivals");
  for (const [title, list] of [
    ["Nemeses", page.rivals?.nemeses ?? []],
    ["Prey", page.rivals?.prey ?? []],
  ] as const) {
    const column = element("div");
    column.append(element("h4", title));
    if (!list.length)
      column.append(element("p", "Your rivalries start here.", "stats-muted"));
    const items = element("ol");
    for (const r of list) {
      const item = element("li");
      item.append(
        element("strong", r.name),
        element("span", `${r.kills} kills / ${r.deaths} deaths`, "stats-muted"),
      );
      items.append(item);
    }
    column.append(items);
    columns.append(column);
  }
  rivals.append(columns);
  return rivals;
}
interface StatsOptions {
  openMatch?(match: HistoryEntry): void;
}

function selectStats(
  page: StatsPage,
  group: HTMLSelectElement,
  period: HTMLSelectElement,
) {
  const stats = emptyCareer(),
    filter = group.value as GameGroup | "all";
  const recent = page.matches
    .slice(0, 20)
    .filter((m) => filter === "all" || gameGroup(m.result.players) === filter);
  if (period.value === "all") {
    for (const key of GAME_GROUPS)
      if ((filter === "all" || key === filter) && page.profile?.career?.[key])
        mergeCareer(stats, page.profile.career[key]);
  } else
    for (const match of recent) {
      const me = match.result.players.find((p) => p.playerId === match.you);
      if (me) mergeCareer(stats, careerFor(me, match.result.players));
    }
  return { stats, recent };
}
function showTotals(
  content: HTMLElement,
  stats: CareerStats,
  page: StatsPage,
  period: HTMLSelectElement,
) {
  content.replaceChildren(
    metrics(
      [
        ["Full games", number(stats.matches)],
        ["Win rate", percent(stats.wins, stats.matches)],
        ["Kills", number(stats.kills)],
        ["Distance · arena units", number(stats.distance)],
      ],
      "stats-primary",
    ),
  );
  if (!stats.matches)
    content.append(
      element(
        "p",
        "No recorded full games in this selection yet.",
        "stats-empty",
      ),
    );
  if (
    period.value === "all" &&
    page.profile?.totals.matches &&
    Object.values(page.profile.career ?? {}).reduce(
      (n, s) => n + s.matches,
      0,
    ) < page.profile.totals.matches
  )
    content.append(
      element(
        "p",
        "Career totals count completed full games, not individual rounds. Older games may lack detailed stats.",
        "stats-muted",
      ),
    );
}
function recentForm(recent: HistoryEntry[], options: StatsOptions) {
  const form = element("div", "", "stats-form");
  form.append(element("span", "Recent finishes", "stats-muted"));
  for (const m of [...recent.slice(0, 10)].reverse()) {
    const p = m.result.players.find((p) => p.playerId === m.you);
    if (!p) continue;
    const open = options.openMatch,
      chip = element(open ? "button" : "span", `#${p.matchPlacement}`);
    chip.className = "stats-finish";
    chip.dataset.won = String(p.matchPlacement === 1);
    chip.title = `${date(m.endedAt)} · ${p.matchPlacement} of ${m.result.players.length} riders${open ? " · Open results" : ""}`;
    if (open && chip instanceof HTMLButtonElement) {
      chip.type = "button";
      chip.onclick = () => open(m);
    }
    form.append(chip);
  }
  return form;
}
function resultSection(
  stats: CareerStats,
  recent: HistoryEntry[],
  options: StatsOptions,
) {
  const results = section("RESULTS");
  const places = stats.placements.slice(
    0,
    Math.max(
      3,
      stats.placements.reduce((last, n, i) => (n > 0 ? i : last), -1) + 1,
    ),
  );
  results.append(
    bars(
      places,
      places.map((_, i) => `#${i + 1}`),
    ),
    metrics([
      ["Round win rate", percent(stats.roundWins, stats.rounds)],
      [
        "Average finish",
        stats.matches ? (stats.placeSum / stats.matches).toFixed(1) : "—",
      ],
      ["Field beaten", percent(stats.fieldScore, stats.opponents)],
    ]),
  );
  results.append(recentForm(recent, options));
  return results;
}

function renderRecords(content: HTMLElement, stats: CareerStats) {
  const records = section("PERSONAL BESTS");
  records.append(
    metrics([
      ["Kills in a match", number(stats.bestKills)],
      ["Longest life", duration(stats.longestLife)],
      ["Distance in a match", number(stats.furthestMatch)],
    ]),
  );
  content.append(records);
  const more = details("More riding stats");
  more.append(
    metrics([
      ["Time alive", duration(stats.survival)],
      [
        "Average life",
        stats.rounds ? duration(stats.survival / stats.rounds) : "—",
      ],
      ["Bombs placed", number(stats.bombs)],
      ["Pickups collected", number(stats.pickups)],
      ["Portal transits", number(stats.portals)],
      ["Wall bounces", number(stats.bounces)],
      ["Invulnerable time", duration(stats.invulnerable)],
      ["Self-inflicted deaths", number(stats.combat.selfDeaths)],
    ]),
  );
  more.append(
    element("p", "Round finishes", "stats-muted"),
    bars(stats.combat.roundPlaces, [
      "#1",
      "#2",
      "#3",
      "#4",
      "#5",
      "#6",
      "#7",
      "#8",
    ]),
  );
  content.append(more);
}
export function playerStats(
  page: StatsPage,
  options: StatsOptions = {},
): HTMLElement {
  const root = element("div", "", "player-stats");
  root.append(
    ratingCard(page.profile?.rating ?? newRating(), page.profile?.rank),
  );
  const controls = element("div", "", "stats-filters"),
    period = element("select"),
    group = element("select");
  period.setAttribute("aria-label", "Stats period");
  group.setAttribute("aria-label", "Game opponents");
  for (const [value, label] of [
    ["all", "All time"],
    ["recent", "Last 20 full games"],
  ]) {
    const option = element("option", label);
    option.value = value!;
    period.append(option);
  }
  for (const [value, label] of [
    ["all", "All full games"],
    ["human", "Humans only"],
    ["mixed", "Humans + AI"],
    ["practice", "AI / solo practice"],
  ]) {
    const option = element("option", label);
    option.value = value!;
    group.append(option);
  }
  controls.append(
    period,
    group,
    element(
      "span",
      "Full-game career stats below · Separate from the round-by-round Elo above",
      "stats-muted",
    ),
  );
  root.append(controls);
  const content = element("div", "", "stats-content");
  root.append(content);
  const render = (): void => {
    const { stats, recent } = selectStats(page, group, period);
    showTotals(content, stats, page, period);
    content.append(resultSection(stats, recent, options), rivalrySection(page));
    content.append(combatSection(stats));
    renderRecords(content, stats);
  };
  period.onchange = render;
  group.onchange = render;
  render();
  return root;
}
