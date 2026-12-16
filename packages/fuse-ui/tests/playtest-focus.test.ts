import assert from "node:assert/strict";
import test from "node:test";
import {
  PLAYTEST_GAME_FOCUS,
  installPlaytestGameFocus,
} from "../src/playtest-focus.js";

const origin = "https://example.test";
const knownGames = new Set(["desktop", "fuseheads", "dice"]);
function desktop() {
  const frames: unknown[] = [];
  const notifications: string[] = [];
  const target = new EventTarget();
  const window = Object.assign(target, {
    self: target,
    top: target,
    location: { origin },
  }) as unknown as Window;
  const document = { querySelectorAll: () => frames } as unknown as Document;
  const focus = installPlaytestGameFocus({
    document,
    window,
    gameId: "desktop",
    knownGames,
    changed: (id) => notifications.push(id),
  });
  function announce(source: unknown, gameId: string, from = origin) {
    target.dispatchEvent(
      Object.assign(new Event("message"), {
        origin: from,
        source,
        data: { type: PLAYTEST_GAME_FOCUS, gameId },
      }),
    );
  }
  return { frames, notifications, window, focus, announce };
}

test("desktop attributes input only to the current same-origin frame and only once per transition", () => {
  const { frames, notifications, window, focus, announce } = desktop();
  const first = { location: { origin, pathname: "/fuseheads/" } };
  const replacement = { location: { origin, pathname: "/dice/" } };
  const other = "https://unrelated.test";
  const foreign = { location: { origin: other, pathname: "/fuseheads/" } };
  frames.push(
    {
      get contentWindow() {
        throw new Error("cross origin");
      },
    },
    { contentWindow: foreign },
    { contentWindow: first },
  );
  const updates: string[] = [];
  const unsubscribe = focus.subscribe((id) => updates.push(id));
  announce(first, "fuseheads", other);
  announce(first, "dice");
  announce(foreign, "fuseheads");
  announce(window, "unknown");
  assert.equal(focus.current(), "desktop");
  assert.deepEqual(notifications, []);
  announce(first, "fuseheads");
  announce(first, "fuseheads");
  frames.splice(0, frames.length, { contentWindow: replacement });
  announce(replacement, "dice");
  announce(first, "fuseheads");
  assert.equal(focus.current(), "dice");
  unsubscribe();
  announce(window, "desktop");
  assert.deepEqual(updates, ["fuseheads", "dice"]);
  assert.deepEqual(notifications, [...updates, "desktop"]);
});

test("embedded input announces focus to the desktop without flooding it on held keys", () => {
  const calls: unknown[] = [];
  const target = new EventTarget();
  const top = { postMessage: (...args: unknown[]) => calls.push(args) };
  const window = Object.assign(target, {
    self: target,
    top,
    location: { origin },
  }) as unknown as Window;
  const document = new EventTarget() as Document;
  const focus = installPlaytestGameFocus({
    window,
    document,
    knownGames,
    gameId: "fuseheads",
    changed: () => assert.fail("only the desktop switches attribution"),
  });
  document.dispatchEvent(new Event("pointerdown"));
  for (const repeat of [false, true, true])
    document.dispatchEvent(Object.assign(new Event("keydown"), { repeat }));
  target.dispatchEvent(new Event("focus"));
  assert.equal(focus.current(), "fuseheads");
  assert.deepEqual(
    calls,
    Array(3).fill([{ type: PLAYTEST_GAME_FOCUS, gameId: "fuseheads" }, origin]),
  );
});
