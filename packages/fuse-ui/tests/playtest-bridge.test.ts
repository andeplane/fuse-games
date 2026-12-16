import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Window as BrowserWindow } from "happy-dom";
import {
  installBrowserPlaytest,
  type PlaytestRecordingState,
} from "../src/playtest.js";
import { registerPlaytestCapture } from "../src/playtest-input.js";

const origin = "https://example.test";
const other = "https://elsewhere.test";
const recordingId = "70450aa6-79e2-4bd3-8d30-e738e50f519b";
type Envelope = { type: string; nonce?: string };

function embeddedGame() {
  const browser = new BrowserWindow({ url: origin + "/fuseheads/?record" });
  const window = browser as unknown as Window;
  const document = window.document;
  const sent: Envelope[] = [];
  const desktop = {
    postMessage(message: Envelope, target: string) {
      assert.equal(target, origin);
      sent.push(message);
    },
  };
  Object.defineProperty(window, "top", { value: desktop });
  const api = installBrowserPlaytest({ document, window, gameId: "fuseheads" });
  registerPlaytestCapture(document, async () => {
    throw new Error("frame unavailable");
  });
  function notify(data: object, source: object = desktop, from = origin) {
    const message = new browser.MessageEvent("message", { origin: from, data });
    Object.defineProperty(message, "source", { value: source });
    browser.dispatchEvent(message);
  }
  return {
    api,
    sent,
    notify,
    desktop,
    dialog: document.querySelector<HTMLDialogElement>(".fui-playtest-report")!,
    close: () => browser.happyDOM.close(),
  };
}

test("only complete recording status from this desktop enables forwarding a recording action", (t) => {
  const { sent, api, notify, desktop, close } = embeddedGame();
  t.after(close);
  const seen: PlaytestRecordingState[] = [];
  const stop = api.watchRecording((state) => seen.push(state));
  assert.deepEqual(
    sent.map((x) => x.type),
    [
      "fuse-playtest-recording-state-request",
      "fuse-playtest-recording-request",
    ],
  );
  const enabled = { available: true, active: false, busy: false };
  const message = { type: "fuse-playtest-recording-state", state: enabled };
  notify(message, {}, origin);
  notify(message, desktop, other);
  notify({ ...message, state: { available: true } });
  api.toggleRecording();
  assert.equal(sent.length, 2);
  assert.equal(seen.length, 1);
  notify(message);
  assert.deepEqual(seen.at(-1), enabled);
  api.toggleRecording();
  assert.deepEqual(sent.at(-1), { type: "fuse-playtest-recording-toggle" });
  stop();
  notify({ ...message, state: { ...enabled, busy: true } });
  api.toggleRecording();
  assert.equal(seen.length, 2);
  assert.equal(sent.length, 3);
});

test("a report uses its own desktop timestamp and ignores stale, foreign and invalid context", async (t) => {
  const { sent, api, notify, desktop, dialog, close } = embeddedGame();
  t.after(close);
  api.openReport();
  const request = sent.at(-1)!;
  assert.equal(request.type, "fuse-playtest-context-request");
  assert.ok(request.nonce);
  const message = {
    type: "fuse-playtest-context",
    nonce: request.nonce,
    context: { recordingId, offsetMs: 65000 },
  };
  notify(message, {}, origin);
  notify(message, desktop, other);
  notify({ ...message, nonce: recordingId });
  await setImmediate();
  assert.equal(dialog.open, false);
  notify(message);
  await setImmediate();
  assert.equal(dialog.open, true);
  assert.match(dialog.textContent!, /Recording timestamp: 1:05/);
  dialog.close();
  api.openReport();
  const second = sent.at(-1)!;
  assert.notEqual(second.nonce, request.nonce);
  notify(message);
  notify({
    ...message,
    nonce: second.nonce,
    context: { recordingId, offsetMs: -1 },
  });
  await setImmediate();
  assert.equal(dialog.open, true);
  assert.match(dialog.textContent!, /No microphone recording attached/);
});
