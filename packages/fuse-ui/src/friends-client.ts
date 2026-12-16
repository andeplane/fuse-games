import {
  FRIENDS_POLL_MS,
  validPublicId,
  type FriendInvite,
  type FriendsSyncBody,
  type FriendsView,
} from "fuse-platform/friends-api";

/**
 * The friends panel's model: one poll that reports where this device is and brings back the friend list, plus the
 * actions on it. The service pushes nothing, so the poll is the only way an invite arrives; it runs while a signed-in
 * page is up and stops the moment the account signs out. Every request carries the ID token in a header and nothing
 * else (see account.ts); a failed poll keeps the last view and says so.
 */
export interface FriendsRoom {
  code: string;
  memberId: string;
  gameId: string;
  /** The room token, to prove membership on sync and when inviting; never persisted or sent to other players. */
  token: string;
}
export interface FriendsClientDependencies {
  fetch: typeof fetch;
  /** A fresh ID token, or undefined for a guest. */
  token: () => Promise<string | undefined>;
  apiUrl: (path: string) => string;
  /** The name and head this device rides under, reported so friends see them. */
  identity: () => { name?: string; avatarId?: string };
  /**
   * This page is not the one a game runs in (the FuseOS desktop around an embedded game): its polls keep the account
   * online and leave the room claim to the game's own page. A passive client never reports a room.
   */
  passive?: boolean;
  /** Whether the player is idle here, and the status line to show friends; either may be left out to say nothing. */
  presence?: () => { away?: boolean; status?: string };
  clock?: {
    now: () => number;
    schedule: (callback: () => void, delayMs: number) => () => void;
  };
  /** Creates a fresh presence session after sign-in. */
  presenceSession?: () => string;
  pollMs?: number;
}
export interface FriendsState {
  view: FriendsView | undefined;
  /** In flight right now. */
  loading: boolean;
  /** The last poll failed; `view` is whatever the one before brought. */
  error: string | undefined;
}
export interface FriendsClient {
  state(): FriendsState;
  /** Called on every change of state; the returned function stops the calls. */
  watch(listener: (state: FriendsState) => void): () => void;
  /** Invites this device has not seen before, as each poll finds them. */
  onInvite(listener: (invite: FriendInvite) => void): () => void;
  /** Start polling (a signed-in account) or stop and forget the view (signed out). */
  setSignedIn(signedIn: boolean): void;
  setRoom(room: FriendsRoom | undefined): void;
  room(): FriendsRoom | undefined;
  /** Poll soon, coalesced: one request however many callers ask. */
  refresh(): void;
  add(publicId: string): Promise<void>;
  remove(publicId: string): Promise<void>;
  /** Invite friends to the room this device is in; resolves with how many were invited. */
  invite(
    publicIds: readonly string[],
    expectedAccount?: string,
  ): Promise<number>;
  dismissInvite(id: string): Promise<void>;
  /** Tell the service this device left its room, on a page that is going away. */
  leave(): void;
  dispose(): void;
}

const MIN_GAP_MS = 1500;

