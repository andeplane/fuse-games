import { el } from "./dom.js";
import type { ActivityBrowserOptions } from "./activity.js";
export type Audience = "everyone" | "mine" | { id: string; name: string };
export function activityPage(
  options: ActivityBrowserOptions,
  actions: {
    load(older?: boolean): Promise<void>;
    retry(): void;
    setAudience(who: Audience): void;
  },
) {
  const { load } = actions;
  const doc = options.document ?? document;
  const node = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text = "",
    className = "",
  ) => el(tag, text, className, doc);
  const button = (text: string, action: () => void, className = "") => {
    const result = node("button", text, `fui-button ${className}`);
    result.type = "button";
    result.onclick = action;
    return result;
  };
  const labelGame =
    options.gameName ?? ((id) => id.replaceAll("-", " ").toUpperCase());
  const element = node("section", "", "fui-activity");
  element.setAttribute("aria-label", "Gameplay activity");
  const scope = node("div", "", "fui-activity-scope");
  const heading = node("h3", "RECENT ACTIVITY");
  heading.tabIndex = -1;
  const filters = node("div", "", "fui-activity-filters");
  const select = (label: string, values: readonly [string, string][]) => {
    const wrap = node("label", "", "fui-activity-filter"),
      input = node("select");
    input.setAttribute("aria-label", label);
    wrap.append(node("span", label), input);
    for (const [value, text] of values) {
      const option = node("option", text);
      option.value = value;
      input.append(option);
    }
    input.onchange = () => {
      void load();
    };
    filters.append(wrap);
    return input;
  };
  const game = select("Game", [["", "All games"]]);
  const kind = select("Show", [
    ["match", "Matches"],
    ["round", "Rounds"],
    ["", "All activity"],
  ]);
  const mode = select("Players", [
    ["", "Solo and multiplayer"],
    ["solo", "Solo"],
    ["multiplayer", "Multiplayer"],
  ]);
  const status = node("p", "", "fui-activity-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const results = node("div", "", "fui-activity-results");
  const retry = button("TRY AGAIN", () => {
    actions.retry();
  });
  retry.hidden = true;
  const enter = button("SIGN IN", options.signIn);
  enter.hidden = true;
  const more = button("OLDER ACTIVITY", () => {
    void load(true);
  });
  more.hidden = true;
  const overview = node("div");
  overview.append(scope, heading, filters, status, retry, enter, results, more);
  const detail = node("section", "", "fui-activity-detail");
  detail.hidden = true;
  element.append(overview, detail);
  const everyone = button("EVERYONE", () => {
    actions.setAudience("everyone");
    void load();
  });
  const yours = button("YOURS", () => {
    actions.setAudience("mine");
    void load();
  });
  scope.append(everyone, yours);
  return {
    node,
    button,
    labelGame,
    element,
    heading,
    game,
    kind,
    mode,
    enter,
    status,
    retry,
    results,
    more,
    overview,
    detail,
    everyone,
    yours,
  };
}
type Page = ReturnType<typeof activityPage>;
export function detailHeader(
  { node, button, detail }: Page,
  goBack: () => void,
) {
  const back = button("BACK TO ACTIVITY", goBack),
    name = node("h3", "Loading result…"),
    message = node("p", "Loading result…");
  name.tabIndex = -1;
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  detail.replaceChildren(back, name, message);
  name.focus?.();
  return { name, message };
}
export function overviewHeader(
  { retry, enter, more, detail, overview, everyone, yours, heading }: Page,
  who: Audience,
) {
  retry.hidden = enter.hidden = true;
  more.disabled = true;
  detail.hidden = true;
  overview.hidden = false;
  everyone.setAttribute("aria-pressed", String(who === "everyone"));
  yours.setAttribute("aria-pressed", String(who === "mine"));
  heading.textContent =
    typeof who === "object"
      ? `${who.name} · RECENT ACTIVITY`
      : who === "mine"
        ? "YOUR RECENT ACTIVITY"
        : "RECENT ACTIVITY";
}
type ActivityPageData = Awaited<
  ReturnType<ActivityBrowserOptions["source"]["list"]>
>;
export function updateGames(
  { game, node, labelGame }: Page,
  next: ActivityPageData,
) {
  if (next.games) {
    const selected = game.value;
    game.replaceChildren();
    for (const [value, label] of [
      ["", "All games"],
      ...next.games.map((id) => [id, labelGame(id)]),
    ]) {
      const option = node("option", label!);
      option.value = value!;
      game.append(option);
    }
    game.value = selected;
  }
}
