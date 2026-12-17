import test from "node:test";
import assert from "node:assert/strict";
import { dom, flush } from "./screen-dom.js";
import { landing } from "../src/app/landing.js";
import {
  chosenMap,
  rememberRoom,
  rememberShared,
  roomFailure,
  safeStore,
  session,
} from "../src/app/session.js";
import { installLifecycle } from "../src/app/lifecycle.js";

test("every BFCache restoration rebuilds the stopped runtime", () => {
  const listeners = new Map<string, (event: { persisted: boolean }) => void>();
  let stops = 0,
    restores = 0;
  installLifecycle(
    {
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
    },
    {
      dispose() {
        stops++;
      },
      restore() {
        restores++;
      },
    },
  );
  listeners.get("pageshow")!({ persisted: false });
  assert.equal(restores, 0);
  for (let i = 0; i < 3; i++) {
    listeners.get("pagehide")!({ persisted: true });
    listeners.get("pageshow")!({ persisted: true });
  }
  assert.equal(stops, 3);
  assert.equal(restores, 3);
});

test("a delayed room creation cannot navigate away from a newer screen", async () => {
  const { root } = dom();
  let complete!: (value: { code: string; token: string }) => void;
  let active = true,
    destination = "";
  const store = safeStore(() => {
    throw new Error();
  });
  const card = landing(root, {
    store,
    create: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
    active: () => active,
    navigate: (query) => {
      destination = query;
      active = false;
    },
  });
  const map = root.querySelector<HTMLSelectElement>(".map-select")!;
  map.querySelector<HTMLOptionElement>('option[value="crossfire"]')!.selected =
    true;
  map.dispatchEvent(new root.ownerDocument.defaultView!.Event("change"));
  assert.equal(chosenMap(store), "crossfire");
  card.create.click();
  card.solo!.click();
  complete({ code: "AB42AA", token: "stale" });
  await flush();
  assert.equal(destination, "?solo=1");
  assert.equal(store.getItem("ball-bros-host-AB42AA"), null);
});

test("room identities are game-scoped, reloadable and never included in invites", async () => {
  const memory = safeStore(() => {
    throw new Error("blocked");
  });
  assert.equal(session("", memory, () => "guest").kind, "landing");
  assert.equal(session("?solo=1", memory, () => "guest").kind, "solo");
  assert.equal(
    session("?room=<script>", memory, () => "guest").kind,
    "invalid",
  );
  rememberRoom(memory, "AB42AA", "host-secret");
  rememberShared(memory, "AB42AA", true);
  assert.deepEqual(
    session("?room=ab42aa", memory, () => "unused"),
    {
      kind: "room",
      code: "AB42AA",
      token: "host-secret",
      display: false,
      shared: true,
    },
  );
  assert.equal(
    (
      session("?room=AB42AA&display=1", memory, () => "display-secret") as {
        token: string;
      }
    ).token,
    "display-secret",
  );
  const guest = session("?room=CD42AA", memory, () => "guest-secret");
  assert.deepEqual(
    session("?room=CD42AA", memory, () => "replacement"),
    guest,
  );
  const flaky = safeStore(() => ({
    getItem() {
      throw new Error();
    },
    setItem() {
      throw new Error();
    },
  }));
  flaky.setItem("x", "saved");
  assert.equal(flaky.getItem("x"), "saved");
  const readOnly = safeStore(() => ({
    getItem: () => "old-token",
    setItem() {
      throw new Error("quota");
    },
  }));
  readOnly.setItem("credential", "new-token");
  assert.equal(readOnly.getItem("credential"), "new-token");
  const backing = new Map<string, string>();
  const normal = safeStore(() => ({
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      backing.set(k, v);
    },
  }));
  normal.setItem("x", "ok");
  assert.equal(normal.getItem("x"), "ok");
  assert.match(roomFailure("unknown game"), /solo/);
  assert.match(roomFailure("another game"), /another game/);
  assert.equal(roomFailure("Link failed"), "Link failed");

  const { root, window } = dom();
  let navigated = "",
    refuse = true;
  const card = landing(root, {
    store: memory,
    navigate: (q) => {
      navigated = q;
    },
    create: async () => {
      if (refuse) throw new Error("unknown game");
      return { code: "EF42AA", token: "new-secret" };
    },
  });
  card.create.click();
  await flush();
  assert.match(card.error.textContent!, /solo/);
  assert.equal(card.create.disabled, false);
  refuse = false;
  assert.equal(
    root.querySelector("input[type=checkbox]"),
    null,
    "Shared TV is chosen in the room, not on the first page",
  );
  card.create.click();
  await flush();
  assert.equal(navigated, "?room=EF42AA");
  assert.equal(
    (session("?room=EF42AA", memory, () => "unused") as { shared: boolean })
      .shared,
    false,
  );
  assert.ok(!root.textContent!.includes("new-secret"));
  card.solo!.click();
  assert.equal(navigated, "?solo=1");
  card.join.input.value = " ab42aa ";
  card.join.button.click();
  assert.equal(navigated, "?room=AB42AA");
  card.join.input.value = "?";
  card.join.input.dispatchEvent(
    Object.assign(new window.Event("keydown"), { key: "Enter" }),
  );
  assert.match(card.error.textContent!, /room code/);
});
