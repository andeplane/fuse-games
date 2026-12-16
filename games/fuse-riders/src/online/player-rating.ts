import { el as element } from "fuse-ui";
import type { Rating, LeaderboardEntry } from "fuse-platform/rating";
import { number, signed, date, section, details } from "./stats-elements.js";

const svgElement = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs))
    e.setAttribute(key, String(value));
  return e;
};
function ratingGraph(rating: Rating, last: Rating["points"][number]) {
  const points = rating.points,
    samples = [
      { at: points[0]!.at, value: points[0]!.before },
      ...points.map((p) => ({ at: p.at, value: p.after })),
    ];
  const values = samples.map((p) => p.value),
    min = Math.floor((Math.min(...values) - 12) / 20) * 20,
    max = Math.ceil((Math.max(...values) + 12) / 20) * 20;
  const width = window.innerWidth < 540 ? 340 : 640,
    height = 190,
    left = 52,
    right = 16,
    top = 16,
    bottom = 34;
  // One evenly spaced step per rated entry, so rounds played back to back
  // are as readable as rounds days apart.
  const x = (i: number): number =>
    left + (i / Math.max(1, samples.length - 1)) * (width - left - right);
  const y = (value: number): number =>
    top + ((max - value) / (max - min)) * (height - top - bottom);
  const chart = svgElement("svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": `Elo rating per rated entry, ${number(points.length)} latest entries ending ${date(last.at)}. Current ${number(rating.value)}.`,
    class: "rating-chart",
  });
  const title = svgElement("title");
  title.textContent = "Elo rating per rated entry";
  chart.append(title);
  for (const tick of [min, (min + max) / 2, max]) {
    chart.append(
      svgElement("line", {
        x1: left,
        x2: width - right,
        y1: y(tick),
        y2: y(tick),
        class: "rating-grid",
      }),
    );
    const label = svgElement("text", {
      x: left - 8,
      y: y(tick) + 4,
      "text-anchor": "end",
    });
    label.textContent = number(tick);
    chart.append(label);
  }
  chart.append(
    svgElement("polyline", {
      points: samples.map((p, i) => `${x(i)},${y(p.value)}`).join(" "),
      fill: "none",
      class: "rating-line",
    }),
  );
  samples.forEach((p, i) => {
    const dot = svgElement("circle", {
      cx: x(i),
      cy: y(p.value),
      r: i === samples.length - 1 ? 4 : 2.5,
      class: "rating-dot",
    });
    const t = svgElement("title");
    t.textContent =
      i === 0
        ? `Before entry 1 · ${number(p.value)} Elo`
        : `Entry ${number(i)} · ${date(p.at)} · ${number(p.value)} Elo`;
    dot.append(t);
    chart.append(dot);
  });
  for (const [text, pos, anchor] of [
    ["Start", left, "start"],
    [`Entry ${number(points.length)} · ${date(last.at)}`, width - right, "end"],
  ] as const) {
    const label = svgElement("text", {
      x: pos,
      y: height - 7,
      "text-anchor": anchor,
    });
    label.textContent = text;
    chart.append(label);
  }
  return chart;
}
function ratingHistory(points: Rating["points"]) {
  const data = details(`Round-by-round Elo · latest ${points.length} entries`),
    table = element("table");
  const header = element("tr");
  for (const label of ["Result", "Date", "Elo", "Change"])
    header.append(element("th", label));
  table.append(header);
  for (const p of [...points].reverse()) {
    const row = element("tr");
    row.append(
      element(
        "td",
        p.round === undefined
          ? "Earlier full game"
          : `Round ${p.round}${p.opponents === 0 ? " · no signed-in opponent" : ""}`,
      ),
      element("td", new Date(p.at).toLocaleString()),
      element("td", number(p.after)),
      element("td", signed(Math.round(p.after) - Math.round(p.before))),
    );
    table.append(row);
  }
  data.append(table);
  return data;
}
export function ratingCard(rating: Rating, rank?: number): HTMLElement {
  const card = section(
    "RIDER ELO",
    "Every individual round counts · Only signed-in humans affect Elo",
  );
  card.classList.add("stats-rating");
  const last = rating.points.at(-1),
    head = element("div", "", "rating-heading");
  const current = element("strong", number(rating.value), "rating-value");
  current.dataset.testid = "elo-value";
  head.append(
    current,
    element(
      "span",
      rank ? `#${number(rank)} GLOBAL` : "UNRANKED",
      "rating-rank",
    ),
  );
  if (last)
    head.append(
      element(
        "span",
        `${signed(Math.round(last.after) - Math.round(last.before))} ${last.round === undefined ? "earlier full game" : "last round"}`,
        "rating-delta",
      ),
    );
  card.append(
    head,
    element(
      "p",
      `${rating.games < 10 ? "Provisional · " : ""}${number(rating.rounds ?? 0)} rounds recorded${rating.games > (rating.rounds ?? 0) ? ` · ${number(rating.games - (rating.rounds ?? 0))} earlier full-game ratings` : ""} · Peak ${number(rating.peak)}`,
      "stats-muted",
    ),
  );
  if (!last) {
    card.append(
      element(
        "p",
        "Your graph starts after your first signed-in round. With no other signed-in human, the round is recorded with zero Elo change. Guests and bots never affect Elo.",
        "stats-empty",
      ),
    );
  } else {
    card.append(ratingGraph(rating, last));
    card.append(ratingHistory(rating.points));
  }
  const rules = details("How Elo works");
  rules.append(
    element(
      "p",
      "Start at 1,000. Elo updates after each individual round, comparing only signed-in human finishers with each other. Every signed-in finisher records a round; without another signed-in human the Elo change is zero. Guests and bots are excluded; ties split the result. You can join late or leave between rounds and keep the Elo from rounds you completed. Reports must agree before ratings settle, and a missing finisher report can delay settlement. Earlier whole-game ratings remain in your history. This community ladder uses peer-confirmed results.",
    ),
  );
  card.append(rules);
  return card;
}
export function leaderboardTable(
  players: readonly LeaderboardEntry[],
  friendButton?: (publicId: string) => HTMLElement,
  openPlayer?: (publicId: string, name: string) => void,
): HTMLElement {
  const root = section(
    "GLOBAL LEADERBOARD",
    "Top 50 · Rounds includes zero-change rounds · Older full-game Elo is retained",
  );
  if (!players.length) {
    root.append(
      element(
        "p",
        "The grid is waiting for its first ranked riders.",
        "stats-empty",
      ),
    );
    return root;
  }
  const table = element("table", "", "stats-leaderboard"),
    header = element("tr");
  for (const label of ["Rank", "Rider", "Elo", "Rounds"])
    header.append(element("th", label));
  table.append(header);
  for (const p of players) {
    const row = element("tr");
    row.dataset.you = String(!!p.you);
    const rider = element("td");
    if (openPlayer && p.publicId) {
      const name = element(
        "button",
        `${p.name}${p.you ? " (you)" : ""}`,
        "fui-button",
      );
      name.type = "button";
      name.onclick = () => openPlayer(p.publicId!, p.name);
      rider.append(name);
    } else rider.textContent = `${p.name}${p.you ? " (you)" : ""}`;
    if (friendButton && p.publicId && !p.you)
      rider.append(friendButton(p.publicId));
    row.append(
      element("td", `#${p.rank}`),
      rider,
      element("td", number(p.elo)),
      element("td", number(p.rounds ?? 0)),
    );
    table.append(row);
  }
  root.append(table);
  return root;
}
