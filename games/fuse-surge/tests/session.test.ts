import test from "node:test";
import assert from "node:assert/strict";
import {
  NOT_OPEN,
  keys,
  roomFailure,
  safeStore,
  sessionFor,
  type Store,
} from "../src/app/session.js";
import { sendReport, type DueReport } from "../src/app/reports.js";
import { DEFAULT_SETTINGS } from "../src/online/game.js";
import { matchResult } from "../src/online/result.js";
import { finish, started } from "./fixtures/room.js";

function memory(
  initial: Record<string, string> = {},
): Store & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

test("the page's query says where it is: landing, solo, a room as host, joiner or TV", () => {
  const valid = (code: string) => /^[A-Z0-9]{4}$/.test(code);
  let made = 0;
  const secret = () => `secret-${++made}`;
  const names = keys("fuse-surge");
  const store = memory({ [names.host("ABCD")]: "host-token" });
  assert.deepEqual(sessionFor("", store, "fuse-surge", valid, secret), {
    kind: "landing",
  });
  assert.deepEqual(
    sessionFor("?solo=1&room=ABCD", store, "fuse-surge", valid, secret),
    {
      kind: "solo",
    },
  );
  assert.deepEqual(
    sessionFor("?room=nope!", store, "fuse-surge", valid, secret),
    {
      kind: "invalid",
      code: "NOPE!",
    },
  );
  assert.deepEqual(
    sessionFor("?room=abcd", store, "fuse-surge", valid, secret),
    {
      kind: "room",
      code: "ABCD",
      role: "host",
      token: "host-token",
    },
  );
  assert.deepEqual(
    sessionFor("?room=ABCD&display=1", store, "fuse-surge", valid, secret),
    {
      kind: "room",
      code: "ABCD",
      role: "display",
      token: "secret-1",
    },
  );
  const joined = sessionFor("?room=WXYZ", store, "fuse-surge", valid, secret);
  assert.deepEqual(joined, {
    kind: "room",
    code: "WXYZ",
    role: "joiner",
    token: "secret-2",
  });
  assert.deepEqual(
    sessionFor("?room=WXYZ", store, "fuse-surge", valid, secret),
    joined,
    "a refresh is the same member",
  );
  assert.equal(names.name, "fuse-surge-player-name");
  assert.equal(names.shared, "fuse-surge-shared-screen");
  assert.equal(roomFailure("Unknown game"), NOT_OPEN);
  assert.match(roomFailure("This is a room of another game"), /another game/);
  assert.equal(roomFailure("Room is full"), "Room is full");
});

test("storage that refuses falls back to memory for the page's life", () => {
  const refused = safeStore(() => {
    throw new Error("blocked");
  });
  assert.equal(refused.getItem("a"), null);
  refused.setItem("a", "1");
  assert.equal(refused.getItem("a"), "1");
  refused.removeItem("a");
  assert.equal(refused.getItem("a"), null);
  const data = new Map<string, string>();
  let broken = false;
  const flaky: Storage = {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
    clear: () => data.clear(),
    getItem: (key) => {
      if (broken) throw new Error("gone");
      return data.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (broken) throw new Error("full");
      data.set(key, value);
    },
    removeItem: (key) => {
      if (broken) throw new Error("gone");
      data.delete(key);
    },
  };
  const store = safeStore(() => flaky);
  store.setItem("a", "1");
  assert.equal(store.getItem("a"), "1");
  store.removeItem("a");
  assert.equal(data.size, 0);
  broken = true;
  store.setItem("b", "2");
  assert.equal(store.getItem("b"), "2", "kept in memory instead");
  store.removeItem("b");
  assert.equal(store.getItem("b"), null);
});

test("a report is retried through a lost race or a dropped connection, and a refusal is final", async () => {
  const room = started({ ...DEFAULT_SETTINGS, target: 1 });
  finish(room, 0);
  const report: DueReport = {
    key: "k",
    path: "results",
    result: matchResult(room)!,
  };
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);
  const answers: (() => Response)[] = [
    () => new Response("{}", { status: 503 }),
    () => {
      throw new Error("offline");
    },
    () =>
      new Response(JSON.stringify({ status: "confirmed" }), { status: 200 }),
  ];
  let calls = 0;
  const seen: RequestInit[] = [];
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    seen.push(init ?? {});
    return answers[calls++]!();
  }) as typeof fetch;
  assert.equal(
    await sendReport("/api/x", report, {
      fetch: fetcher,
      roomToken: "room",
      wait,
    }),
    "confirmed",
  );
  assert.equal(calls, 3);
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(
    (seen[0]!.headers as Record<string, string>).Authorization,
    "Bearer room",
  );
  assert.deepEqual(JSON.parse(String(seen[0]!.body)), {
    result: report.result,
  });
  const pending = (async () =>
    new Response(JSON.stringify({ status: "pending" }), {
      status: 200,
    })) as typeof fetch;
  assert.equal(
    await sendReport("/api/x", report, {
      fetch: pending,
      roomToken: "r",
      wait,
    }),
    "pending",
  );
  const refused = (async () =>
    new Response("{}", { status: 400 })) as typeof fetch;
  assert.equal(
    await sendReport("/api/x", report, {
      fetch: refused,
      roomToken: "r",
      wait,
    }),
    "failed",
  );
  const down = (async () =>
    new Response("{}", { status: 403 })) as typeof fetch;
  assert.equal(
    await sendReport(
      "/api/x",
      report,
      { fetch: down, roomToken: "r", wait },
      2,
    ),
    "failed",
  );
});
