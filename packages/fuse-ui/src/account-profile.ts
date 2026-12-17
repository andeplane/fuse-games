import type {
  AccountDialogOptions,
  AccountPage,
  AccountProfile,
} from "./account.js";
import { type accountControls, renameForm } from "./account-controls.js";
type Controls = ReturnType<typeof accountControls>;
export function profileStats<
  Account extends { name: string },
  Profile extends AccountProfile,
  Match extends { id: string; endedAt: number },
  Player,
>(
  ui: Controls,
  options: AccountDialogOptions<Account, Profile, Match, Player>,
  cache: { page: AccountPage<Profile, Match>; username?: string },
  actions: {
    account: Account;
    current(): boolean;
    saveUsername(value: string): Promise<boolean>;
    openMatch(entry: Match): void;
  },
) {
  const { body, text, c, node, plainButton, auth } = ui;
  const heading = node(
    "h2",
    cache.username ?? actions.account.name,
    c("heading"),
  );
  if (cache.page.profile?.avatarId)
    heading.prepend(options.avatar(cache.page.profile.avatarId));
  const error = node("p", "", c("error"));
  error.setAttribute("role", "alert");
  const leave = plainButton(text.signOut);
  leave.onclick = async () => {
    leave.disabled = true;
    try {
      await auth.signOut();
    } catch {
      error.textContent = text.signOutFailed;
      leave.disabled = false;
    }
  };
  const rename = renameForm(ui, options, cache, {
    heading,
    current: actions.current,
    saveUsername: actions.saveUsername,
  });
  const settings = node("details", "", c("settings"));
  settings.append(node("summary", text.settings), rename, leave);
  body.replaceChildren(
    heading,
    options.totals(cache.page, { openMatch: actions.openMatch }),
    settings,
    error,
  );
}
export function profileLeaderboard<Player>(
  ui: Controls,
  actions: {
    load(): Promise<{ players: Player[] }>;
    current(): boolean;
    show(players: Player[]): Node;
    retry(): void;
  },
) {
  const { node, c, text, body, plainButton } = ui;
  const message = node("p", text.loadingLeaderboard, c("muted"));
  body.replaceChildren(message);
  void (async () => {
    try {
      const page = await actions.load();
      if (actions.current()) body.replaceChildren(actions.show(page.players));
    } catch {
      if (actions.current()) {
        message.textContent = text.leaderboardFailed;
        const retry = plainButton(text.tryAgain);
        retry.onclick = actions.retry;
        body.append(retry);
      }
    }
  })();
}
