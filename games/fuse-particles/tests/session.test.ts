import assert from "node:assert/strict";
import test from "node:test";
import {
  keys,
  NOT_OPEN,
  roomFailure,
  safeStore,
  sessionFor,
} from "../src/app/session.js";

function page(
  store = safeStore(() => {
    throw new Error("storage unavailable");
  }),
) {
  let next = 0;
  const visit = (query: string, game = "fuse-particles") =>
    sessionFor(
      query,
      store,
      game,
      (code) => code === "ABCD",
      () => "member-" + ++next,
    );
  return { visit, store };
}

test("a denied storage permission keeps rejoining the same seat on this page, never another game's", () => {
  const { visit, store } = page();
  const first = {
    kind: "room",
    role: "joiner",
    code: "ABCD",
    token: "member-1",
  };
  assert.deepEqual(visit(""), { kind: "landing" });
  assert.deepEqual(visit("?room=+++oops"), { kind: "invalid", code: "OOPS" });
  assert.deepEqual(visit("?solo=1&room=ABCD"), { kind: "solo" });
  assert.deepEqual(visit("?room=+aBcd+"), first);
  assert.deepEqual(visit("?room=ABCD"), first);
  assert.deepEqual(visit("?room=ABCD", "other"), {
    ...first,
    token: "member-2",
  });
  store.removeItem(keys("fuse-particles").peer("ABCD"));
  assert.deepEqual(visit("?room=ABCD"), { ...first, token: "member-3" });
});

test("the host wins over a cached joiner, but a TV always gets a fresh token and owns no seat", () => {
  const data = new Map<string, string>();
  const store = safeStore(
    () =>
      ({
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => {
          data.set(k, v);
        },
        removeItem: (k: string) => {
          data.delete(k);
        },
      }) as Storage,
  );
  const { visit } = page(store);
  const room = keys("fuse-particles");
  store.setItem(room.host("ABCD"), "creator");
  store.setItem(room.peer("ABCD"), "previous");
  const host = { kind: "room", role: "host", code: "ABCD", token: "creator" };
  assert.deepEqual(visit("?room=ABCD"), host);
  for (const token of ["member-1", "member-2"])
    assert.deepEqual(visit("?display&room=abcd"), {
      ...host,
      role: "display",
      token,
    });
  store.removeItem(room.host("ABCD"));
  assert.deepEqual(visit("?room=ABCD"), {
    ...host,
    role: "joiner",
    token: "previous",
  });
  assert.deepEqual([...data], [[room.peer("ABCD"), "previous"]]);
});

test("room errors distinguish unsupported games from codes belonging to another game", () => {
  assert.equal(roomFailure("Unknown game fuse-particles"), NOT_OPEN);
  assert.match(roomFailure("Room of ANOTHER GAME"), /another game/);
  assert.equal(roomFailure("Room expired"), "Room expired");
});
