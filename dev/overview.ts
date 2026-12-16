import type {
  ExplorerEvent,
  ExplorerResult,
  EventConstraint,
} from "fuse-telemetry/explorer-contracts";
import type { Dom } from "./dom.js";
import { coverageNote } from "./events.js";
import { isParticipation } from "fuse-telemetry/explorer-contracts";
import { activityChart } from "./activity-chart.js";

const count = (events: readonly ExplorerEvent[], name: string) =>
  events.filter((event) => event.name === name && isParticipation(event))
    .length;
const unique = (
  events: readonly ExplorerEvent[],
  key: "userId" | "sessionId",
) => new Set(events.map((event) => event[key])).size;

interface OverviewContext {
  dom: Dom;
  data: ExplorerResult;
  section: HTMLElement;
  from: string;
  to: string;
}
type ActiveCounts = { daily: number; monthly: number };

function gameStarts(event: ExplorerEvent) {
  return (
    isParticipation(event) &&
    (event.name === "fuse.Round Started" || event.name === "fuse.Match Started")
  );
}

function activeLabel(
  summary: ActiveCounts | undefined,
  period: keyof ActiveCounts,
  month: ExplorerResult,
  daily: ExplorerEvent[],
) {
  if (summary) return String(summary[period]);
  if (month.truncated) return "—";
  return String(unique(period === "daily" ? daily : month.events, "userId"));
}

function showActivity(
  { section, dom, data, to }: OverviewContext,
  activeMonth: ExplorerResult,
  activeCounts?: ActiveCounts,
) {
  const { node } = dom;
  const daily = activeMonth.events.filter(
    (event) => new Date(event.occurredAt).toISOString().slice(0, 10) === to,
  );
  const stats = node("dl", "activity-summary");
  const countPrefix = data.truncated ? "≥ " : "";
  const measures = [
    [
      "DAU",
      activeLabel(activeCounts, "daily", activeMonth, daily),
      `Active browsers · ${to}`,
    ],
    [
      "MAU",
      activeLabel(activeCounts, "monthly", activeMonth, daily),
      `Active browsers · ${to.slice(0, 7)} to date`,
    ],
    [
      "Round plays",
      `${countPrefix}${data.summary.roundPlays}`,
      "Participating browsers · selected dates",
    ],
    [
      "Match plays",
      `${countPrefix}${data.summary.matchPlays}`,
      "Match starts · selected dates",
    ],
    [
      "Sessions",
      `${countPrefix}${data.summary.sessions}`,
      "Visits with matching events",
    ],
    [
      "Games played",
      `${countPrefix}${new Set(data.events.filter(gameStarts).map((event) => event.gameId)).size}`,
      "Games with a round or match start",
    ],
  ];
  for (const [label, value, detail] of measures) {
    const block = node("div");
    block.append(
      node("dt", "", label),
      node("dd", "number", value),
      node("p", "muted", detail),
    );
    stats.append(block);
  }
  section.append(stats, coverageNote(dom, data));
  if (data.summary.participationUnknown)
    section.append(
      node(
        "p",
        "notice",
        `${data.summary.participationUnknown} legacy play observations have no participation flag. They remain in Raw Events and browser/session activity, but are excluded from play totals.`,
      ),
    );
  if (activeCounts && data.truncated)
    section.append(
      node(
        "p",
        "notice",
        "DAU and MAU use complete deduplicated summaries. Other counts describe the loaded raw-event slice.",
      ),
    );
  if (activeMonth.truncated && !activeCounts)
    section.append(
      node(
        "p",
        "notice",
        "Complete active-browser history is unavailable within the query or retention limit. DAU/MAU are withheld rather than undercounted. Narrow the game or filters, or choose a recent month.",
      ),
    );
}

