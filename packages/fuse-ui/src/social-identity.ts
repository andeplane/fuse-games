import type { GameSocialOptions, PanelOptions } from "./social.js";
import type { SafeStorage } from "./safe-storage.js";
import { validAccountName } from "./account-name.js";
import * as account from "./browser-account.js";
export function usernameSession(
  options: GameSocialOptions,
  storage: SafeStorage,
  refresh: () => void,
) {
  let username: string | undefined;
  let nameRevision = 0;
  const baseAuth = options.auth ?? {
    watch: account.watchAccount,
    token: account.identityToken,
    ready: account.accountReady,
    warm: account.warmAccount,
    signIn: account.signIn,
    signOut: account.signOut,
    remember: account.rememberUsername,
    failure: account.signInFailure,
  };
  const auth = {
    ...baseAuth,
    remember(name: string) {
      nameRevision++;
      username = name;
      baseAuth.remember(name);
      refresh();
    },
  };
  const localName = () =>
    username ??
    account.accountUsername() ??
    storage.getItem(`${options.gameId}-player-name`);
  return {
    auth,
    localName,
    get nameRevision() {
      return nameRevision;
    },
    set username(value: string | undefined) {
      username = value;
    },
  };
}
export function watchName(
  { options, endpoints, auth }: PanelOptions,
  gamePath: string,
  session: ReturnType<typeof usernameSession>,
  friends: { refresh(): void },
) {
  let disposed = false,
    generation = 0,
    signedIn = false;
  const stopAuth = auth.watch((value) => {
    signedIn = value !== undefined;
    const mine = ++generation;
    const revision = session.nameRevision;
    session.username = undefined;
    if (!value) return;
    void auth
      .token()
      .then(async (token) => {
        if (!token) return;
        const response = await options.fetch(
          endpoints.apiUrl(`${gamePath}/me`),
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const body: unknown = response.ok ? await response.json() : undefined;
        const name = (body as { profile?: { username?: unknown } } | undefined)
          ?.profile?.username;
        if (
          !disposed &&
          mine === generation &&
          revision === session.nameRevision &&
          validAccountName(name)
        ) {
          session.username = name;
          auth.remember(name);
          friends.refresh();
        }
      })
      .catch(() => undefined);
  });
  return {
    isSignedIn: () => signedIn,
    stop() {
      if (disposed) return false;
      disposed = true;
      generation++;
      stopAuth();
      return true;
    },
  };
}
