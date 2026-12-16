import * as browserAccount from "fuse-ui/browser-account";
import type {
  FriendsClient,
  FriendsClientDependencies,
  FriendsState,
} from "fuse-ui/friends-client";
import { createFriendsClient } from "fuse-ui/friends-client";

import type {
  AccountStatus,
  Buddy,
  PlayerCard,
  PresenceService,
  PresenceSnapshot,
} from "./presenceService";
import { EMPTY_SNAPSHOT, isPublicId, SnapshotStore } from "./presenceService";

/**
 * The live service: fuse-ui's polling friends client over the browser's Google sign-in, both injected so a test
 * drives them. The desktop reports no name or avatar (it has none; the service keeps what a game last said) and
 * never a room: a game window reports its own room from inside its iframe. Passive polls keep the room claim
 * intact while the buddy list remains live. Suspension is reserved for switching away to demo mode.
 */
export type FriendsView = NonNullable<FriendsState["view"]>;

/** The sign-in surface, as `fuse-ui/browser-account` provides it. */
export interface BrowserAccountAuth {
  watch(listener: (account: { name: string } | undefined) => void): () => void;
  token(): Promise<string | undefined>;
  ready(): Promise<void>;
  warm(): void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  failure(error: unknown): string;
  /** Whether this browser signed in before (restoring is then under way). */
  remembers(): boolean;
}

export const browserAccountAuth: BrowserAccountAuth = {
  watch: browserAccount.watchAccount,
  token: browserAccount.identityToken,
  ready: browserAccount.accountReady,
  warm: browserAccount.warmAccount,
  signIn: browserAccount.signIn,
  signOut: browserAccount.signOut,
  failure: browserAccount.signInFailure,
  remembers: browserAccount.remembersSignIn,
};

export type RealPresenceOptions = {
  fetch: typeof fetch;
  /** `/api/...` to its absolute URL on the room service. */
  apiUrl: (path: string) => string;
  auth?: BrowserAccountAuth;
  clock?: FriendsClientDependencies["clock"];
  pollMs?: number;
  /** Tests hand in a fake client; default fuse-ui's. */
  createClient?: (dependencies: FriendsClientDependencies) => FriendsClient;
};

/**
 * `/api/...` on the configured API origin (`VITE_API_ORIGIN`, the deployed Cloud Run service) or, when none is
 * configured, on the page's own origin (`pnpm dev:online` serves the routes beside the site).
 */
export function apiUrlFor(
  apiOrigin: string | undefined,
  pageOrigin: string,
): (path: string) => string {
  const origin = new URL(apiOrigin || pageOrigin).origin;
  return (path) => {
    if (!path.startsWith("/api/") || path.includes("\\"))
      throw new Error("Invalid API path");
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith("/api/"))
      throw new Error("Invalid API path");
    return url.href;
  };
}

/**
 * The four desktop states from what the view says: in a room is playing, `away` (sent by services with #665) is
 * away. The status line and last-seen time are kept when the service sends them; an older service leaves them
 * out and the list looks as it did.
 */
/** The view is JSON from the network: a last-message marker counts only when it is the shape the service sends. */
function validLastMessage(
  value: unknown,
): value is { from: string; at: number } {
  if (typeof value !== "object" || value === null) return false;
  const { from, at } = value as Record<string, unknown>;
  return (
    typeof from === "string" &&
    isPublicId(from) &&
    typeof at === "number" &&
    Number.isSafeInteger(at) &&
    at >= 0
  );
}

export function buddyFrom(friend: FriendsView["friends"][number]): Buddy {
  const status = friend.online
    ? friend.room
      ? "playing"
      : friend.away === true
        ? "away"
        : "online"
    : "offline";
  return {
    publicId: friend.publicId,
    name: friend.name,
    ...(friend.avatarId ? { avatarId: friend.avatarId } : {}),
    status,
    ...(friend.online && friend.room
      ? { room: { code: friend.room.code, gameId: friend.room.gameId } }
      : {}),
    ...(friend.online && typeof friend.status === "string" && friend.status
      ? { statusLine: friend.status }
      : {}),
    ...(!friend.online && typeof friend.lastSeen === "number"
      ? { lastSeen: friend.lastSeen }
      : {}),
    ...(validLastMessage(friend.lastMessage)
      ? {
          lastMessage: {
            from: friend.lastMessage.from,
            at: friend.lastMessage.at,
          },
        }
      : {}),
  };
}

function fromClient(state: FriendsState): Partial<PresenceSnapshot> {
  const view = state.view;
  return {
    loading: state.loading,
    ...(state.error === undefined ? {} : { error: state.error }),
    ...(view
      ? {
          loaded: true,
          me: view.me,
          buddies: view.friends.map(buddyFrom),
          incoming: view.incoming,
          outgoing: view.outgoing,
          invites: view.invites,
        }
      : {}),
  };
}
function playerCard(value: unknown): PlayerCard {
  if (
    typeof value !== "object" ||
    value === null ||
    !("publicId" in value) ||
    typeof value.publicId !== "string" ||
    !isPublicId(value.publicId) ||
    !("name" in value) ||
    typeof value.name !== "string" ||
    value.name.length > 128
  )
    throw new Error("Invalid search results. Try Search again.");
  return { publicId: value.publicId, name: value.name };
}

function searchResults(body: unknown): PlayerCard[] {
  if (
    typeof body !== "object" ||
    body === null ||
    !("players" in body) ||
    !Array.isArray(body.players) ||
    body.players.length > 20
  )
    throw new Error("Invalid search results. Try Search again.");
  return body.players.map(playerCard);
}

