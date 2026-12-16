import { createGameSocial } from "fuse-ui/social";
import QRCode from "qrcode";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { observeLocalPlay, observeOnlinePlay } from "./analytics.js";
import { observeCraftHistory } from "./history.js";
import {
  PeerTransport,
  createEndpoints,
  createRoom,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES, uuid } from "fuse-netcode";
import { createOnlineSession, createSession } from "../online/session.js";
import type { AppDependencies } from "./craft-state.js";
export function createBrowserSessions(): Pick<
  AppDependencies,
  "social" | "friends" | "online" | "createSession" | "initialRoom"
> {
  const GAME = "fuse-craft";
  const analytics = startGameAnalytics(GAME);
  const reportPlay = createPlayMetrics(analytics.track, () =>
    performance.now(),
  );
  const endpoints = createEndpoints(
    {
      basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
      apiOrigin: import.meta.env.VITE_API_ORIGIN,
    },
    location.origin,
  );
  const social = createGameSocial({
    gameId: GAME,
    base: import.meta.env.BASE_URL,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
    document,
    window,
    fetch: (input, init) => fetch(input, init),
    track: analytics.track,
  });
  /** Storage that never throws; a browser that refuses it keeps values for this page's life. */
  const memory = new Map<string, string>();
  const store = {
    get(key: string): string | null {
      try {
        return localStorage.getItem(key);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    set(key: string, value: string): void {
      try {
        localStorage.setItem(key, value);
      } catch {
        memory.set(key, value);
      }
    },
  };
  const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
  /** The page address with a room (or none), keeping the preview flags. */
  const address = (code: string | null) => {
    const query = new URLSearchParams(location.search);
    if (code) query.set("room", code);
    else query.delete("room");
    const text = query.toString();
    return `${location.pathname}${text ? `?${text}` : ""}`;
  };
  const initialRoom = new URLSearchParams(location.search)
    .get("room")
    ?.trim()
    .toUpperCase();
  return {
    social: () => social.element(),
    friends: {
      publicIdOfMember: (id) => social.friends.publicIdOfMember(id),
      friendButton: (publicId) => social.friends.friendButton(publicId),
      open: () => social.friends.open(),
    },
    createSession: (map, slot, mode, settings, options) => {
      const session = observeLocalPlay(
        createSession(map, slot, mode, settings, undefined, {
          ...options,
          humanName:
            social.playerName(store.get(`${GAME}-player-name`)) ?? "You",
        }),
        mode,
        reportPlay,
      );
      return observeCraftHistory(session, {
        fetch: social.reportFetch,
        apiUrl: endpoints.apiUrl,
        gameId: GAME,
        signedIn: () => mode !== "watch" && social.isSignedIn(),
        playerId: () => session.localPlayerId,
        now: () => performance.now(),
      });
    },
    online: {
      async createRoom() {
        const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
          (error: unknown) => {
            const message =
              error instanceof Error ? error.message : String(error);
            throw new Error(
              /unknown game/i.test(message)
                ? "Online rooms are not open for Fuse Craft on this server yet."
                : message,
            );
          },
        );
        // Only the creator's browser holds this token, which makes it the host.
        store.set(`${GAME}-room-${room.code}`, room.token);
        return { code: room.code };
      },
      openRoom(code) {
        let token =
          store.get(`${GAME}-room-${code}`) ??
          store.get(`${GAME}-peer-${code}`);
        if (!token) {
          // A joiner keeps one token per room, so a refresh is the same member.
          token = secret();
          store.set(`${GAME}-peer-${code}`, token);
        }
        const member = token;
        const session = observeOnlinePlay(
          createOnlineSession(code, (events) =>
            social.transport(
              code,
              member,
              events,
              (events) =>
                new PeerTransport(code, member, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          ),
          reportPlay,
        );
        return observeCraftHistory(session, {
          fetch: social.reportFetch,
          apiUrl: endpoints.apiUrl,
          gameId: GAME,
          room: { code, token: member },
          signedIn: () => social.isSignedIn(),
          playerId: () => session.localPlayerId,
          now: () => performance.now(),
        });
      },
      validCode: validRoomCode,
      roomLink: (code) => endpoints.appUrl(`?room=${code}`),
      enterRoom: (code) => history.replaceState(null, "", address(code)),
      leaveRoom: () => history.replaceState(null, "", address(null)),
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 280 }),
      savedName: () =>
        social.playerName(store.get(`${GAME}-player-name`)) ?? "",
      saveName: (name) => store.set(`${GAME}-player-name`, name),
    },
    ...(initialRoom ? { initialRoom } : {}),
  };
}