/** A refused request, with the status that says how to treat it. */
class FriendsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const failure = async (response: Response): Promise<FriendsError> => {
  let message = "";
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) message = body.error;
  } catch {
    // The status is the message then.
  }
  return new FriendsError(
    message ||
      (response.status === 401
        ? "Sign in first"
        : `Friends unavailable (${response.status})`),
    response.status,
  );
};
function friendsRequests(dependencies: FriendsClientDependencies) {
  const headers = async (): Promise<Record<string, string> | undefined> => {
    const token = await dependencies.token();
    return token ? { Authorization: `Bearer ${token}` } : undefined;
  };
  const call = async (
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<unknown> => {
    const auth = await headers();
    if (!auth) throw new Error("Sign in first");
    const response = await dependencies.fetch(dependencies.apiUrl(path), {
      method,
      headers: {
        ...auth,
        ...extraHeaders,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw await failure(response);
    return response.json();
  };
  return { headers, call };
}
class FriendsPolling {
  private readonly clock;
  private readonly pollMs;
  private readonly passive;
  constructor(
    private readonly dependencies: FriendsClientDependencies,
    private readonly call: ReturnType<typeof friendsRequests>["call"],
    private readonly headers: ReturnType<typeof friendsRequests>["headers"],
  ) {
    this.clock = dependencies.clock ?? {
      now: Date.now,
      schedule: (callback: () => void, delayMs: number) => {
        const timer = setTimeout(callback, delayMs);
        return () => clearTimeout(timer);
      },
    };
    this.pollMs = dependencies.pollMs ?? FRIENDS_POLL_MS;
    this.passive = dependencies.passive === true;
  }
  readonly listeners = new Set<(state: FriendsState) => void>();
  readonly inviteListeners = new Set<(invite: FriendInvite) => void>();
  state: FriendsState = {
    view: undefined,
    loading: false,
    error: undefined,
  };
  private signedIn = false;
  private generation = 0;
  room: FriendsRoom | undefined;
  private presenceSession = "";
  private disposed = false;
  cancelPoll: (() => void) | undefined;
  private lastPoll = 0;
  private inFlight: Promise<void> | undefined;
  // A refresh asked for while a poll was in flight: the next poll comes soon, not a whole interval later.
  private wanted = false;
  // Every invite this page has seen, by id and issue time, so a refreshed invite counts as new and a seen one never twice.
  private readonly seen = new Map<string, number>();
  emit(next: Partial<FriendsState>) {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener(this.state);
  }
  private readonly syncBody = (): FriendsSyncBody => {
    const { dependencies, passive } = this;
    const identity = dependencies.identity(),
      presence = dependencies.presence?.() ?? {};
    const { room, presenceSession } = this;
    return {
      ...(identity.name === undefined ? {} : { name: identity.name }),
      ...(identity.avatarId === undefined
        ? {}
        : { avatarId: identity.avatarId }),
      ...(passive ? { passive: true } : {}),
      ...(presence.away === undefined ? {} : { away: presence.away }),
      ...(presence.status === undefined ? {} : { status: presence.status }),
      ...(room && !passive
        ? {
            room: {
              code: room.code,
              memberId: room.memberId,
              token: room.token,
              session: presenceSession,
              gameId: room.gameId,
            },
          }
        : {}),
    };
  };
  setSignedIn(next: boolean) {
    if (next === this.signedIn) return;
    this.signedIn = next;
    this.generation++;
    if (this.signedIn) {
      this.presenceSession =
        this.dependencies.presenceSession?.() ??
        crypto.randomUUID().replaceAll("-", "");
      this.seen.clear();
      this.refresh();
    } else {
      this.inFlight = undefined;
      this.wanted = false;
      this.cancelPoll?.();
      this.cancelPoll = undefined;
      this.emit({ view: undefined, loading: false, error: undefined });
    }
  }
  setRoom(next: FriendsRoom | undefined) {
    const changed = JSON.stringify(next) !== JSON.stringify(this.room);
    this.room = next;
    if (changed) this.refresh();
  }
  leave() {
    if (!this.signedIn || !this.room) return;
    this.room = undefined;
    // Best effort on a page that is unloading: the online window would clear the room anyway, this just does it sooner.
    const { dependencies } = this;
    void this.headers()
      .then((auth) =>
        auth
          ? dependencies.fetch(dependencies.apiUrl("/api/friends/sync"), {
              method: "POST",
              keepalive: true,
              headers: { ...auth, "Content-Type": "application/json" },
              body: JSON.stringify(this.syncBody()),
            })
          : undefined,
      )
      .catch(() => undefined);
  }
  dispose() {
    this.disposed = true;
    this.cancelPoll?.();
    this.cancelPoll = undefined;
    this.listeners.clear();
    this.inviteListeners.clear();
  }
  private schedule(delayMs: number) {
    this.cancelPoll?.();
    this.cancelPoll = this.clock.schedule(() => {
      this.cancelPoll = undefined;
      void this.poll();
    }, delayMs);
  }
  private accept(view: FriendsView) {
    const fresh = view.invites.filter(
      (invite) => this.seen.get(invite.id) !== invite.at,
    );
    // A page's first poll shows what is already waiting in the panel, but does not announce it as news.
    const announce = this.state.view !== undefined;
    for (const invite of view.invites) this.seen.set(invite.id, invite.at);
    this.emit({ view, loading: false, error: undefined });
    if (announce)
      for (const invite of fresh)
        for (const listener of this.inviteListeners) listener(invite);
  }
  private fail(error: unknown) {
    // A room the service no longer seats this device in (it ended, or its code was reissued) is not one to
    // keep claiming: the next poll reports no room, and the page's own room state says what happened.
    if (error instanceof FriendsError && error.status === 403 && this.room) {
      this.room = undefined;
      this.wanted = true;
    }
    this.emit({
      loading: false,
      error: error instanceof Error ? error.message : "Friends unavailable",
    });
  }
  private latest(mine: number) {
    return !this.disposed && this.signedIn && mine === this.generation;
  }
  private async sync(mine: number) {
    try {
      const view = (await this.call(
        "POST",
        "/api/friends/sync",
        this.syncBody(),
      )) as FriendsView;
      if (this.latest(mine)) this.accept(view);
    } catch (error) {
      if (this.latest(mine)) this.fail(error);
    } finally {
      if (mine !== this.generation) return;
      this.inFlight = undefined;
      if (this.signedIn && !this.disposed)
        this.schedule(this.wanted ? MIN_GAP_MS : this.pollMs);
      this.wanted = false;
    }
  }
  async poll(): Promise<void> {
    if (this.disposed || !this.signedIn) return;
    if (this.inFlight) return this.inFlight;
    const mine = this.generation;
    this.lastPoll = this.clock.now();
    this.emit({ loading: true });
    this.inFlight = this.sync(mine);
    return this.inFlight;
  }
  readonly refresh = () => {
    if (!this.signedIn || this.disposed) return;
    if (this.inFlight) {
      this.wanted = true;
      return;
    }
    this.schedule(
      Math.max(
        0,
        Math.min(this.pollMs, MIN_GAP_MS - (this.clock.now() - this.lastPoll)),
      ),
    );
  };
}
export function createFriendsClient(
  dependencies: FriendsClientDependencies,
): FriendsClient {
  const { headers, call } = friendsRequests(dependencies);
  const sync = new FriendsPolling(dependencies, call, headers);
  /** An action's own request, then a poll to show its effect; the panel shows the error if it failed. */
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      sync.emit({
        error: error instanceof Error ? error.message : "Friends unavailable",
      });
      throw error;
    }
    sync.cancelPoll?.();
    sync.cancelPoll = undefined;
    await sync.poll();
  };
  return {
    state: () => sync.state,
    watch(listener) {
      sync.listeners.add(listener);
      listener(sync.state);
      return () => {
        sync.listeners.delete(listener);
      };
    },
    onInvite(listener) {
      sync.inviteListeners.add(listener);
      return () => {
        sync.inviteListeners.delete(listener);
      };
    },
    setSignedIn: (next) => sync.setSignedIn(next),
    setRoom: (next) => sync.setRoom(next),
    room: () => sync.room,
    refresh: sync.refresh,
    add: (publicId) => act(() => call("POST", "/api/friends", { publicId })),
    remove: (publicId) => act(() => call("DELETE", `/api/friends/${publicId}`)),
    async invite(publicIds, expectedAccount) {
      if (expectedAccount !== undefined && !validPublicId(expectedAccount))
        throw new Error("Invalid expected account");
      const where = sync.room;
      if (!where) throw new Error("Join a room first");
      let sent = 0;
      await act(async () => {
        const identity = await dependencies.token();
        if (!identity) throw new Error("Sign in first");
        const response = await dependencies.fetch(
          dependencies.apiUrl(`/api/rooms/${where.code}/invites`),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${where.token}`,
              "X-Fuse-Identity": identity,
              ...(expectedAccount === undefined
                ? {}
                : { "X-Fuse-Account": expectedAccount }),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ to: publicIds }),
          },
        );
        if (!response.ok) throw await failure(response);
        sent = ((await response.json()) as { sent: number }).sent;
      });
      return sent;
    },
    dismissInvite: (id) =>
      act(() => call("DELETE", `/api/friends/invites/${id}`)),
    leave: () => sync.leave(),
    dispose: () => sync.dispose(),
  };
}
