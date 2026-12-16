import type {
  AccountDialogOptions,
  AccountPage,
  AccountProfile,
  AccountScope,
} from "./account.js";
import type { accountControls } from "./account-controls.js";
import { emptyFeed, type Feed } from "./account-matches.js";
interface Changes {
  history(): void;
  matches(): void;
}
/** Loads the account summary and paged match history, discarding stale replies after an account or dialog change. */
export class AccountData<
  Account extends { name: string },
  Profile extends AccountProfile,
  Match extends { id: string; endedAt: number },
  Player,
> {
  constructor(
    private readonly options: AccountDialogOptions<
      Account,
      Profile,
      Match,
      Player
    >,
    private readonly ui: ReturnType<
      typeof accountControls<Account, Profile, Match, Player>
    >,
    private readonly refreshClock: NonNullable<
      AccountDialogOptions<Account, Profile, Match, Player>["refreshClock"]
    >,
    private readonly changes: Changes,
  ) {}
  account: Account | undefined;
  // Read once per opening and kept while the dialog is up, so switching tabs never refetches.
  private session = 0;
  history:
    | {
        page: AccountPage<Profile, Match>;
        username?: string;
        feed: Feed<Match>;
      }
    | "loading"
    | "failed"
    | undefined;
  everyone = emptyFeed<Match>();
  private landingGeneration = 0;
  private lastRefresh = 0;
  private cancelRefresh: (() => void) | undefined;
  // Coalesce round completions and focus changes: no background polling, at most one profile refresh per 15 seconds.
  readonly refresh = () => {
    if (!this.account || this.cancelRefresh !== undefined) return;
    this.cancelRefresh = this.refreshClock.schedule(
      () => {
        this.cancelRefresh = undefined;
        void this.refreshLanding();
      },
      Math.max(1500, 15_000 - (this.refreshClock.now() - this.lastRefresh)),
    );
  };
  async refreshLanding(): Promise<void> {
    const { auth, leaderboardButton, button, text } = this.ui;
    const mine = ++this.landingGeneration;
    if (!this.account) return;
    this.lastRefresh = this.refreshClock.now();
    try {
      const token = await auth.token();
      if (!token) return;
      const response = await this.options.fetch(this.options.profileUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("profile");
      const { profile } = (await response.json()) as { profile?: Profile };
      if (mine !== this.landingGeneration || !this.account) return;
      leaderboardButton.textContent = profile?.rank
        ? text.rankedLeaderboard(profile.rank)
        : text.leaderboard;
      const nickname =
        [profile?.username, profile?.name, this.options.localName()].find(
          (name) => this.options.names.valid(name),
        ) ?? this.account.name;
      button.textContent = text.profileButton(
        nickname,
        this.options.rating(profile),
      );
      button.title = text.profileTitle;
    } catch {
      if (mine === this.landingGeneration && this.account) {
        if (!button.textContent?.includes("ELO"))
          button.textContent = text.offline;
        button.title = text.offlineTitle;
      }
    }
  }
  async saveUsername(username: string): Promise<boolean> {
    const { auth } = this.ui;
    const token = await auth.token();
    if (!token) return false;
    const response = await this.options.fetch(this.options.profileUrl, {
      method: "PUT",
      body: JSON.stringify({ username }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) return false;
    auth.remember(username);
    return true;
  }
  async get<T>(url: string, signedIn: boolean): Promise<T> {
    const { auth } = this.ui;
    const token = await auth.token();
    if (signedIn && !token) throw new Error("signed out");
    const response = await this.options.fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as T;
  }
  /** Forget everything read so far: the dialog reopened or the account changed, and a reply still in flight is stale. */
  reset() {
    this.session++;
    this.history = undefined;
    this.everyone = emptyFeed<Match>();
  }
  /** Appends a page, dropping anything already listed: two games can end in the same millisecond at a page boundary. */
  private extend(feed: Feed<Match>, page: readonly Match[]) {
    const { pageSize } = this.ui;
    const known = new Set(feed.matches.map((entry) => entry.id));
    feed.matches.push(...page.filter((entry) => !known.has(entry.id)));
    feed.more = page.length >= pageSize;
  }
  /** The signed-in history's first page: profile, totals and the newest of the player's own games. */
  async loadHistory(): Promise<void> {
    const { auth } = this.ui;
    const mine = this.session;
    this.history = "loading";
    try {
      const page = await this.get<AccountPage<Profile, Match>>(
        this.options.historyUrl(),
        true,
      );
      if (mine !== this.session) return;
      // An account without a username takes the name this browser already plays under, else the first word of the
      // full name: the player should have one from the first room on, and the STATS tab changes it.
      let username = page.profile?.username;
      if (!username) {
        const stored = this.options.localName()?.trim(),
          first = this.options.names.valid(stored)
            ? stored
            : this.options.names.suggest(this.account?.name ?? "");
        if (first && (await this.saveUsername(first))) username = first;
      }
      if (mine !== this.session) return;
      if (username) auth.remember(username);
      const feed = emptyFeed<Match>();
      this.extend(feed, page.matches);
      this.history = { page, ...(username ? { username } : {}), feed };
      void this.refreshLanding();
    } catch {
      if (mine !== this.session) return;
      this.history = "failed";
    }
    // Only the views that show the player's own games change; redrawing another would refetch or move focus for nothing.
    this.changes.history();
  }
  /** The next page of a list of games: the first when it is empty, else strictly older than its last. */
  async loadMatches(which: AccountScope): Promise<void> {
    const feed =
      which === "everyone"
        ? this.everyone
        : typeof this.history === "object"
          ? this.history.feed
          : undefined;
    if (!feed || feed.state === "loading") return;
    const mine = this.session,
      before =
        which === "everyone" ? feed.cursor : feed.matches.at(-1)?.endedAt;
    feed.state = "loading";
    this.changes.matches();
    try {
      const response =
        which === "everyone"
          ? await this.get<{
              matches: Match[];
              nextBefore?: string | number | null;
            }>(this.options.matchesUrl(before), false)
          : await this.get<AccountPage<Profile, Match>>(
              this.options.historyUrl(feed.matches.at(-1)?.endedAt),
              true,
            );
      if (mine !== this.session) return;
      this.extend(feed, response.matches);
      if (which === "everyone") {
        if ("nextBefore" in response) {
          feed.cursor = response.nextBefore ?? undefined;
          feed.more = response.nextBefore != null;
        } else feed.cursor = response.matches.at(-1)?.endedAt;
      }
      feed.loaded = true;
      feed.state = "idle";
    } catch {
      if (mine !== this.session) return;
      feed.state = "failed";
    }
    this.changes.matches();
  }
  changeAccount(next: Account | undefined) {
    const { button, text, leaderboardButton } = this.ui;
    this.cancelRefresh?.();
    this.cancelRefresh = undefined;
    this.account = next;
    leaderboardButton.textContent = text.leaderboard;
    button.textContent = next ? next.name : text.signIn;
    button.dataset.signedIn = String(Boolean(next));
    button.title = next ? text.signedInAs(next.name) : text.signedOutTitle;
    this.landingGeneration++;
  }
  stopRefresh() {
    this.account = undefined;
    this.cancelRefresh?.();
  }
  invalidateLanding() {
    this.landingGeneration++;
  }
}
