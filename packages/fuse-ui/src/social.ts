import { usernameSession, watchName } from "./social-identity.js";
import type { AccountAuth, AccountProfile } from "./account.js";
import { socialNodes, profileForGame } from "./social-profile.js";
import { validAccountName } from "./account-name.js";
import { createFriendsPanel } from "./social-friends.js";
import type * as account from "./browser-account.js";
import { safeStorage, type SafeStorage } from "./safe-storage.js";
import { PORTAL_GAMES, type PortalGame } from "./portal.js";
import {
  createEndpoints,
  validRoomCode,
  type RoomTransport,
  type TransportEvents,
} from "fuse-network-fe";
import type { NotificationApi } from "./friends-notify.js";
import {
  newRating,
  SOLO_RATING_PLAYER_ID,
  type Rating,
} from "fuse-platform/rating";

/** Translate the runtime's local seat only at the authenticated solo HTTP boundary. */
export function soloReportBody(body: string): string {
  const raw: unknown = JSON.parse(body);
  const record = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  if (!record(raw) || !record(raw.result)) return body;
  const result = raw.result;
  const id = (value: unknown) =>
    value === "solo" ? SOLO_RATING_PLAYER_ID : value;
  return JSON.stringify({
    ...raw,
    result: {
      ...result,
      ...(Object.hasOwn(result, "winnerId")
        ? { winnerId: id(result.winnerId) }
        : {}),
      ...(Array.isArray(result.finishers)
        ? { finishers: result.finishers.map(id) }
        : {}),
      ...(Array.isArray(result.players)
        ? {
            players: result.players.map((player) =>
              record(player)
                ? { ...player, playerId: id(player.playerId) }
                : player,
            ),
          }
        : {}),
    },
  });
}

export interface Profile extends AccountProfile {
  rating?: Rating;
}
export interface GameSocialOptions {
  gameId: string;
  base: string;
  apiOrigin?: string;
  document: Document;
  window: Pick<Window, "addEventListener" | "removeEventListener" | "focus"> & {
    location: {
      href: string;
      origin: string;
      assign(url: string): void;
      reload(): void;
    };
    localStorage: SafeStorage;
  };
  fetch: typeof fetch;
  track(event: string, props?: Record<string, unknown>): void;
  auth?: AccountAuth<account.Account>;
  storage?: SafeStorage;
  games?: readonly PortalGame[];
  notifications?: NotificationApi | undefined;
  pollMs?: number;
  clock?: {
    now(): number;
    schedule(callback: () => void, delayMs: number): () => void;
  };
}

/** Destination is validated against the site's game registry; credentials never appear in the URL. */
export function friendRoomUrl(
  options: {
    base: string;
    pageUrl: string;
    games: readonly PortalGame[];
  },
  code: string,
  gameId: string,
): string {
  if (!validRoomCode(code)) throw new Error("Invalid room code");
  const game = options.games.find((entry) => entry.id === gameId);
  // Pig is the unlisted template, but still a registered playable game.
  const path = game?.path ?? (gameId === "dice" ? "dice/" : undefined);
  if (!path || !/^[a-z][a-z0-9-]*\/$/.test(path))
    throw new Error("Unknown game");
  const page = new URL(options.pageUrl);
  const base =
    options.base === "./" || options.base === "" ? "../" : options.base;
  const url = new URL(base + path, page);
  if (url.origin !== page.origin) throw new Error("Invalid game origin");
  url.searchParams.set("room", code);
  if (page.searchParams.has("mute")) url.searchParams.set("mute", "");
  return url.href;
}

