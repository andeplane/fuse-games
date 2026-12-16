import { AccountData } from "./account-data.js";
import { profileStats, profileLeaderboard } from "./account-profile.js";
import { emptyFeed, matchRows, matchDetail } from "./account-matches.js";
export { dayLabel } from "./account-matches.js";
import type { DialogPart } from "./dialog.js";
import type { PartClasses } from "./dom.js";
import {
  accountControls,
  matchScope,
  matchFeedback,
} from "./account-controls.js";
import { createActivityBrowser, createActivitySource } from "./activity.js";

/**
 * What the account panel needs from sign-in. The game supplies it (Firebase, or a fake in a browser test); nothing
 * here downloads an SDK or keeps a credential.
 */
export interface AccountAuth<Account extends { name: string }> {
  /** Called now and on every change; returns a stop function. */
  watch(listener: (account: Account | undefined) => void): () => void;
  /** A bearer token for the service, or nothing when signed out. It only ever goes in a request header. */
  token(): Promise<string | undefined>;
  /** Settles once sign-in can open its popup inside a click. */
  ready(): Promise<void>;
  /** Start loading sign-in before the click that needs it. */
  warm(): void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** Remember the username on this browser. */
  remember(username: string): void;
  /** Why a sign-in failed, for the player. Returns an empty string when canceled. */
  failure(error: unknown): string;
}

/** The profile fields the panel reads; a game's profile has more. */
export interface AccountProfile {
  username?: string;
  name?: string;
  avatarId?: string;
  rank?: number;
}

/** One page of the signed-in player's history. */
export interface AccountPage<Profile extends AccountProfile, Match> {
  profile?: Profile;
  matches: Match[];
}

/** Which section of the dialog is on screen. */
export type AccountView = "stats" | "matches" | "leaderboard" | "activity";
/** Whose recent games the MATCHES tab lists. */
export type AccountScope = "everyone" | "mine";

export type AccountPart =
  | "button"
  | "heading"
  | "totals"
  | "list"
  | "note"
  | "actions"
  | "rename"
  | "settings"
  | "muted"
  | "error"
  | "tabs"
  | "scope"
  | "day"
  | "back";

/** The panel's words. Defaults are neutral; a game names its players and its title. */
export interface AccountText {
  title: string;
  label: string;
  signIn: string;
  signInWith: string;
  signInCanceled: string;
  signedOutNote: string;
  /** The MATCHES tab's note for a signed-out viewer who asked for their own games. */
  signedOutMatches: string;
  signedInAs(name: string): string;
  signedOutTitle: string;
  leaderboard: string;
  rankedLeaderboard(rank: number): string;
  profileButton(name: string, rating: number): string;
  profileTitle: string;
  offline: string;
  offlineTitle: string;
  loading: string;
  empty: string;
  loadFailed: string;
  loadingLeaderboard: string;
  leaderboardFailed: string;
  /** Tab labels, and the MATCHES button's title on the page's top bar. */
  statsTab: string;
  matchesTab: string;
  leaderboardTab: string;
  matchesTitle: string;
  everyone: string;
  yours: string;
  everyoneNote: string;
  yoursNote: string;
  loadingMatches: string;
  loadingOlder: string;
  matchesFailed: string;
  emptyEveryone: string;
  tryAgain: string;
  back: string;
  today: string;
  yesterday: string;
  older: string;
  signOut: string;
  signOutFailed: string;
  unreachable: string;
  settings: string;
  username: string;
  save: string;
  nameRule(max: number): string;
  saving: string;
  saved: string;
  saveFailed: string;
}

/** What a row renderer is given besides its entry. */
export interface AccountMatchContext {
  /** The clock the list is grouped against, so a row's own words agree with its day heading. */
  now: number;
  /** TODAY, YESTERDAY or the date, as the heading above the row reads. */
  day: string;
  /** Show this match's full results inside the dialog. */
  open(): void;
}

export interface AccountDialogOptions<
  Account extends { name: string },
  Profile extends AccountProfile,
  Match extends { id: string; endedAt: number },
  Player,
