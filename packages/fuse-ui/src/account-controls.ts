import type {
  AccountScope,
  AccountDialogOptions,
  AccountPart,
  AccountText,
  AccountProfile,
  AccountView,
} from "./account.js";
import { createDialog } from "./dialog.js";
import { el, partClass } from "./dom.js";
const ACCOUNT_CLASSES: Record<AccountPart, string> = {
  button: "fui-account-button",
  heading: "fui-account-name",
  totals: "fui-account-totals",
  list: "fui-account-matches",
  note: "fui-account-note",
  actions: "fui-account-actions",
  rename: "fui-account-username",
  settings: "fui-account-settings",
  muted: "fui-account-muted",
  error: "fui-account-error",
  tabs: "fui-account-tabs",
  scope: "fui-account-scope",
  day: "fui-account-day",
  back: "fui-account-back",
};

const DEFAULT_TEXT: AccountText = {
  title: "PLAYER STATS",
  label: "Account",
  signIn: "SIGN IN",
  signInWith: "SIGN IN WITH GOOGLE",
  signInCanceled: "Sign-in canceled. You can try again.",
  signedOutNote:
    "Sign in to keep a history of every match you finish and your career totals, on any device. Playing never needs an account. Your name, avatar and Elo appear on the public leaderboard after a rated round; your email is never shown.",
  signedOutMatches:
    "Sign in to keep a history of every match you finish, on any device. Playing never needs an account.",
  signedInAs: (name) => `Signed in as ${name}`,
  signedOutTitle: "Sign in to keep your match history",
  leaderboard: "LEADERBOARD",
  rankedLeaderboard: (rank) => `#${rank} · LEADERBOARD`,
  profileButton: (name, rating) =>
    `${name}\n${Math.round(rating).toLocaleString()} ELO`,
  profileTitle: "Your global rank and Elo · Open player stats",
  offline: "MY STATS · OFFLINE",
  offlineTitle: "Could not refresh Elo · Showing the last available rating",
  loading: "Loading your games…",
  empty:
    "No games yet. Finish a match in a room while signed in and it lands here.",
  loadFailed: "Could not load your games.",
  loadingLeaderboard: "Loading leaderboard…",
  leaderboardFailed: "Could not load the leaderboard. Close and try again.",
  statsTab: "STATS",
  matchesTab: "MATCHES",
  leaderboardTab: "LEADERBOARD",
  matchesTitle: "Recent matches, everyone's or your own",
  everyone: "EVERYONE",
  yours: "YOURS",
  everyoneNote: "Recent finished games, newest first.",
  yoursNote: "Every game you finished while signed in, newest first.",
  loadingMatches: "Loading matches…",
  loadingOlder: "Loading older matches…",
  matchesFailed: "Could not load matches.",
  emptyEveryone: "No finished games yet. Start a room and be the first.",
  tryAgain: "TRY AGAIN",
  back: "Matches",
  today: "TODAY",
  yesterday: "YESTERDAY",
  older: "OLDER MATCHES",
  signOut: "SIGN OUT",
  signOutFailed: "Could not sign out. Try again.",
  unreachable: "Could not reach the sign-in service. Close this and try again.",
  settings: "Account settings",
  username: "USERNAME",
  save: "SAVE",
  nameRule: (max) => `1 to ${max} characters`,
  saving: "Saving…",
  saved: "Saved. This is your name in every room.",
  saveFailed: "Could not save. Try again.",
};

export function accountControls<
  Account extends { name: string },
  Profile extends AccountProfile,
  Match extends { id: string; endedAt: number },
  Player,
