import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Window as BrowserWindow } from "happy-dom";
import { installBrowserPlaytest } from "../src/playtest.js";
import {
  playtestInputBlocked,
  registerPlaytestCapture,
} from "../src/playtest-input.js";

function game(captureGameState?: () => string) {
  const browser = new BrowserWindow({ url: "https://example.test/fuseheads/" });
  const window = browser as unknown as Window;
  const document = window.document;
  const requests: unknown[] = [];
  const api = installBrowserPlaytest({
    document,
    window,
    gameId: "fuseheads",
    captureGameState,
    account: {
      async signedInToken() {
        return undefined;
      },
      async accountReady() {},
      async signIn() {},
      signInFailure: () => "",
      watchAccount(listener) {
        listener(undefined);
        return () => {};
      },
    },
    async fetch(input) {
      requests.push(input);
      return Response.json({});
    },
  });
  const dialog = document.querySelector<HTMLDialogElement>(
    ".fui-playtest-report",
  )!;
  const submit = dialog.querySelector<HTMLButtonElement>(
    "button[type=submit]",
  )!;
  const retry = [...dialog.querySelectorAll("button")].find(
    (button) => button.textContent === "Retry screenshot",
  )!;
  const key = (target: EventTarget, repeat = false) => {
    const event = new browser.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "x",
      ctrlKey: true,
      repeat,
    });
    target.dispatchEvent(event as unknown as Event);
    return event.defaultPrevented;
  };
  return {
    api,
    dialog,
    document,
    key,
    requests,
    retry,
    submit,
    close: () => browser.happyDOM.close(),
  };
}

test("a failed screenshot keeps report text editable while gameplay stays blocked through retry", async (t) => {
  const fixture = game(() => JSON.stringify({ level: 3 }));
  const { document, dialog, key, api, retry, submit, requests } = fixture;
  let calls = 0;
  registerPlaytestCapture(document, async () => {
    calls++;
    throw new Error("snapshot unavailable");
  });
  t.after(fixture.close);
  const input = document.createElement("input");
  document.body.append(input);
  assert.equal(key(input), false, "an editable field keeps Cut");
  assert.equal(
    key(document.body, true),
    false,
    "a held shortcut cannot open the report",
  );
  assert.equal(calls, 0);
  assert.equal(key(document.body), true);
  api.openReport();
  assert.equal(calls, 1, "the second open shares the pending report");
  assert.equal(playtestInputBlocked(document), true);
  await setImmediate();
  assert.equal(dialog.open, true);
  assert.match(dialog.textContent!, /Screenshot failed.*snapshot unavailable/);
  assert.equal(
    dialog.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked,
    true,
  );
  const text = dialog.querySelector("textarea")!;
  text.value = "The arena froze";
  assert.equal(submit.disabled, true);
  retry.click();
  assert.equal(playtestInputBlocked(document), true);
  await setImmediate();
  assert.equal(calls, 2);
  assert.equal(text.value, "The arena froze");
  assert.equal(dialog.open, true);
  assert.equal(submit.disabled, true);
  assert.deepEqual(requests, []);
  dialog.close();
  await setImmediate();
  assert.equal(playtestInputBlocked(document), false);
});

test("broken game state capture is optional and never exposes a stale attachment", async (t) => {
  let failed = false;
  const fixture = game(() => {
    if (failed) throw new Error("unsupported scene");
    return "{}";
  });
  const { api, document, dialog } = fixture;
  registerPlaytestCapture(document, async () => {
    throw new Error("no image");
  });
  t.after(fixture.close);
  const choice = dialog.querySelector<HTMLElement>(".fui-playtest-state")!;
  api.openReport();
  await setImmediate();
  assert.equal(choice.hidden, false);
  dialog.querySelector("textarea")!.value = "First scene";
  dialog.close();
  failed = true;
  api.openReport();
  await setImmediate();
  assert.equal(dialog.open, true);
  assert.equal(choice.hidden, true);
  assert.equal(choice.querySelector("input")!.checked, false);
  assert.equal(dialog.querySelector("textarea")!.value, "");
  assert.match(dialog.textContent!, /No microphone recording attached/);
});