> {
  auth: AccountAuth<Account>;
  fetch: typeof fetch;
  /** GET the signed-in player's history; `before` pages backwards from an `endedAt`. */
  historyUrl(before?: number): string;
  /** GET everyone's recent games; `before` pages backwards from a listed `endedAt`. */
  matchesUrl(before?: string | number): string;
  /** GET the profile, PUT `{ username }`. */
  profileUrl: string;
  /** GET `{ players }`. */
  leaderboardUrl: string;
  /** Shared, cross-game round and match history. Old match recaps remain available independently. */
  activityApiUrl?: string;
  /** The name this browser already plays under, the natural first username. */
  localName(): string | null;
  track(event: string): void;
  /** The account's username rule. */
  names: {
    valid(name: string | null | undefined): boolean;
    /** A username from a full (e.g. Google) name, or nothing. */
    suggest(fullName: string): string | undefined;
    max: number;
  };
  /** The profile's rating value for the header button (a new player's default when the profile has none). */
  rating(profile: Profile | undefined): number;
  /** Career totals for a history page's profile; `openMatch` opens one of its matches in the MATCHES tab. */
  totals(
    page: AccountPage<Profile, Match>,
    handlers: { openMatch(entry: Match): void },
  ): Node;
  /** One row of the recent-games list. */
  match(entry: Match, context: AccountMatchContext): Node;
  /** An opened match: its full results, as the post-match report shows them. */
  matchDetail(entry: Match, context: { now: number; day: string }): Node;
  leaderboard(
    players: Player[],
    handlers: { openPlayer(publicId: string, name: string): void },
  ): Node;
  /** The avatar beside the username. */
  avatar(id: string): HTMLElement;
  /** A full page; fewer means the list ended. Default 20. */
  pageSize?: number;
  refreshClock?: {
    now(): number;
    schedule(callback: () => void, delayMs: number): () => void;
  };
  text?: Partial<AccountText>;
  classes?: PartClasses<AccountPart>;
  dialogClasses?: PartClasses<DialogPart>;
  document?: Document;
}

export interface AccountDialog {
  /** The header button: SIGN IN, or the player's name and rating. */
  button: HTMLButtonElement;
  /** Opens the dialog on its MATCHES tab. */
  matchesButton: HTMLButtonElement;
  leaderboardButton: HTMLButtonElement;
  dialog: HTMLDialogElement;
  /** Refresh the header's rating soon (coalesced: at most one profile request per 15 seconds). */
  refresh(): void;
  openPlayer(publicId: string, name: string): void;
  dispose(): void;
}

/**
 * The account, matches and leaderboard buttons and their dialog: sign in and career totals, recent games (everyone's
 * or the player's own, grouped by day, each opening into its full results) and the global leaderboard, one tab each.
 * Everything a server or another player supplied is written as text or through the game's renderers, never as markup.
 * Every fetch shows a loading line and a failed one says so and offers to try again; a page is read once per opening
 * and kept while the dialog is up, so switching tabs or redrawing a list never refetches.
 */
export function createAccountDialog<
  Account extends { name: string },
  Profile extends AccountProfile,
  Match extends { id: string; endedAt: number },
  Player,
>(
  options: AccountDialogOptions<Account, Profile, Match, Player>,
): AccountDialog {
  return new AccountSession(options).mount();
}
class AccountSession<
  Account extends { name: string },
  Profile extends AccountProfile,
  Match extends { id: string; endedAt: number },
  Player,