type Friends = ReturnType<typeof createFriendsPanel>;
type Identity = AccountAuth<account.Account>;
export interface PanelOptions {
  options: GameSocialOptions;
  storage: SafeStorage;
  auth: Identity;
  endpoints: ReturnType<typeof createEndpoints>;
  localName(): string | null;
}
function friendsForGame(
  { options, storage, auth, endpoints, localName }: PanelOptions,
  signIn: () => void,
) {
  const { document: doc, window: win } = options;
  return createFriendsPanel({
    gameId: options.gameId,
    ...(options.pollMs ? { pollMs: options.pollMs } : {}),
    gameName: (id) =>
      (options.games ?? PORTAL_GAMES).find((game) => game.id === id)?.name ??
      "a game",
    document: doc,
    window: win,
    ...("notifications" in options
      ? { notifications: options.notifications }
      : {}),
    ...(options.clock ? { clock: options.clock } : {}),
    fetch: options.fetch,
    apiUrl: endpoints.apiUrl,
    storage,
    auth,
    identity: () => {
      const name = localName();
      return validAccountName(name) ? { name } : {};
    },
    join: (code, gameId) =>
      win.location.assign(
        friendRoomUrl(
          {
            base: options.base,
            pageUrl: win.location.href,
            games: options.games ?? PORTAL_GAMES,
          },
          code,
          gameId,
        ),
      ),
    signIn,
    track: options.track,
  });
}
function withFriendsRoom(
  options: GameSocialOptions,
  friends: Friends,
  partyChild: boolean,
) {
  return {
    /** Wrap admission/close without putting account data in the mesh or changing the room runtime. */
    transport(
      code: string,
      token: string,
      events: TransportEvents,
      create: (events: TransportEvents) => RoomTransport,
    ): RoomTransport {
      // The private round is not a joinable room. Keep its credential out of
      // friend presence, even when the child reconnects.
      if (partyChild) return create(events);
      let admitted = false;
      const clear = () => {
        if (admitted) {
          admitted = false;
          friends.setRoom(undefined);
        }
      };
      const transport = create({
        ...events,
        welcome(id, hostId) {
          admitted = true;
          friends.setRoom({
            code,
            memberId: id,
            gameId: options.gameId,
            token,
          });
          events.welcome(id, hostId);
        },
        ended() {
          clear();
          events.ended();
        },
        revoked() {
          clear();
          events.revoked();
        },
        terminated(reason) {
          clear();
          events.terminated(reason);
        },
      });
      return {
        get id() {
          return transport.id;
        },
        get hostId() {
          return transport.hostId;
        },
        get sentBytes() {
          return transport.sentBytes;
        },
        connect: () => transport.connect(),
        close: (farewell) => {
          clear();
          transport.close(farewell);
        },
        send: (id, data, limit) => transport.send(id, data, limit),
        sendFast: (id, bytes) => transport.sendFast(id, bytes),
        linked: (id) => transport.linked(id),
        explain: (id) => transport.explain(id),
        stats: () => transport.stats(),
      };
    },
  };
}
function reportSender(
  { options, auth, endpoints }: PanelOptions,
  gamePath: string,
  isSignedIn: () => boolean,
) {
  const { window: win } = options;
  return (async (input, init) => {
    const url = new URL(String(input), win.location.href);
    const expected = new URL(endpoints.apiUrl(`${gamePath}/me`));
    const headers = new Headers(init?.headers);
    let body = init?.body;
    if (
      url.origin === expected.origin &&
      url.pathname.startsWith(gamePath + "/") &&
      init?.method === "POST" &&
      /\/(round-results|results)$/.test(url.pathname)
    ) {
      // A failed token refresh must not silently turn a signed-in report into a guest report.
      const token = await auth.token();
      if (isSignedIn() && !token)
        throw new Error("Sign-in unavailable; retry report");
      if (token) headers.set("X-Fuse-Identity", token);
      if (
        url.pathname === `${gamePath}/me/results` ||
        url.pathname === `${gamePath}/me/round-results`
      ) {
        if (typeof body === "string") body = soloReportBody(body);
      }
    }
    return options.fetch(input, {
      ...init,
      headers,
      ...(body === undefined ? {} : { body }),
    });
  }) as typeof fetch;
}
/** One account, friends graph and backend, with ratings/history scoped to the current game. */
export function createGameSocial(options: GameSocialOptions) {
  const doc = options.document,
    win = options.window;
  const partyChild =
    new URL(win.location.href).searchParams.get("party") === "1";
  const storage = options.storage ?? safeStorage(() => win.localStorage);
  const session = usernameSession(options, storage, () => friends.refresh());
  const { auth, localName } = session;
  const base =
    options.base === "./" || options.base === "" ? "../" : options.base;
  const endpoints = createEndpoints(
    {
      basePath: new URL(
        base + options.gameId.replaceAll("-", "") + "/",
        win.location.href,
      ).pathname,
      apiOrigin: options.apiOrigin,
    },
    win.location.origin,
  );
  const gamePath = `/api/games/${options.gameId}`;
  const node = socialNodes(doc);
  const params: PanelOptions = { options, storage, auth, endpoints, localName };
  const friends: Friends = friendsForGame(params, () => profile.button.click());
  const profile = profileForGame(
    params,
    node,
    gamePath,
    friends,
    () => newRating().value,
  );
  const controls = node("nav", "", "fui-social");
  controls.setAttribute("aria-label", "Fuse account and friends");
  controls.append(
    profile.button,
    friends.button,
    profile.matchesButton,
    profile.leaderboardButton,
  );
  profile.dialog.classList.add("fui-social-dialog");
  friends.dialog.classList.add("fui-social-dialog");
  friends.banner.classList.add("fui-social-banner");
  const layer = node("div", "", "fui-app fui-social-layer");
  layer.append(profile.dialog, friends.dialog, friends.banner);
  doc.body.append(layer);
  const { isSignedIn, stop } = watchName(params, gamePath, session, friends);
  const dispose = () => {
    if (!stop()) return;
    profile.dispose();
    friends.dispose();
    controls.remove();
    layer.remove();
  };
  // Room clients also reload on bfcache return: closed transports and disposed polling must restart together.
  win.addEventListener("pagehide", dispose, { once: true });
  win.addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) win.location.reload();
  });
  return {
    /** Move these controls into the current header when a game's page is rebuilt. */
    element: () => controls,
    openPlayer: (publicId: string, name: string) =>
      profile.openPlayer(publicId, name),
    isSignedIn,
    playerName: (fallback: string | null | undefined) =>
      localName() ?? fallback,
    friends,
    /** Ordinary result reports acquire the shared account identity at the HTTP boundary. */
    reportFetch: reportSender(params, gamePath, isSignedIn),
    ...withFriendsRoom(options, friends, partyChild),
    dispose,
  };
}
