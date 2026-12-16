import { Readable } from "node:stream";
import {
  MemoryRoomDatabase,
  RoomError,
  RoomStore,
  peerId,
  type HttpExtension,
} from "fuse-network-be";
import {
  FriendsStore,
  HistoryStore,
  LEGACY_GAME_ID,
  MemoryFriendsDatabase,
  MemoryHistoryDatabase,
  Platform,
  composeHttp,
  createFriendsHttp,
  createHistoryHttp,
  type AccountRules,
  type GameRegistration,
  type PlayerResult,
} from "../src/index.js";

/**
 * Friends on the platform: requests and acceptance, presence and the online window, invites into a room, and the
 * public ids that let a listed player be added. One fake game; nothing here knows a real one.
 */
const ACCOUNT: AccountRules = {
  validName: (value): value is string =>
    typeof value === "string" && /^[A-Za-z0-9 ]{1,18}$/.test(value),
  validAvatar: (value): value is string => value === "robot" || value === "cat",
  nameRule: "A username is 1 to 18 characters",
  fallbackName: "Player",
};
const game: GameRegistration = {
  id: LEGACY_GAME_ID,
  minRatedRoundTicks: 1,
  isBot: (id) => id.startsWith("bot:"),
  parseStats: (raw) => raw as PlayerResult,
  emptyTotals: () => ({}),
  credit: () => ({}),
  addTotals: () => {},
  parseTotals: () => ({}),
};
const platform = new Platform(ACCOUNT, [game]);
const token = (n: number) => n.toString(16).padStart(64, "0");
const member = (n: number) => peerId(token(n));

/** Counts room reads, so a proven room claim can be shown to cost nothing until it changes. */
class CountingRoomDatabase extends MemoryRoomDatabase {
  reads = 0;
  fail = false;
  override read(code: string) {
    if (this.fail) throw new Error("database unavailable");
    this.reads++;
    return super.read(code);
  }
  override transact<T>(
    ...args: Parameters<MemoryRoomDatabase["transact"]>
  ): Promise<T> {
    if (this.fail) return Promise.reject(new Error("database unavailable"));
    return super.transact(...args) as Promise<T>;
  }
}
/** Counts presence writes, so the heartbeat rule can be checked. */
class CountingFriendsDatabase extends MemoryFriendsDatabase {
  writes = 0;
  override setPresence(
    record: Parameters<MemoryFriendsDatabase["setPresence"]>[0],
  ) {
    this.writes++;
    return super.setPresence(record);
  }
}

function fixture() {
  let now = 1_800_000_000_000;
  const roomDatabase = new CountingRoomDatabase();
  let incarnations = 0;
  const rooms = new RoomStore(roomDatabase, {
    now: () => now,
    id: () => `incarnation-${incarnations++}`,
    gameIds: platform.gameIds,
  });
  const history = new MemoryHistoryDatabase(platform, () => now);
  const database = new CountingFriendsDatabase();
  const store = new FriendsStore(platform, history, database, rooms, () => now);
  const http = composeHttp(
    createHistoryHttp(
      new HistoryStore(platform, history, rooms, () => now),
      async (value) => (value.startsWith("id:") ? value.slice(3) : undefined),
    ),
    createFriendsHttp(store, async (value) =>
      value.startsWith("id:") ? value.slice(3) : undefined,
    ),
  );
  /** A room whose creator holds `token(first)`, joined by `token(first + 1)`. */
  const room = async (first: number) => {
    const code = await rooms.createAvailable(token(first));
    await rooms.admit(code, token(first), "gateway");
    await rooms.admit(code, token(first + 1), "gateway");
    return code;
  };
  return {
    rooms,
    history,
    database,
    store,
    http,
    room,
    roomReads: () => roomDatabase.reads,
    failRooms: (fail: boolean) => {
      roomDatabase.fail = fail;
    },
    tick: (ms: number) => {
      now += ms;
    },
    now: () => now,
    sync: (uid: string, body: unknown = {}) => store.sync(uid, body),
  };
}

/** Drives an HttpExtension with a minimal request (a readable body) and response. */
async function handle(
  http: HttpExtension,
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: unknown,
): Promise<{ handled: boolean; status?: number; json?: unknown }> {
  const response: { status?: number; body?: string } = {};
  const req = Object.assign(
    Readable.from(
      body === undefined ? [] : [Buffer.from(JSON.stringify(body))],
    ),
    { method, url, headers },
  ) as unknown as Parameters<HttpExtension["handle"]>[0];
  const res = {
    writeHead(status: number) {
      response.status = status;
    },
    end(text: string) {
      response.body = text;
    },
  } as unknown as Parameters<HttpExtension["handle"]>[1];
  let handled: boolean;
  try {
    handled = await http.handle(req, res, "ip");
  } catch (error) {
    if (!(error instanceof RoomError)) throw error;
    return {
      handled: true,
      status: error.status,
      json: { error: error.message },
    };
  }
  return {
    handled,
    ...(response.status === undefined ? {} : { status: response.status }),
    ...(response.body === undefined ? {} : { json: JSON.parse(response.body) }),
  };
}

export { fixture, token, member, handle, platform };