function showCharts({ section, dom, data, from, to }: OverviewContext) {
  const { node } = dom;
  const charts = node("div", "activity-charts");
  const days: string[] = [];
  for (
    let time = Date.parse(`${from}T00:00:00Z`);
    time <= Date.parse(`${to}T00:00:00Z`);
    time += 86400_000
  )
    days.push(new Date(time).toISOString().slice(0, 10));
  const dailyEvents = days.map((day) =>
    data.events.filter((event) =>
      new Date(event.occurredAt).toISOString().startsWith(day),
    ),
  );
  charts.append(
    activityChart(dom, {
      title: "Daily active browsers",
      dates: days,
      values: dailyEvents.map((events) => unique(events, "userId")),
      unit: "browsers",
    }),
    activityChart(dom, {
      title: "Rounds played and completed",
      dates: days,
      values: dailyEvents.map((events) => count(events, "fuse.Round Started")),
      unit: "round plays",
      secondary: dailyEvents.map((events) => count(events, "fuse.Round Ended")),
    }),
  );
  if (data.truncated)
    section.append(
      node(
        "p",
        "notice",
        "Charts are withheld because the selected history is incomplete. Narrow the dates or game to show complete daily values.",
      ),
    );
  else section.append(charts);
}

function showGames(
  { section, dom, data, from, to }: OverviewContext,
  drill: (rule?: EventConstraint) => void,
) {
  const { node, button } = dom;
  const heading = node("div", "section-heading");
  heading.append(
    node("h2", "", "Which games are people playing?"),
    node("p", "muted", `${from} – ${to} · click any game to investigate`),
  );
  section.append(heading);
  const wrap = node("div", "table-wrap"),
    table = node("table"),
    head = node("thead"),
    tr = node("tr");
  for (const label of [
    "Game",
    "Players",
    "Sessions",
    "Round plays",
    "Completions",
    "Match plays",
    "Events",
  ]) {
    const th = node("th", "", label);
    th.scope = "col";
    tr.append(th);
  }
  head.append(tr);
  const body = node("tbody");
  const games = [...new Set(data.events.map((event) => event.gameId))]
    .map((game) => ({
      game,
      events: data.events.filter((event) => event.gameId === game),
    }))
    .sort(
      (a, b) =>
        count(b.events, "fuse.Round Started") -
          count(a.events, "fuse.Round Started") ||
        b.events.length - a.events.length,
    );
  for (const { game, events } of games) {
    const row = node("tr"),
      title = node("th");
    title.scope = "row";
    title.append(
      button(
        game,
        () => drill({ field: "gameId", operator: "eq", value: game }),
        "dimension",
      ),
    );
    row.append(title);
    for (const value of [
      unique(events, "userId"),
      unique(events, "sessionId"),
      count(events, "fuse.Round Started"),
      count(events, "fuse.Round Ended"),
      count(events, "fuse.Match Started"),
      events.length,
    ])
      row.append(node("td", "number", value.toLocaleString()));
    body.append(row);
  }
  table.append(head, body);
  wrap.append(table);
  section.append(wrap);
  if (!games.length)
    section.append(
      node(
        "p",
        "empty-state",
        "No matching activity. Choose another game or date range, or clear a constraint.",
      ),
    );
}

export function renderOverview(
  dom: Dom,
  data: ExplorerResult,
  activeMonth: ExplorerResult,
  from: string,
  to: string,
  drill: (rule?: EventConstraint) => void,
  activeCounts?: ActiveCounts,
): HTMLElement {
  const { node, button } = dom;
  const section = node("section", "overview");
  const top = node("div", "section-heading");
  top.append(
    node("h2", "", "Who is playing, and how much?"),
    button("Explore raw events", () => drill(), "quiet"),
  );
  section.append(top);
  const context = { section, dom, data, from, to };
  showActivity(context, activeMonth, activeCounts);
  showCharts(context);
  showGames(context, drill);
  const details = node("details", "metric-definitions");
  details.append(
    node("summary", "", "How these numbers are counted"),
    node(
      "p",
      "muted",
      "DAU counts distinct anonymous browsers on the selected end date. MAU counts distinct browsers from the first of that calendar month through the end date. They use the same game and event constraints. Round and match plays count browser participation, not unique multiplayer worlds. Completion counts are end events in the selected period; they are not a cohort conversion rate. Session times cover observed matching events, not continuous measured playtime.",
    ),
  );
  section.append(details);
  return section;
}
