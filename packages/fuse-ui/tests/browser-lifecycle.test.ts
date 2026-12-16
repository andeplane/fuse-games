import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Window as BrowserWindow } from "happy-dom";
import { browserGameBridge, DESKTOP_CHANNEL } from "../src/desktop-bridge.js";
import { mountAttract } from "../src/attract.js";

test("a closed desktop game cannot reconnect on a late parent window message", (t) => {
  const origin = "https://example.test";
  const browser = new BrowserWindow({ url: origin + "/dice/" });
  t.after(() => browser.happyDOM.close());
  const win = browser as unknown as Window;
  const sent: unknown[] = [];
  const parent = {
    postMessage(message: unknown, target: string) {
      assert.equal(target, origin);
      sent.push(message);
    },
  };
  Object.defineProperty(win, "parent", { value: parent });
  const bridge = browserGameBridge(win, "dice", async () =>
    assert.fail("No invitation expected"),
  );
  const connect = (sender: string) => {
    const message = new browser.Event("message");
    Object.assign(message, {
      source: parent,
      origin: sender,
      data: { channel: DESKTOP_CHANNEL, type: "connect", session: "first" },
    });
    browser.dispatchEvent(message);
  };
  bridge.setRoom("AB42AA");
  connect("https://elsewhere.test");
  assert.equal(bridge.openFriends(), false);
  connect(origin);
  assert.equal(bridge.openFriends(), true);
  assert.deepEqual(sent.at(-1), {
    channel: DESKTOP_CHANNEL,
    type: "friends",
    session: "first",
  });
  bridge.dispose();
  const before = sent.length;
  connect(origin);
  assert.equal(bridge.openFriends(), false);
  assert.equal(sent.length, before);
});

test("the menu background pauses on visibility change and releases its pending frame on disposal", async (t) => {
  const browser = new BrowserWindow();
  t.after(() => browser.happyDOM.close());
  const win = browser as unknown as Window;
  const root = win.document.createElement("section");
  win.document.body.append(root);
  const paused: boolean[] = [],
    cancelled: number[] = [];
  const show = (visible: boolean) => {
    Object.defineProperty(win.document, "hidden", {
      value: !visible,
      configurable: true,
    });
    browser.document.dispatchEvent(new browser.Event("visibilitychange"));
  };
  show(true);
  t.mock.method(win, "requestAnimationFrame", () => 17);
  t.mock.method(win, "cancelAnimationFrame", (id: number) =>
    cancelled.push(id),
  );
  let disposed = 0;
  const release = mountAttract(root, () => ({
    advance() {},
    render() {},
    tick: () => 0,
    pause: (value) => paused.push(value),
    dispose() {
      disposed++;
    },
  }));
  await setImmediate();
  show(false);
  show(true);
  assert.deepEqual(paused, [false, true, false]);
  release();
  release();
  show(false);
  assert.deepEqual(paused, [false, true, false]);
  assert.equal(disposed, 1);
  assert.deepEqual(cancelled, [17]);
});