> {
  private readonly ui: ReturnType<
    typeof accountControls<Account, Profile, Match, Player>
  >;
  private readonly activity:
    ReturnType<typeof createActivityBrowser> | undefined;
  private readonly refreshClock;
  private readonly data: AccountData<Account, Profile, Match, Player>;
  private generation = 0;
  private signInAttempt = 0;
  private signInControls:
    | { button: HTMLButtonElement; error: HTMLElement; ready: boolean }
    | undefined;
  private cancelSignInWait: (() => void) | undefined;
  private view: AccountView = "stats";
  private scope: AccountScope = "everyone";
  private opened: Match | undefined;
  private listScroll = 0;
  constructor(
    private readonly options: AccountDialogOptions<
      Account,
      Profile,
      Match,
      Player
    >,
  ) {
    this.ui = accountControls(options, (key) => this.show(key));
    const { doc, auth } = this.ui;
    this.activity = options.activityApiUrl
      ? createActivityBrowser({
          document: doc,
          source: createActivitySource({
            apiUrl: (path) =>
              `${options.activityApiUrl}${path.slice("/api/activity".length)}`,
            fetch: options.fetch,
            token: () => auth.token(),
          }),
          signedIn: () => Boolean(this.data?.account),
          signIn: () => this.show("stats"),
        })
      : undefined;
    this.refreshClock = options.refreshClock ?? {
      now: Date.now,
      schedule: (callback: () => void, delayMs: number) => {
        const timer = setTimeout(callback, delayMs);
        return () => clearTimeout(timer);
      },
    };
    this.data = new AccountData(options, this.ui, this.refreshClock, {
      history: () => {
        if (this.historyVisible()) this.render();
      },
      matches: () => this.redrawList(),
    });
  }
  private reset() {
    this.data.reset();
    this.opened = undefined;
    this.listScroll = 0;
  }
  private historyVisible() {
    const { dialog } = this.ui;
    return (
      dialog.open &&
      (this.view === "stats" ||
        (this.view === "matches" && this.scope === "mine" && !this.opened))
    );
  }
  /** Redraws an open list in place, where it was scrolled. */
  private redrawList() {
    const { body, dialog } = this.ui;
    if (!dialog.open || this.view !== "matches" || this.opened) return;
    const top = body.scrollTop;
    this.render();
    body.scrollTop = top;
  }
  private focusPart(key: string) {
    const { body } = this.ui;
    body
      .querySelector<HTMLElement>(`[data-focus="${this.cssEscape(key)}"]`)
      ?.focus({ preventScroll: true });
  }
  /** `CSS.escape` where the document has it; a match id is hexadecimal, so a plain quote is enough elsewhere. */
  private readonly cssEscape = (value: string): string =>
    typeof CSS === "object" && typeof CSS.escape === "function"
      ? CSS.escape(value)
      : value.replace(/["\\]/g, "\\$&");
  private show(next: AccountView, entry?: Match) {
    const { body } = this.ui;
    // A match opened from the list returns to where the list was; one opened from elsewhere returns to its top.
    if (next === "matches" && entry)
      this.listScroll =
        this.view === "matches" && !this.opened ? body.scrollTop : 0;
    const back =
      next === "matches" && !entry && this.view === "matches"
        ? this.opened
        : undefined;
    this.view = next;
    this.opened = entry;
    this.render();
    body.scrollTop = back ? this.listScroll : 0;
    if (back) this.focusPart(`match-${back.id}`);
    if (next === "activity") this.activity?.open();
  }
  private signInPrompt(message: string): HTMLElement[] {
    const { node, c, plainButton, auth, text } = this.ui;
    const error = node("p", "", c("error")),
      enter = plainButton(text.signInWith);
    const controls = { button: enter, error, ready: false };
    this.signInControls = controls;
    error.setAttribute("role", "alert");
    enter.onclick = async () => {
      if (enter.disabled) return;
      const attempt = ++this.signInAttempt;
      error.textContent = "";
      enter.disabled = true;
      const allowRetry = () => {
        this.cancelSignInWait?.();
        this.cancelSignInWait = undefined;
        if (this.signInControls?.ready)
          this.signInControls.button.disabled = false;
      };
      // Give the SDK time to open and check the popup. It can miss a close, so it cannot hold the button indefinitely.
      this.cancelSignInWait = this.refreshClock.schedule(allowRetry, 15_000);
      try {
        await auth.signIn();
        if (attempt === this.signInAttempt) this.options.track("Signed In");
      } catch (failure) {
        if (attempt === this.signInAttempt && this.signInControls)
          this.signInControls.error.textContent =
            auth.failure(failure) || text.signInCanceled;
      } finally {
        if (attempt === this.signInAttempt) allowRetry();
      }
    };
    // Held until sign-in is loaded: a tap that had to wait for the download would find its popup blocked, notably in Safari.
    const mine = this.generation;
    enter.disabled = true;
    auth.ready().then(
      () => {
        if (mine === this.generation) {
          controls.ready = true;
          enter.disabled = this.cancelSignInWait !== undefined;
        }
      },
      () => {
        if (mine === this.generation) error.textContent = text.unreachable;
      },
    );
    return [node("p", message, c("note")), enter, error];
  }
  /** Loading, failed or signed out: what stands in for the signed-in history. Undefined once it is ready. */
  private historyPending(signedOut: string) {
    const { node, c, plainButton, text } = this.ui;
    if (!this.data.account) return this.signInPrompt(signedOut);
    if (typeof this.data.history === "object") return undefined;
    if (this.data.history === undefined) void this.data.loadHistory();
    if (this.data.history !== "failed")
      return [node("p", text.loading, c("note"))];
    const retry = plainButton(text.tryAgain);
    retry.dataset.focus = "retry";
    retry.onclick = () => {
      this.data.history = undefined;
      this.render();
    };
    return [node("p", text.loadFailed, c("note")), retry];
  }
  private renderStats() {
    const { body, text } = this.ui;
    const pending = this.historyPending(text.signedOutNote);
    if (
      pending ||
      typeof this.data.history !== "object" ||
      !this.data.account
    ) {
      body.replaceChildren(...(pending ?? []));
      return;
    }
    const cache = this.data.history;
    profileStats(this.ui, this.options, cache, {
      account: this.data.account,
      current: () => this.data.history === cache,
      saveUsername: (value) => this.data.saveUsername(value),
      openMatch: (entry) => {
        this.scope = "mine";
        this.show("matches", entry);
      },
    });
  }
  private renderMatches() {
    const { body, text } = this.ui;
    const { filter, intro } = matchScope(
      this.ui,
      () => this.scope,
      (key) => {
        this.scope = key;
        this.show("matches");
      },
    );
    if (this.scope === "mine") {
      const pending = this.historyPending(text.signedOutMatches);
      if (pending) {
        body.replaceChildren(filter, ...pending);
        return;
      }
    }
    const feed =
      this.scope === "everyone"
        ? this.data.everyone
        : typeof this.data.history === "object"
          ? this.data.history.feed
          : emptyFeed<Match>();
    // Only a feed never read yet loads by itself; an empty first page sets `more` false, so it is not asked again.
    if (
      this.scope === "everyone" &&
      !feed.loaded &&
      feed.state === "idle" &&
      feed.more
    )
      void this.data.loadMatches("everyone");
    const list = matchRows(
      this.ui,
      feed,
      this.refreshClock.now(),
      (entry, context) => this.options.match(entry, context),
      (entry) => this.show("matches", entry),
    );
    const { note, more } = matchFeedback(
      this.ui,
      feed,
      () => this.scope,
      (which) => this.data.loadMatches(which),
    );
    body.replaceChildren(filter, intro, list, note, more);
  }
  private renderMatch(entry: Match) {
    matchDetail(this.ui, entry, {
      now: () => this.refreshClock.now(),
      back: () => this.show("matches"),
      detail: (entry, context) => this.options.matchDetail(entry, context),
    });
  }
  private renderLeaderboard() {
    const { openPlayer } = this;
    const mine = this.generation;
    profileLeaderboard(this.ui, {
      load: () =>
        this.data.get<{ players: Player[] }>(
          this.options.leaderboardUrl,
          false,
        ),
      current: () => mine === this.generation,
      show: (players) => this.options.leaderboard(players, { openPlayer }),
      retry: () => this.renderLeaderboard(),
    });
  }
  private render() {
    const { body, doc, tabButtons } = this.ui;
    this.generation++;
    this.signInControls = undefined;
    // A redraw replaces the focused control; the same control in the new view takes the focus back.
    const active = doc.activeElement as HTMLElement | null;
    const focused =
      active && body.contains(active) ? active.dataset?.focus : undefined;
    for (const [key, tab] of tabButtons)
      if (key === this.view) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    body.dataset.view = this.opened ? "match" : this.view;
    if (this.view === "activity" && this.activity)
      body.replaceChildren(this.activity.element);
    else if (this.view === "leaderboard") this.renderLeaderboard();
    else if (this.view === "stats") this.renderStats();
    else if (this.opened) this.renderMatch(this.opened);
    else this.renderMatches();
    if (focused) this.focusPart(focused);
  }
  private open(next: AccountView) {
    const { dialog } = this.ui;
    this.reset();
    this.view = next;
    this.scope = "everyone";
    this.render();
    dialog.showModal();
    if (next === "activity") this.activity?.open(true);
  }
  private readonly openPlayer = (publicId: string, name: string) => {
    const { body, dialog } = this.ui;
    if (!this.activity) return;
    this.view = "activity";
    this.opened = undefined;
    this.render();
    body.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
    this.activity.openPlayer(publicId, name);
  };
  private accountChanged(next: Account | undefined) {
    const { dialog } = this.ui;
    this.data.changeAccount(next);
    this.reset();
    if (next) void this.data.refreshLanding();
    if (dialog.open) this.render();
    this.activity?.refresh();
  }
  private bindControls() {
    const { button, auth, matchesButton, leaderboardButton, dialog } = this.ui;
    // Sign-in loads when the pointer arrives, so its popup can open inside the click that asks for it.
    button.addEventListener("pointerenter", auth.warm, { once: true });
    button.addEventListener("focus", auth.warm, { once: true });
    button.onclick = () => {
      auth.warm();
      this.open("stats");
    };
    matchesButton.onclick = () =>
      this.open(this.activity ? "activity" : "matches");
    leaderboardButton.onclick = () => this.open("leaderboard");
    dialog.addEventListener("close", () => {
      this.generation++;
      this.signInControls = undefined;
    });
  }
  private dispose(stop: () => void) {
    this.data.stopRefresh();
    this.cancelSignInWait?.();
    this.cancelSignInWait = undefined;
    this.signInControls = undefined;
    this.signInAttempt++;
    this.generation++;
    this.data.invalidateLanding();
    this.reset();
    stop();
    this.activity?.dispose();
  }
  mount(): AccountDialog {
    const { auth, button, leaderboardButton, matchesButton, dialog } = this.ui;
    const { openPlayer } = this;
    const { refresh } = this.data;
    const stop = auth.watch((next) => this.accountChanged(next));
    this.bindControls();
    return {
      button,
      matchesButton,
      leaderboardButton,
      dialog,
      refresh,
      openPlayer,
      dispose: () => this.dispose(stop),
    };
  }
}
