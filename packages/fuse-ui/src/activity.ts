import {
  activityRows,
  eventHeader,
  standings,
  fullStats,
  groupStatus,
  linkedResults,
} from "./activity-entries.js";
import type {
  ActivitySource,
  ActivityQuery,
  ActivityPage,
  ActivityGroup,
  GameActivity,
} from "fuse-platform/activity-api";
import {
  activityPage,
  detailHeader,
  overviewHeader,
  updateGames,
  type Audience,
} from "./activity-page.js";

function activitySearch(query: ActivityQuery) {
  const params = new URLSearchParams();
  if (query.gameId) params.set("gameId", query.gameId);
  if (query.player) params.set("player", query.player);
  if (query.mine) params.set("scope", "mine");
  if (query.mode) params.set("mode", query.mode);
  if (query.kind) params.set("kind", query.kind);
  if (query.before)
    params.set("before", `${query.before.at}:${query.before.id}`);
  return params;
}
export function createActivitySource(options: {
  apiUrl(path: string): string;
  fetch: typeof fetch;
  token(): Promise<string | undefined>;
}): ActivitySource {
  const read = async (path: string) => {
    const token = await options.token();
    const response = await options.fetch(
      options.apiUrl(`/api/activity${path}`),
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(15_000),
      },
    );
    const body = await response.json();
    if (!response.ok)
      throw new Error(
        typeof body?.error === "string"
          ? body.error
          : "Could not load activity",
      );
    return body;
  };
  return {
    async list(query) {
      const params = activitySearch(query);
      const body = await read(`?${params}`);
      if (!Array.isArray(body.events))
        throw new Error("Invalid activity response");
      return body as ActivityPage;
    },
    async event(id) {
      const body = await read(`/${encodeURIComponent(id)}`);
      if (!body.event) throw new Error("Activity unavailable");
      return body.event as GameActivity;
    },
    async group(id) {
      const body = await read(`/groups/${encodeURIComponent(id)}`);
      if (
        !Array.isArray(body.events) ||
        (body.truncated !== undefined && typeof body.truncated !== "boolean")
      )
        throw new Error("Match rounds unavailable");
      return body as ActivityGroup;
    },
  };
}

