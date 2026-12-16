import { createBackButton } from "./back.js";
import type { AccountMatchContext } from "./account.js";
import type { accountControls } from "./account-controls.js";
type Controls = ReturnType<typeof accountControls>;
/** One list of recent games and how far back it has been read. */
export interface Feed<Match> {
  matches: Match[];
  more: boolean;
  cursor?: string | number;
  loaded: boolean;
  state: "idle" | "loading" | "failed";
}
export const emptyFeed = <Match>(): Feed<Match> => ({
  matches: [],
  more: true,
  loaded: false,
  state: "idle",
});

/**
 * TODAY, YESTERDAY, else the date; the year only when it is not the current one. Local days, so a game played last
 * night reads as YESTERDAY wherever the player is.
 */
export function dayLabel(
  at: number,
  now: number,
  words: { today: string; yesterday: string } = {
    today: "TODAY",
    yesterday: "YESTERDAY",
  },
): string {
  const midnight = (value: number): number => {
    const d = new Date(value);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days === 0) return words.today;
  if (days === 1) return words.yesterday;
  const date = new Date(at);
  return date
    .toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(date.getFullYear() === new Date(now).getFullYear()
        ? {}
        : { year: "numeric" }),
    })
    .toUpperCase();
}
export function matchRows<Match extends { endedAt: number }>(
  ui: Controls,
  feed: Feed<Match>,
  now: number,
  render: (entry: Match, context: AccountMatchContext) => Node,
  open: (entry: Match) => void,
) {
  const { node, c, text } = ui;
  const list = node("div", "", c("list"));
  let day: string | undefined, rows: HTMLUListElement | undefined;
  for (const entry of feed.matches) {
    const label = dayLabel(entry.endedAt, now, text);
    if (label !== day || !rows) {
      day = label;
      rows = node("ul");
      const group = node("section", "", c("day"));
      group.append(node("h3", label), rows);
      list.append(group);
    }
    rows.append(
      render(entry, {
        now,
        day: label,
        open: () => open(entry),
      }),
    );
  }
  return list;
}
export function matchDetail<Match extends { endedAt: number }>(
  ui: Controls,
  entry: Match,
  actions: {
    now(): number;
    back(): void;
    detail(entry: Match, context: Omit<AccountMatchContext, "open">): Node;
  },
) {
  const { text, c, doc, body } = ui;
  const back = createBackButton({
    label: text.back,
    className: c("back"),
    onBack: actions.back,
    document: doc,
  });
  const now = actions.now();
  body.replaceChildren(
    back,
    actions.detail(entry, {
      now,
      day: dayLabel(entry.endedAt, now, text),
    }),
  );
  back.focus({ preventScroll: true });
}
