import { el, button } from "fuse-ui";
import { chartSlots } from "../chart-slots.js";
import {
  SCORE_DIFFICULTIES,
  scorePercent,
  type SongBoard,
  type ScoreEntry,
} from "../song-scores.js";
import { packsOf } from "./packs.js";
import { PACKS_DATA } from "./packs-data.js";
import {
  playerName,
  showRanking,
  type LeaderboardOptions,
  type ScorePage,
} from "./song-ranking.js";

export interface ScoreSort {
  column: "song" | "pack" | "plays" | (typeof SCORE_DIFFICULTIES)[number];
  direction: "asc" | "desc";
}
function scoreValue(song: SongBoard, column: ScoreSort["column"]) {
  return column === "plays"
    ? song.plays
    : chartSlots(song.charts).find((chart) => chart.slot === column)?.top
        ?.rating;
}

export function sortScoreSongs(
  songs: readonly SongBoard[],
  sort: ScoreSort,
  packNames: ReadonlyMap<string, string> = new Map(),
): SongBoard[] {
  const title = (a: SongBoard, b: SongBoard) =>
    a.title.localeCompare(b.title, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  const sign = sort.direction === "asc" ? 1 : -1;
  return [...songs].sort((a, b) => {
    if (sort.column === "song") return sign * title(a, b);
    if (sort.column === "pack")
      return (
        sign *
          (packNames.get(a.song) ?? "").localeCompare(
            packNames.get(b.song) ?? "",
          ) || title(a, b)
      );
    const left = scoreValue(a, sort.column),
      right = scoreValue(b, sort.column);
    if (left === undefined || right === undefined)
      return left === right ? title(a, b) : left === undefined ? 1 : -1;
    return sign * (left - right) || title(a, b);
  });
}
export interface ScoreReader {
  catalog(): Promise<SongBoard[]>;
  leaderboard(song: string, chart: number): Promise<ScoreEntry[]>;
}
const columns = ["song", "pack", "plays", ...SCORE_DIFFICULTIES] as const;
const labels = ["Song", "Pack", "Verified plays", ...SCORE_DIFFICULTIES];
function browserElements(doc: Document) {
  const element = el("section", "", "fm-song-scores", doc);
  element.setAttribute("aria-label", "Song highscores");
  const browse = el("div", "", "fm-score-browse", doc);
  const intro = el("div", "", "fm-score-intro", doc);
  intro.append(
    el("h1", "Find your next high score.", "", doc),
    el("p", "Pick a song. See who leads. Make your mark.", "", doc),
  );
  const toolbar = el("div", "", "fm-score-toolbar", doc);
  const searchLabel = el(
    "label",
    "Search songs or packs",
    "fm-score-search-label",
    doc,
  );
  const search = el("input", "", "fm-score-search", doc);
  search.type = "search";
  search.placeholder = "Song title or pack name";
  searchLabel.append(search);
  const packLabel = el("label", "Song pack", "", doc);
  const packFilter = el("select", "", "fm-score-pack-filter", doc);
  packFilter.setAttribute("aria-label", "Song pack");
  packLabel.append(packFilter);
  const sortLabel = el("label", "Sort by", "", doc);
  const sortSelect = el("select", "", "fm-score-sort-select", doc);
  sortSelect.setAttribute("aria-label", "Sort by");
  for (const [index, column] of columns.entries()) {
    for (const direction of ["asc", "desc"] as const) {
      const option = el(
        "option",
        `${labels[index]} · ${column === "song" || column === "pack" ? (direction === "asc" ? "A–Z" : "Z–A") : direction === "asc" ? "lowest first" : "highest first"}`,
        "",
        doc,
      );
      option.value = `${column}:${direction}`;
      sortSelect.append(option);
    }
  }
  sortLabel.append(sortSelect);
  toolbar.append(searchLabel, packLabel, sortLabel);
  const state = el("p", "Loading song scores…", "fm-score-state", doc);
  state.setAttribute("role", "status");
  const retry = button("Try again", "fm-score-retry", doc);
  retry.hidden = true;
  const wrap = el("div", "", "fm-score-list", doc);
  const footnote = el(
    "p",
    "Verified plays count signed-in Score-mode completions on the current chart version since tracking began. Guest and Battle runs are excluded.",
    "fm-score-footnote",
    doc,
  );
  const detail = el("section", "", "fm-score-detail", doc);
  detail.hidden = true;
  detail.setAttribute("aria-label", "Selected song leaderboard");
  browse.append(intro, toolbar, state, retry, wrap, footnote);
  element.append(browse, detail);
  return {
    element,
    search,
    packFilter,
    sortSelect,
    state,
    retry,
    wrap,
    toolbar,
    detail,
    browse,
  };
}
type BrowserElements = ReturnType<typeof browserElements>;

type OpenSong = (song: SongBoard, chart: number, trigger: HTMLElement) => void;
function songRow(song: SongBoard, page: ScorePage, open: OpenSong) {
  const { doc, packNames } = page;
  const charts = chartSlots(song.charts);
  const row = el("tr", "", "", doc);
  row.dataset.song = song.song;
  const name = el("th", "", "fm-score-song", doc);
  name.scope = "row";
  const songButton = button(song.title, "fm-score-song-link", doc);
  songButton.setAttribute("aria-label", `${song.title}: open leaderboard`);
  songButton.onclick = () => open(song, charts.at(-1)?.chart ?? 0, songButton);
  name.append(songButton);
  row.append(
    name,
    el("td", packNames.get(song.song) ?? "", "fm-score-pack", doc),
    el("td", song.plays?.toLocaleString() ?? "—", "fm-score-plays", doc),
  );
  for (const slot of SCORE_DIFFICULTIES) {
    const cell = el("td", "", "fm-score-cell", doc);
    cell.dataset.label = slot;
    cell.dataset.level = slot.toLowerCase();
    const chart = charts.find((item) => item.slot === slot);
    if (chart) {
      const pick = button(
        chart.top ? scorePercent(chart.top.rating) : "Set a score",
        "fm-score-pick",
        doc,
      );
      pick.dataset.empty = String(!chart.top);
      pick.setAttribute(
        "aria-label",
        `${song.title}, ${slot}: ${chart.top ? `${chart.top.name}, ${scorePercent(chart.top.rating)}` : "no scores yet"}. Open leaderboard`,
      );
      pick.onclick = () => open(song, chart.chart, pick);
      cell.append(pick);
      if (chart.top) cell.append(playerName(chart.top, page));
    } else {
      cell.append(el("span", "—", "fm-score-unavailable", doc));
      cell.setAttribute("aria-label", `${slot}: chart unavailable`);
    }
    row.append(cell);
  }
  return row;
}

function scoreHeader(
  doc: Document,
  sort: ScoreSort,
  resort: (
    column: ScoreSort["column"],
    index: number,
    keyboard: boolean,
  ) => void,
) {
  const head = el("thead", "", "", doc),
    header = el("tr", "", "", doc);
  for (const [index, column] of columns.entries()) {
    const cell = el("th", "", "", doc);
    cell.scope = "col";
    cell.dataset.column = column.toLowerCase();
    cell.setAttribute("aria-label", labels[index]!);
    if (sort.column === column)
      cell.setAttribute(
        "aria-sort",
        sort.direction === "asc" ? "ascending" : "descending",
      );
    const pick = button(labels[index]!, "fm-score-sort", doc);
    pick.setAttribute(
      "aria-label",
      `Sort by ${labels[index]}${SCORE_DIFFICULTIES.some((slot) => slot === column) ? " top score" : ""}`,
    );
    pick.onclick = (event) => resort(column, index, event.detail === 0);
    cell.append(pick);
    header.append(cell);
  }
  head.append(header);
  return head;
}
function nextSort(sort: ScoreSort, column: ScoreSort["column"]): ScoreSort {
  return {
    column,
    direction:
      sort.column === column
        ? sort.direction === "asc"
          ? "desc"
          : "asc"
        : column === "song" || column === "pack"
          ? "asc"
          : "desc",
  };
}

function updatePacks(
  songs: SongBoard[],
  page: ScorePage,
  packFilter: HTMLSelectElement,
) {
  const { doc, options } = page;
  const packs = packsOf(
    songs.map((song) => ({ id: song.song })),
    undefined,
    options.packs ?? PACKS_DATA,
  );
  page.packNames = new Map(
    packs.flatMap((pack) =>
      pack.songs.map((song) => [song, pack.name] as const),
    ),
  );
  const all = el("option", "All packs", "", doc);
  all.value = "";
  packFilter.replaceChildren(all);
  for (const pack of packs) {
    const option = el("option", pack.name, "", doc);
    option.value = pack.name;
    packFilter.append(option);
  }
}

function visibleSongs(
  { search, packFilter }: BrowserElements,
  songs: SongBoard[],
  packNames: ReadonlyMap<string, string>,
  sort: ScoreSort,
) {
  const query = search.value.trim().toLocaleLowerCase();
  return sortScoreSongs(
    songs.filter(
      (song) =>
        `${song.title} ${packNames.get(song.song) ?? ""}`
          .toLocaleLowerCase()
          .includes(query) &&
        (!packFilter.value || packNames.get(song.song) === packFilter.value),
    ),
    sort,
    packNames,
  );
}
export function createSongLeaderboards(
  reader: ScoreReader,
  doc: Document = document,
  options: LeaderboardOptions = {},
) {
  const controls = browserElements(doc);
  const {
    element,
    search,
    packFilter,
    sortSelect,
    state,
    retry,
    wrap,
    toolbar,
    detail,
    browse,
  } = controls;
  const page: ScorePage = {
    doc,
    options,
    packNames: new Map(),
    generation: 0,
    disposed: false,
  };
  let songs: SongBoard[] = [];
  let sort: ScoreSort = { column: "song", direction: "asc" };
  let returnFocus: HTMLElement | undefined;
  function open(song: SongBoard, chartIndex: number, trigger: HTMLElement) {
    returnFocus = trigger;
    browse.hidden = true;
    detail.hidden = false;
    options.onViewChange?.(song.title);
    showRanking(page, song, chartIndex, detail, reader);
    element.scrollIntoView?.({ block: "start" });
  }
  function draw() {
    const visible = visibleSongs(controls, songs, page.packNames, sort);
    sortSelect.value = `${sort.column}:${sort.direction}`;
    const table = el("table", "", "fm-score-table", doc);
    const caption = el(
      "caption",
      "Song leaderboards: best verified accuracy by difficulty",
      "fm-score-sr-only",
      doc,
    );
    const head = scoreHeader(doc, sort, (column, index, keyboard) => {
      sort = nextSort(sort, column);
      draw();
      if (keyboard)
        wrap
          .querySelectorAll<HTMLButtonElement>("thead button")
          [index]?.focus({ preventScroll: true });
    });
    const body = el("tbody", "", "", doc);
    for (const song of visible) body.append(songRow(song, page, open));
    table.append(caption, head, body);
    wrap.replaceChildren(table);
    state.textContent = visible.length
      ? `${visible.length} ${visible.length === 1 ? "song" : "songs"} · Select a song or a score to view its leaderboard.`
      : "No songs match. Try another title or pack.";
  }
  async function load() {
    state.textContent = "Loading song scores…";
    retry.hidden = true;
    toolbar.hidden = true;
    try {
      const loaded = await reader.catalog();
      if (page.disposed) return;
      songs = loaded;
      updatePacks(songs, page, packFilter);
      toolbar.hidden = false;
      draw();
    } catch {
      if (!page.disposed) {
        state.textContent = "Could not load song scores. Try again.";
        retry.hidden = false;
      }
    }
  }
  retry.onclick = () => {
    void load();
  };
  search.oninput = draw;
  packFilter.onchange = draw;
  sortSelect.onchange = () => {
    const [column, direction] = sortSelect.value.split(":");
    const valid = columns.find((value) => value === column);
    if (valid && (direction === "asc" || direction === "desc")) {
      sort = { column: valid, direction };
      draw();
    }
  };
  void load();
  return {
    element,
    back() {
      if (detail.hidden) return false;
      page.generation++;
      detail.hidden = true;
      browse.hidden = false;
      options.onViewChange?.();
      returnFocus?.focus?.({ preventScroll: true });
      returnFocus?.scrollIntoView?.({ block: "nearest" });
      return true;
    },
    dispose() {
      page.disposed = true;
      page.generation++;
    },
  };
}
