import type { ActivityBrowserOptions } from "./activity.js";
type Source = ActivityBrowserOptions["source"];
type GameActivity = Awaited<ReturnType<Source["event"]>>;
type ActivityGroup = Awaited<ReturnType<Source["group"]>>;
interface ActivityControls {
  node<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    className?: string,
  ): HTMLElementTagNameMap[K];
  button(
    text: string,
    action: () => void,
    className?: string,
  ): HTMLButtonElement;
  labelGame(id: string): string;
}
interface Navigation {
  openEvent(id: string, source?: HTMLElement): Promise<void>;
  showPlayer(id: string, name: string): void;
}
const score = (event: GameActivity, value: number) => {
  const supplied = event.context.scoreDivisor;
  const divisor =
    typeof supplied === "number" &&
    Number.isSafeInteger(supplied) &&
    supplied > 0
      ? supplied
      : 1;
  return event.context.scoreUnit === "percent"
    ? `${(Math.floor(value / divisor / 100) / 100).toFixed(2)}%`
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
};
const title = (event: GameActivity) => {
  const winner = event.players.find((player) => player.id === event.winner);
  return `${winner ? `${winner.name} won · ` : ""}${event.title}`;
};
function timeOf(node: ActivityControls["node"], event: GameActivity) {
  const time = node(
    "time",
    new Date(event.endedAt).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
  time.dateTime = new Date(event.endedAt).toISOString();
  return time;
}
function describe(event: GameActivity) {
  return `${event.mode === "unknown" ? "Earlier play" : event.mode === "solo" ? "Solo" : "Multiplayer"} · ${event.kind === "round" ? `Round ${event.round}` : `${event.rounds} rounds`}`;
}
function playerLabel(
  { button, node }: ActivityControls,
  showPlayer: Navigation["showPlayer"],
) {
  const playerName = (player: GameActivity["players"][number]) =>
    player.publicId
      ? button(
          player.name,
          () => showPlayer(player.publicId!, player.name),
          "fui-activity-player",
        )
      : node("span", `${player.name}${player.bot ? " · AI" : ""}`);
  return playerName;
}
export function activityRows(
  ui: ActivityControls,
  nav: Navigation,
  events: readonly GameActivity[],
) {
  const { node, button, labelGame } = ui;
  const { openEvent } = nav;
  const playerName = playerLabel(ui, nav.showPlayer);
  const list = node("ol", "", "fui-activity-list");
  for (const event of events) {
    const row = node("li"),
      open = button(
        `${labelGame(event.gameId)} · ${title(event)}`,
        () => {
          void openEvent(event.id, open);
        },
        "fui-activity-open",
      ),
      players = node("div", "", "fui-activity-players");
    row.append(timeOf(node, event), open, node("small", describe(event)));
    for (const player of event.players) {
      const result = node("span", "", "fui-activity-player-result");
      result.append(
        playerName(player),
        node("span", ` · ${score(event, player.score)}`),
      );
      players.append(result);
    }
    row.append(players);
    list.append(row);
  }
  return list;
}
export function eventHeader(
  { node, labelGame }: ActivityControls,
  event: GameActivity,
  {
    name,
    message,
    detail,
  }: { name: HTMLElement; message: HTMLElement; detail: HTMLElement },
) {
  name.textContent = title(event);
  message.textContent = "Result loaded. Standings and linked rounds are below.";
  detail.append(
    node(
      "p",
      `${labelGame(event.gameId)} · ${describe(event)}${typeof event.context.playStyle === "string" ? ` · ${event.context.playStyle}` : ""}`,
    ),
    timeOf(node, event),
    node(
      "p",
      event.proof === "server-replayed"
        ? "Replay-verified result"
        : event.proof === "peer-agreed"
          ? "Peer-confirmed result"
          : "Account-reported result",
      "fui-activity-status",
    ),
  );
}
export function standings(
  ui: ActivityControls,
  event: GameActivity,
  showPlayer: Navigation["showPlayer"],
) {
  const { node } = ui;
  const playerName = playerLabel(ui, showPlayer);
  const table = node("table", "", "fui-activity-standings"),
    head = node("thead"),
    row = node("tr"),
    body = node("tbody");
  for (const text of ["PLAYER", "SCORE", "WINS"]) {
    const th = node("th", text);
    th.scope = "col";
    row.append(th);
  }
  head.append(row);
  for (const player of [...event.players].sort((a, b) => a.place - b.place)) {
    const line = node("tr"),
      name = node("th");
    name.scope = "row";
    name.append(playerName(player));
    if (player.label) name.append(node("small", player.label));
    line.append(
      name,
      node("td", score(event, player.score)),
      node("td", String(player.wins)),
    );
    body.append(line);
  }
  table.append(head, body);
  return table;
}
export function fullStats({ node }: ActivityControls, event: GameActivity) {
  const details = node("details"),
    summary = node("summary", "FULL STATS");
  details.append(summary);
  for (const player of event.players) {
    const list = node("dl");
    for (const [key, value] of Object.entries(player.stats))
      list.append(
        node("dt", key.replace(/([a-z])([A-Z])/g, "$1 $2")),
        node("dd", value.toLocaleString()),
      );
    details.append(node("h4", player.name), list);
  }
  return details;
}
export function groupStatus(group: ActivityGroup) {
  return [
    group.truncated
      ? `Showing the latest ${group.events.length} linked results. Older results are not included.`
      : "",
    group.events.some((item) => item.kind === "match")
      ? ""
      : "Match summary is not available yet.",
  ]
    .filter(Boolean)
    .join(" ");
}
export function linkedResults(
  { node, button }: ActivityControls,
  event: GameActivity,
  group: ActivityGroup,
  openEvent: Navigation["openEvent"],
) {
  const list = node("ol");
  for (const item of [...group.events].sort((a, b) =>
    a.kind !== b.kind
      ? a.kind === "match"
        ? -1
        : 1
      : (a.round ?? 0) - (b.round ?? 0) || a.id.localeCompare(b.id),
  )) {
    const line = node("li"),
      open = button(
        `${item.kind === "match" ? "MATCH" : `ROUND ${item.round}`} · ${title(item)}`,
        () => {
          void openEvent(item.id);
        },
      );
    open.disabled = item.id === event.id;
    line.append(open);
    list.append(line);
  }
  return list;
}