export interface ActivityBrowserOptions {
  source: ActivitySource;
  document?: Document;
  signedIn(): boolean;
  signIn(): void;
  gameName?(id: string): string;
}
class ActivitySession {
  private readonly ui: ReturnType<typeof activityPage>;
  private who: Audience = "everyone";
  private generation = 0;
  private disposed = false;
  private opened = false;
  private loading = false;
  private retryOlder = false;
  private page: ActivityPage = { events: [] };
  private returnFocus: HTMLElement | undefined;
  constructor(private readonly options: ActivityBrowserOptions) {
    this.ui = activityPage(options, {
      load: this.load,
      retry: () => void this.load(this.retryOlder),
      setAudience: (who) => {
        this.who = who;
      },
    });
  }
  private query(): ActivityQuery {
    const { game, kind, mode } = this.ui;
    const { who } = this;
    return {
      ...(game.value ? { gameId: game.value } : {}),
      ...(kind.value ? { kind: kind.value as ActivityQuery["kind"] } : {}),
      ...(mode.value ? { mode: mode.value as ActivityQuery["mode"] } : {}),
      ...(who === "mine"
        ? { mine: true }
        : typeof who === "object"
          ? { player: who.id }
          : {}),
    };
  }
  private readonly showPlayer = (id: string, name: string) => {
    const { game, kind, mode, detail, overview, heading } = this.ui;
    this.who = { id, name };
    game.value = "";
    // Some games report only matches; a player's default feed must include those too.
    kind.value = "";
    mode.value = "";
    this.opened = true;
    detail.hidden = true;
    overview.hidden = false;
    void this.load();
    heading.focus?.();
  };
  private readonly goBack = () => {
    const { detail, overview } = this.ui;
    this.generation++;
    detail.hidden = true;
    overview.hidden = false;
    this.returnFocus?.focus();
  };
  private current(own: number) {
    return !this.disposed && this.generation === own;
  }
  private showDetail(source?: HTMLElement) {
    const { more, status, heading, overview, detail } = this.ui;
    if (this.loading) {
      more.disabled = false;
      status.textContent = this.page.events.length
        ? "Newest first. Select a result for its details, or a player for their activity."
        : "No recorded activity for these filters. Older full games are available under Matches.";
    }
    this.loading = false;
    this.returnFocus =
      source ?? (detail.hidden ? heading : (this.returnFocus ?? heading));
    overview.hidden = true;
    detail.hidden = false;
    return detailHeader(this.ui, this.goBack);
  }
  private readonly openEvent = async (id: string, source?: HTMLElement) => {
    const { options, openEvent } = this;
    const { detail, button } = this.ui;
    if (this.disposed) return;
    const own = ++this.generation;
    const { name, message } = this.showDetail(source);
    try {
      const event = await options.source.event(id);
      if (!this.current(own)) return;
      eventHeader(this.ui, event, { name, message, detail });
      detail.append(standings(this.ui, event, this.showPlayer));
      detail.append(fullStats(this.ui, event));
      this.loadRelated(event, own);
    } catch (error) {
      if (this.current(own)) {
        name.textContent = "RESULT UNAVAILABLE";
        message.textContent =
          error instanceof Error ? error.message : "Could not load result.";
        detail.append(
          button("TRY AGAIN", () => {
            void openEvent(id, source);
          }),
        );
      }
    }
  };
  private loadRelated(event: GameActivity, own: number) {
    const { detail, node, button } = this.ui;
    const { options } = this;
    const related = node("section"),
      relatedStatus = node("p", "Loading linked rounds…"),
      relatedHeading = node("h4", "MATCH AND ROUNDS");
    relatedStatus.setAttribute("role", "status");
    related.append(relatedHeading, relatedStatus);
    detail.append(related);
    const loadGroup = async () => {
      try {
        const group = await options.source.group(event.groupId);
        if (!this.current(own)) return;
        relatedStatus.textContent = groupStatus(group);
        related.append(linkedResults(this.ui, event, group, this.openEvent));
      } catch {
        if (this.current(own)) {
          relatedStatus.textContent = "Could not load linked rounds.";
          related.append(
            button("RETRY ROUNDS", () => {
              related.replaceChildren(relatedHeading, relatedStatus);
              void loadGroup();
            }),
          );
        }
      }
    };
    void loadGroup();
  }
  private draw() {
    const { results, more } = this.ui;
    const { page, showPlayer, openEvent } = this;
    const list = activityRows(this.ui, { openEvent, showPlayer }, page.events);
    results.replaceChildren(list);
    more.hidden = !page.next;
  }
  private begin(older: boolean) {
    const { options } = this;
    const { enter, more, status, results } = this.ui;
    this.loading = true;
    overviewHeader(this.ui, this.who);
    if (this.who === "mine" && !options.signedIn()) {
      this.loading = false;
      status.textContent = "Sign in to see your activity.";
      results.replaceChildren();
      more.hidden = true;
      enter.hidden = false;
      return false;
    }
    status.textContent = older
      ? "Loading older activity…"
      : "Loading activity…";
    if (!older) {
      this.page = { events: [] };
      results.replaceChildren();
      more.hidden = true;
    }
    return true;
  }
  private applyPage(next: ActivityPage, older: boolean) {
    const { status } = this.ui;
    updateGames(this.ui, next);
    this.page = {
      ...next,
      events: older ? [...this.page.events, ...next.events] : next.events,
    };
    status.textContent = this.page.events.length
      ? "Newest first. Select a result for its details, or a player for their activity."
      : "No recorded activity for these filters. Older full games are available under Matches.";
    this.draw();
  }
  private readonly load = async (older = false) => {
    const { options } = this;
    const { status, retry, more } = this.ui;
    if (this.disposed) return;
    const own = ++this.generation;
    if (!this.begin(older)) return;
    try {
      const next = await options.source.list({
        ...this.query(),
        ...(older && this.page.next ? { before: this.page.next } : {}),
      });
      if (!this.current(own)) return;
      this.applyPage(next, older);
    } catch (error) {
      if (this.current(own)) {
        status.textContent =
          error instanceof Error ? error.message : "Could not load activity.";
        this.retryOlder = older;
        retry.hidden = false;
      }
    } finally {
      if (own === this.generation) {
        this.loading = false;
        more.disabled = false;
      }
    }
  };
  api() {
    const session = this;
    const { showPlayer, load } = this;
    const { element } = this.ui;
    return {
      element,
      open(force = false) {
        if (!session.opened || force) {
          session.opened = true;
          void load();
        }
      },
      openPlayer: showPlayer,
      refresh() {
        if (session.opened) void load();
      },
      dispose() {
        session.disposed = true;
        session.generation++;
        element.remove();
      },
    };
  }
}
/** One browser for every game's public, own and player activity; fetches only on explicit navigation. */
export function createActivityBrowser(options: ActivityBrowserOptions) {
  return new ActivitySession(options).api();
}
