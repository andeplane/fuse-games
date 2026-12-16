import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { browserQrScanner } from "../src/qr-scan.js";
import { manualTimers, page } from "./dom-fixture.js";

function camera() {
  const { document } = page();
  const timers = manualTimers();
  const video = document.createElement("video");
  video.play = async () => {};
  const opened: MediaStreamConstraints[] = [];
  let stopped = 0;
  const stream = {
    getTracks: () => [{ stop: () => stopped++ }],
  } as unknown as MediaStream;
  const host = {
    ...timers,
    document,
    navigator: {
      mediaDevices: {
        async getUserMedia(options: MediaStreamConstraints) {
          opened.push(options);
          return stream;
        },
      },
    },
  };
  return { host, video, timers, opened, stopped: () => stopped };
}

test("a missed QR frame retries after 120ms, then stops the camera and polling exactly once", async () => {
  const { host, video, timers, opened, stopped } = camera();
  let calls = 0;
  const native = {
    ...host,
    BarcodeDetector: class {
      async detect() {
        if (++calls === 1) throw new Error("blurred frame");
        return [{ rawValue: "AB42" }];
      }
    },
  };
  const scanner = browserQrScanner(native)!;
  const results: string[] = [];
  const stop = await scanner.start(video, (text) => results.push(text));
  await setImmediate();
  assert.deepEqual(opened, [
    { audio: false, video: { facingMode: { ideal: "environment" } } },
  ]);
  assert.equal(video.playsInline, true);
  assert.equal(video.muted, true);
  assert.deepEqual(timers.pending(), [120]);
  assert.deepEqual(results, []);
  timers.runAll();
  await setImmediate();
  assert.deepEqual(results, ["AB42"]);
  assert.deepEqual(timers.pending(), [120]);
  stop();
  stop();
  assert.equal(stopped(), 1);
  assert.deepEqual(timers.pending(), []);
  assert.equal(video.srcObject, null);
});

test("an in-flight detector result cannot rejoin a room after scanning has closed", async () => {
  const { host, video, timers, stopped } = camera();
  let resolve!: (text: { rawValue: string }[]) => void;
  const result = new Promise<{ rawValue: string }[]>((done) => {
    resolve = done;
  });
  const native = {
    ...host,
    BarcodeDetector: class {
      detect() {
        return result;
      }
    },
  };
  const results: string[] = [];
  const stop = await browserQrScanner(native)!.start(video, (text) =>
    results.push(text),
  );
  stop();
  resolve([{ rawValue: "LATE" }]);
  await setImmediate();
  assert.deepEqual(results, []);
  assert.equal(stopped(), 1);
  assert.deepEqual(timers.pending(), []);
});

test("failure to play the camera preview releases the stream before rejecting", async () => {
  const { host, video, stopped } = camera();
  video.play = async () => {
    throw new Error("Playback denied");
  };
  await assert.rejects(
    browserQrScanner(host)!.start(video, () => {}),
    /Playback denied/,
  );
  assert.equal(stopped(), 1);
  assert.equal(video.srcObject, null);
});
