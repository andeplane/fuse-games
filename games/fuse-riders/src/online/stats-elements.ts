import { el as element } from "fuse-ui";
export const number = (value: number): string =>
  Math.round(value).toLocaleString();
export const date = (at: number): string =>
  new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
export const signed = (n: number): string => `${n > 0 ? "+" : ""}${number(n)}`;
export function metrics(
  items: [string, string][],
  className = "",
): HTMLDListElement {
  const list = element("dl", "", `stats-metrics ${className}`);
  for (const [label, value] of items) {
    const cell = element("div");
    cell.append(element("dt", label), element("dd", value));
    list.append(cell);
  }
  return list;
}
export function section(title: string, subtitle?: string): HTMLElement {
  const s = element("section", "", "stats-section");
  s.append(element("h3", title));
  if (subtitle) s.append(element("p", subtitle, "stats-muted"));
  return s;
}
export function details(title: string): HTMLDetailsElement {
  const d = element("details", "", "stats-details");
  d.append(element("summary", title));
  return d;
}