>(
  options: AccountDialogOptions<Account, Profile, Match, Player>,
  show: (view: AccountView) => void,
) {
  const doc = options.document ?? document;
  const auth = options.auth;
  const text: AccountText = { ...DEFAULT_TEXT, ...options.text };
  const c = (part: AccountPart) =>
    partClass(ACCOUNT_CLASSES, options.classes, part);
  const node = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    content = "",
    className = "",
  ) => el(tag, content, className, doc);
  const plainButton = (content: string, className = "") => {
    const result = node("button", content, className);
    result.type = "button";
    return result;
  };
  const pageSize = options.pageSize ?? 20;
  const matchesButton = plainButton(text.matchesTab, c("button"));
  matchesButton.title = text.matchesTitle;
  const leaderboardButton = plainButton(text.leaderboard, c("button"));
  const button = plainButton(text.signIn, c("button"));
  const { dialog, title, body } = createDialog({
    title: text.title,
    label: text.label,
    ...(options.dialogClasses ? { classes: options.dialogClasses } : {}),
    document: doc,
  });
  // The three sections are the dialog's navigation, so they stand in for its title; its accessible name is unchanged.
  const tabs = node("nav", "", c("tabs"));
  tabs.setAttribute("aria-label", text.label);
  const tabButtons = new Map<AccountView, HTMLButtonElement>();
  for (const [key, label] of [
    ["stats", text.statsTab],
    ["matches", text.matchesTab],
    ["activity", "ACTIVITY"],
    ["leaderboard", text.leaderboardTab],
  ] as const) {
    if (key === "activity" && !options.activityApiUrl) continue;
    const tab = plainButton(label);
    tab.onclick = () => show(key);
    tabButtons.set(key, tab);
    tabs.append(tab);
  }
  title.replaceWith(tabs);
  return {
    doc,
    auth,
    text,
    c,
    node,
    plainButton,
    pageSize,
    matchesButton,
    leaderboardButton,
    button,
    dialog,
    body,
    tabButtons,
  };
}
type Controls = ReturnType<typeof accountControls>;
export function matchScope(
  { node, c, text, plainButton }: Controls,
  readScope: () => AccountScope,
  selectScope: (key: AccountScope) => void,
) {
  const filter = node("div", "", c("scope"));
  filter.setAttribute("role", "group");
  filter.setAttribute("aria-label", text.matchesTitle);
  for (const [key, label] of [
    ["everyone", text.everyone],
    ["mine", text.yours],
  ] as const) {
    const choice = plainButton(label);
    choice.setAttribute("aria-pressed", String(readScope() === key));
    choice.dataset.focus = `scope-${key}`;
    choice.onclick = () => {
      if (readScope() === key) return;
      selectScope(key);
    };
    filter.append(choice);
  }
  const intro = node(
    "p",
    readScope() === "everyone" ? text.everyoneNote : text.yoursNote,
    c("muted"),
  );
  return { filter, intro };
}
export function matchFeedback<Match>(
  { node, c, text, plainButton }: Controls,
  feed: {
    matches: Match[];
    state: "loading" | "failed" | "idle";
    more: boolean;
  },
  readScope: () => AccountScope,
  loadMatches: (which: AccountScope) => Promise<void>,
) {
  const note = node("p", "", c("note"));
  if (feed.state === "loading")
    note.textContent = feed.matches.length
      ? text.loadingOlder
      : text.loadingMatches;
  else if (feed.state === "failed") note.textContent = text.matchesFailed;
  else if (!feed.matches.length && !feed.more)
    note.textContent =
      readScope() === "everyone" ? text.emptyEveryone : text.empty;
  const more = plainButton(
    feed.state === "failed"
      ? text.tryAgain
      : feed.state === "loading"
        ? text.loadingMatches
        : text.older,
  );
  more.dataset.focus = "more";
  // Disabled rather than hidden while loading, so a keyboard user's focus survives the redraw.
  more.disabled = feed.state === "loading";
  // A failure always offers TRY AGAIN, including a first page that never arrived.
  more.hidden =
    feed.state === "loading"
      ? !feed.matches.length
      : feed.state === "idle" && !feed.more;
  more.onclick = () => void loadMatches(readScope());
  return { note, more };
}
export function renameForm(
  { doc, node, c, text }: Controls,
  options: { names: { valid(value: string): boolean; max: number } },
  profile: { username?: string },
  actions: {
    saveUsername(value: string): Promise<boolean>;
    current(): boolean;
    heading: HTMLElement;
  },
) {
  const { heading, saveUsername } = actions;
  const rename = node("form", "", c("rename")),
    label = node("label", text.username),
    name = node("input"),
    save = node("button", text.save),
    saved = node("small");
  name.maxLength = options.names.max + 2;
  name.setAttribute("autocomplete", "nickname");
  name.id = "account-username";
  name.value = profile.username ?? "";
  label.htmlFor = name.id;
  saved.setAttribute("role", "status");
  name.oninput = () => {
    saved.textContent = "";
  };
  rename.onsubmit = async (event) => {
    event.preventDefault();
    const value = name.value.trim();
    if (!options.names.valid(value)) {
      saved.textContent = text.nameRule(options.names.max);
      return;
    }
    save.disabled = true;
    saved.textContent = text.saving;
    try {
      const success = await saveUsername(value);
      saved.textContent = success ? text.saved : text.saveFailed;
      // The cache is this opening's own; one thrown away while the save was in flight must not come back.
      if (success && actions.current()) {
        profile.username = value;
        const portrait = heading.firstElementChild;
        heading.replaceChildren(
          ...(portrait ? [portrait] : []),
          doc.createTextNode(value),
        );
      }
    } catch {
      saved.textContent = text.saveFailed;
    } finally {
      save.disabled = false;
    }
  };
  rename.append(label, name, save, saved);
  return rename;
}