type AccountSession = {
  signedIn: boolean;
  accountGeneration: number;
  disposed: boolean;
};
function friendSearch(
  options: RealPresenceOptions,
  auth: BrowserAccountAuth,
  session: AccountSession,
) {
  return async function searchFriends(query: string): Promise<PlayerCard[]> {
    if (!session.signedIn || session.disposed) throw new Error("Sign in first");
    const account = session.accountGeneration;
    const token = await auth.token();
    if (!token || account !== session.accountGeneration || session.disposed)
      throw new Error("Sign in first");
    const response = await options.fetch(
      options.apiUrl(`/api/friends/search?q=${encodeURIComponent(query)}`),
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!response.ok)
      throw new Error("Could not search for friends. Try Search again.");
    const body: unknown = await response.json();
    if (
      !session.signedIn ||
      session.disposed ||
      session.accountGeneration !== account
    )
      throw new Error("Your account changed. Search again.");
    return searchResults(body);
  };
}

function accountActions(auth: BrowserAccountAuth, store: SnapshotStore) {
  return {
    warmSignIn: () => auth.warm(),
    async signIn() {
      try {
        await auth.ready();
        await auth.signIn();
      } catch (error) {
        const message = auth.failure(error);
        // An empty message is the player closing the popup: nothing to say.
        if (message) store.patch({ error: message });
        throw new Error(message);
      }
    },
    async signOut() {
      try {
        await auth.signOut();
      } catch {
        store.patch({ error: "Could not sign out. Try again." });
        throw new Error("Could not sign out. Try again.");
      }
    },
  };
}

interface AccountWatcher {
  auth: BrowserAccountAuth;
  store: SnapshotStore;
  client: FriendsClient;
  session: AccountSession;
  apply: () => void;
  suspended: () => boolean;
}
function watchAccount({
  auth,
  store,
  client,
  session,
  apply,
  suspended,
}: AccountWatcher) {
  // The watch reports "nobody" at once, before a remembered sign-in has been restored; that is not a sign-out.
  let restoring = store.get().account.kind === "restoring";
  const stopAuth = auth.watch((account) => {
    session.accountGeneration++;
    // Auth notifications can switch directly from account A to B (even with the same display name). End the old
    // polling generation and clear its private lists before starting the new account's request.
    if (session.signedIn && account) client.setSignedIn(false);
    session.signedIn = account !== undefined;
    if (account) restoring = false;
    const status: AccountStatus = account
      ? { kind: "signed-in", name: account.name }
      : restoring
        ? { kind: "restoring" }
        : { kind: "signed-out" };
    store.set({ ...EMPTY_SNAPSHOT, account: status, suspended: suspended() });
    apply();
  });

  const finishRestoring = (error?: string) => {
    restoring = false;
    if (!session.disposed && store.get().account.kind === "restoring")
      store.patch({
        account: { kind: "signed-out" },
        ...(error === undefined ? {} : { error }),
      });
  };
  // A remembered sign-in that the SDK could not restore is a signed-out browser, not one forever restoring.
  if (restoring)
    auth.ready().then(
      () => finishRestoring(),
      () => finishRestoring("Could not reach the sign-in service."),
    );
  return stopAuth;
}

export function createRealPresenceService(
  options: RealPresenceOptions,
): PresenceService {
  const auth = options.auth ?? browserAccountAuth;
  const store = new SnapshotStore({
    ...EMPTY_SNAPSHOT,
    account: auth.remembers() ? { kind: "restoring" } : { kind: "signed-out" },
  });
  const client = (options.createClient ?? createFriendsClient)({
    fetch: options.fetch,
    token: auth.token,
    apiUrl: options.apiUrl,
    identity: () => ({}),
    // The desktop is never the page in a room: its polls keep the account online and leave the room claim to the
    // game's own page. A service without #665 ignores the flag.
    passive: true,
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.pollMs ? { pollMs: options.pollMs } : {}),
  });
  const session: AccountSession = {
    signedIn: false,
    accountGeneration: 0,
    disposed: false,
  };
  let suspended = false;
  const apply = () => {
    if (!session.disposed) client.setSignedIn(session.signedIn && !suspended);
  };
  const stopClient = client.watch((state) => {
    // Pausing keeps the last list on screen; only a sign-out empties it.
    if (!session.signedIn) return;
    if (suspended && state.view === undefined) return;
    const { error: _error, ...rest } = store.get();
    store.set({ ...rest, ...fromClient(state) });
  });
  const stopAuth = watchAccount({
    auth,
    store,
    client,
    session,
    apply,
    suspended: () => suspended,
  });
  const failing = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      store.patch({
        error:
          error instanceof Error && error.message
            ? error.message
            : "Friends unavailable",
      });
      throw error;
    }
  };
  return {
    capabilities: { away: true, demo: false },
    searchFriends: friendSearch(options, auth, session),
    snapshot: () => store.get(),
    subscribe: (listener) => store.subscribe(listener),
    ...accountActions(auth, store),
    refresh: () => client.refresh(),
    addFriend: (publicId) => failing(() => client.add(publicId)),
    removeFriend: (publicId) => failing(() => client.remove(publicId)),
    dismissInvite: (id) => failing(() => client.dismissInvite(id)),
    setSuspended(next) {
      if (next === suspended) return;
      suspended = next;
      store.patch({ suspended, loading: false });
      apply();
    },
    setMode: () => undefined,
    dispose() {
      session.disposed = true;
      stopClient();
      stopAuth();
      client.dispose();
      store.clear();
    },
  };
}
