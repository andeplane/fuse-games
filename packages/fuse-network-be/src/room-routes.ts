import type { IncomingMessage } from "node:http";
import { randomBytes } from "node:crypto";
import { AddressBudget } from "./address-budget.js";
import {
  RoomError,
  digest,
  peerId,
  validToken,
  type RoomStore,
} from "./room-store.js";
import { DEFAULT_ICE_SERVERS } from "fuse-network-protocol";
import type { RoomHttpOptions } from "./http.js";

/**
 * `/ice` and `/end` read the room for any caller, member or not, so each address has a budget of each: 14 at once and
 * 30 per hour thereafter, per instance. A page asks for ICE servers once per admission and ends a
 * room once, so a whole room of devices behind one address joining together is well inside it. A refused `/ice`
 * costs the page nothing: it falls back to the same STUN servers this service would have named. The two are counted
 * apart, so a venue's worth of pages asking for ICE servers cannot keep a creator from ending their room.
 */
export const ROOM_LOOKUP_BURST = 14,
  ROOM_LOOKUP_PER_SECOND = 30 / 3600;
export const ROOM_ROUTE = /^\/api\/rooms\/([A-Z0-9]{6})\/(end|ice|ws)$/;
const bearer = (req: IncomingMessage): string =>
  req.headers.authorization?.replace(/^Bearer /, "") ?? "";

export type RoomJson = (value: unknown, status?: number) => void;

export async function createRoomResponse(
  options: RoomHttpOptions,
  store: RoomStore,
  now: () => number,
  req: IncomingMessage,
  url: URL,
  json: RoomJson,
): Promise<void> {
  // The game rides in the query, not a body, so creation stays a simple request with no CORS preflight.
  // Absent means `LEGACY_GAME_ID`: a page from before rooms carried a game. Checked before the creation budget.
  const gameId = url.searchParams.get("gameId") ?? undefined;
  if (gameId !== undefined && !store.gameIds.has(gameId)) {
    json({ error: "Unknown game" }, 400);
    return;
  }
  if (
    !(await store.database.allowance(
      digest(options.clientAddress(req)),
      now(),
      30,
    ))
  ) {
    json({ error: "Room creation limit; try later" }, 429);
    return;
  }
  const token = randomBytes(32).toString("hex"),
    code = await store.createAvailable(token, undefined, gameId);
  json({ code, token }, 201);
  return;
}

function lookupResponses(
  store: RoomStore,
  now: () => number,
  missing: (json: RoomJson) => void,
) {
  const end = async (room: string, token: string, json: RoomJson) => {
    try {
      await store.end(room, token);
    } catch (error) {
      if (
        error instanceof RoomError &&
        (error.status === 403 || error.status === 404)
      ) {
        missing(json);
        return;
      }
      throw error;
    }
    json({ ok: true });
  };
  const ice = async (code: string, token: string, json: RoomJson) => {
    if (!validToken(token)) {
      json({ error: "Invalid identity" }, 401);
      return;
    }
    let room;
    try {
      room = await store.get(code);
    } catch (error) {
      if (error instanceof RoomError && error.status === 404) {
        missing(json);
        return;
      }
      throw error;
    }
    const member = room.members[peerId(token)];
    if (!member || member.expiresAt <= now()) {
      missing(json);
      return;
    }
    json({ iceServers: DEFAULT_ICE_SERVERS, relayConfigured: false });
  };
  return { end, ice };
}
export function roomLookupHandlers(
  options: RoomHttpOptions,
  now: () => number,
  recordLookupMiss: () => void,
) {
  const { store } = options;
  const budget = () =>
    new AddressBudget(now, ROOM_LOOKUP_BURST, ROOM_LOOKUP_PER_SECOND);
  const iceLookups = budget();
  const endLookups = budget();
  const missing = (json: RoomJson) => {
    recordLookupMiss();
    json({ error: "Room expired or not found" }, 404);
  };
  const { end, ice } = lookupResponses(store, now, missing);
  return async (
    req: IncomingMessage,
    url: URL,
    json: RoomJson,
  ): Promise<boolean> => {
    const route = url.pathname.match(ROOM_ROUTE);
    if (!route) return false;
    const code = route[1]!;
    const operation = route[2];
    const budget =
      operation === "ice"
        ? iceLookups
        : operation === "end" && req.method === "POST"
          ? endLookups
          : undefined;
    if (!budget) return false;
    if (!budget.take(options.clientAddress(req))) {
      json({ error: "Too many requests; try later" }, 429);
      return true;
    }
    const action = operation === "ice" ? ice : end;
    await action(code, bearer(req), json);
    return true;
  };
}
