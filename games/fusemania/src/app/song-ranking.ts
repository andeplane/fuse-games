import { el, button } from "fuse-ui";
import { chartSlots } from "../chart-slots.js";
import {
  SCORE_DIFFICULTIES,
  scorePercent,
  type ScoreEntry,
  type SongBoard,
} from "../song-scores.js";
import type { SongPack } from "./packs.js";
export interface LeaderboardOptions {
  packs?: readonly SongPack[];
  openPlayer?(publicId: string, name: string): void;
  playHref?(song: string, chart: number): string;
  onViewChange?(song?: string): void;
}
export interface ScorePage {
  doc: Document;
  options: LeaderboardOptions;
  packNames: ReadonlyMap<string, string>;
  generation: number;
  disposed: boolean;
}
export function playerName(player: ScoreEntry, { doc, options }: ScorePage) {
  if (!options.openPlayer || !player.publicId)
    return el("span", player.name, "fm-score-player", doc);
  const link = button(player.name, "fm-score-player-link", doc);
  link.setAttribute("aria-label", `View ${player.name}'s activity`);
  link.onclick = () => options.openPlayer?.(player.publicId!, player.name);
  return link;
}

type Chart = ReturnType<typeof chartSlots<SongBoard["charts"][number]>>[number];

function showScores(
  page: ScorePage,
  song: SongBoard,
  chosen: Chart,
  players: ScoreEntry[],
  { ranking, message }: Details,
) {
  const { doc } = page;
  message.textContent = players.length
    ? `${players.length} verified ${players.length === 1 ? "score" : "scores"} · ${chosen.slot}`
    : "No scores yet. Set the first one.";
  if (!players.length) {
    ranking.append(
      el(
        "p",
        "This leaderboard is waiting for its first finisher.",
        "fm-score-empty",
        doc,
      ),
    );
    return;
  }
  const table = el("table", "", "fm-score-board", doc);
  const caption = el(
    "caption",
    `${song.title} · ${chosen.slot} leaderboard`,
    "fm-score-sr-only",
    doc,
  );
  const head = el("thead", "", "", doc),
    header = el("tr", "", "", doc);
  for (const label of ["Rank", "Player", "Accuracy"]) {
    const cell = el("th", label, "", doc);
    cell.scope = "col";
    header.append(cell);
  }
  head.append(header);
  const body = el("tbody", "", "", doc);
  for (const [index, player] of players.entries()) {
    const row = el("tr", "", "", doc);
    const name = el("td", "", "", doc);
    name.append(playerName(player, page));
    row.append(
      el("td", String(index + 1).padStart(2, "0"), "fm-score-rank", doc),
      name,
      el("td", scorePercent(player.rating), "fm-score-accuracy", doc),
    );
    body.append(row);
  }
  table.append(caption, head, body);
  ranking.append(table);
}

function details(
  { doc, packNames, options }: ScorePage,
  song: SongBoard,
  detail: HTMLElement,
) {
  const heading = el("h1", song.title, "", doc);
  heading.tabIndex = -1;
  const meta = el(
    "p",
    `${packNames.get(song.song) ?? ""} · ${song.plays === undefined ? "Play count unavailable" : `${song.plays.toLocaleString()} verified plays`}`,
    "fm-score-meta",
    doc,
  );
  const tabs = el("div", "", "fm-score-tabs", doc);
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Chart difficulty");
  const actions = el("div", "", "fm-score-detail-actions", doc);
  const play = el("a", "Play this chart", "fm-score-play", doc);
  const help = el(
    "p",
    "Sign in and finish a song in Score mode to join the leaderboard.",
    "fm-score-help",
    doc,
  );
  if (options.playHref) actions.append(play);
  actions.append(help);
  const message = el("p", "", "fm-score-board-state", doc);
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  const ranking = el("div", "", "fm-score-ranking", doc);
  detail.replaceChildren(heading, meta, tabs, actions, message, ranking);
  return { heading, tabs, message, play, ranking };
}
type Details = ReturnType<typeof details>;
export function showRanking(
  page: ScorePage,
  song: SongBoard,
  chartIndex: number,
  detail: HTMLElement,
  reader: { leaderboard(id: string, chart: number): Promise<ScoreEntry[]> },
) {
  const { doc, options } = page;
  const charts = chartSlots(song.charts);
  const parts = details(page, song, detail);
  const { heading, tabs, message, play, ranking } = parts;
  async function loadChart(chosen: Chart) {
    const own = ++page.generation;
    for (const tab of tabs.querySelectorAll<HTMLButtonElement>("button"))
      tab.setAttribute(
        "aria-pressed",
        String(Number(tab.dataset.chart) === chosen.chart),
      );
    if (options.playHref) play.href = options.playHref(song.song, chosen.chart);
    message.textContent = `Loading ${chosen.slot.toLowerCase()} leaderboard…`;
    ranking.replaceChildren();
    try {
      const players = await reader.leaderboard(song.song, chosen.chart);
      if (page.disposed || own !== page.generation) return;
      showScores(page, song, chosen, players, parts);
    } catch {
      if (page.disposed || own !== page.generation) return;
      message.textContent = "Could not load this leaderboard.";
      const again = button("Try again", "fm-score-retry", doc);
      again.onclick = () => {
        void loadChart(chosen);
      };
      ranking.append(again);
    }
  }
  for (const slot of SCORE_DIFFICULTIES) {
    const chart = charts.find((item) => item.slot === slot);
    const tab = button(slot, "fm-score-tab", doc);
    tab.dataset.level = slot.toLowerCase();
    tab.disabled = !chart;
    tab.setAttribute("aria-pressed", "false");
    if (chart) {
      tab.dataset.chart = String(chart.chart);
      if (chart.meter !== undefined)
        tab.append(el("span", String(chart.meter), "fm-score-meter", doc));
      tab.onclick = () => {
        void loadChart(chart);
      };
    }
    tabs.append(tab);
  }
  const selected =
    charts.find((chart) => chart.chart === chartIndex) ?? charts.at(-1);
  play.hidden = !selected;
  if (selected) void loadChart(selected);
  else message.textContent = "No playable charts are available for this song.";
  heading.focus?.({ preventScroll: true });
}
