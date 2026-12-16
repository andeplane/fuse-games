import type { Dom } from "./dom.js";

interface DailySeries {
  title: string;
  dates: string[];
  values: number[];
  unit: string;
  secondary?: number[];
}

function dailyValues(
  node: Dom["node"],
  { dates, unit, values, secondary }: DailySeries,
) {
  const details = node("details");
  details.append(node("summary", "", "Daily values"));
  const table = node("table"),
    head = node("tr");
  for (const label of [
    "Date · UTC",
    unit,
    ...(secondary ? ["Completions"] : []),
  ])
    head.append(node("th", "", label));
  const thead = node("thead");
  thead.append(head);
  const body = node("tbody");
  dates.forEach((day, index) => {
    const row = node("tr");
    row.append(node("th", "", day), node("td", "", String(values[index])));
    if (secondary) row.append(node("td", "", String(secondary[index])));
    body.append(row);
  });
  table.append(thead, body);
  details.append(table);
  return details;
}

export function activityChart({ node }: Dom, series: DailySeries): HTMLElement {
  const { title, dates, values, unit, secondary } = series;
  const figure = node("figure", "activity-chart");
  figure.append(node("figcaption", "", title));
  const document = figure.ownerDocument,
    ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 620 220");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    `${title}. ${unit}; exact daily values below.`,
  );
  const max = Math.max(1, ...values, ...(secondary ?? [])),
    ceiling = Math.max(1, Math.ceil(max / 4) * 4);
  for (let index = 0; index <= 4; index++) {
    const y = 180 - index * 40;
    const line = document.createElementNS(ns, "line");
    for (const [key, value] of Object.entries({
      x1: 44,
      x2: 608,
      y1: y,
      y2: y,
    }))
      line.setAttribute(key, String(value));
    line.setAttribute("class", "chart-grid");
    const text = document.createElementNS(ns, "text");
    text.setAttribute("x", "34");
    text.setAttribute("y", String(y + 4));
    text.setAttribute("text-anchor", "end");
    text.textContent = String((index * ceiling) / 4);
    svg.append(line, text);
  }
  const draw = (numbers: number[], className: string) => {
    const x = (index: number) =>
      numbers.length < 2 ? 326 : 44 + (index / (numbers.length - 1)) * 564;
    const y = (value: number) => 180 - (value / ceiling) * 160;
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute(
      "points",
      numbers.map((value, index) => `${x(index)},${y(value)}`).join(" "),
    );
    line.setAttribute("class", className);
    svg.append(line);
    numbers.forEach((value, index) => {
      const dot = document.createElementNS(ns, "circle");
      dot.setAttribute("cx", String(x(index)));
      dot.setAttribute("cy", String(y(value)));
      dot.setAttribute("r", "3");
      dot.setAttribute("class", className);
      const tooltip = document.createElementNS(ns, "title");
      tooltip.textContent = `${dates[index]}: ${value} ${className === "chart-secondary" ? "completions" : unit}`;
      dot.append(tooltip);
      svg.append(dot);
    });
  };
  draw(values, "chart-primary");
  if (secondary) draw(secondary, "chart-secondary");
  for (const [x, anchor, text] of [
    [44, "start", dates[0]],
    [608, "end", dates.at(-1)],
  ] as const) {
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", String(x));
    label.setAttribute("y", "210");
    label.setAttribute("text-anchor", anchor);
    label.textContent = text ?? "";
    svg.append(label);
  }
  figure.append(svg);
  if (secondary)
    figure.append(
      node("p", "chart-legend", "Cyan: round plays · Lime: completions"),
    );
  figure.append(dailyValues(node, series));
  return figure;
}
