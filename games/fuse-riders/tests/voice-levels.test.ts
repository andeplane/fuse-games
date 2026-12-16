import assert from "node:assert/strict";
import test from "node:test";
import { VoiceLevels } from "../src/online/voice-levels.js";
import { installGlobals } from "./fixtures/rider-dom.js";

test("local and remote speaking indicators share one context and distinguish speech from background noise", (t) => {
  const samples = [128, 131, 132];
  const disconnected: string[] = [];
  let contexts = 0,
    closed = 0,
    running = false;
  class MeterContext {
    constructor() {
      contexts++;
    }
    get state() {
      return running ? "running" : "suspended";
    }
    async resume() {
      running = true;
    }
    async close() {
      running = false;
      closed++;
    }
    createMediaStreamSource() {
      return {
        connect() {},
        disconnect() {
          disconnected.push("source");
        },
      };
    }
    createAnalyser() {
      return {
        getByteTimeDomainData(data: Uint8Array) {
          data.fill(samples.shift()!);
        },
        disconnect() {
          disconnected.push("analyser");
        },
      };
    }
  }
  class Input {
    constructor(readonly tracks: MediaStreamTrack[]) {}
  }
  installGlobals(t, { AudioContext: MeterContext, MediaStream: Input });
  const levels = new VoiceLevels();
  const track = {} as MediaStreamTrack;
  assert.equal(levels.connect(track), undefined);
  levels.resume();
  const local = levels.connect(track);
  levels.resume();
  const remote = levels.connect(track);
  assert.equal(contexts, 1);
  assert.ok(local && remote);
  assert.equal(levels.active(local), false);
  assert.equal(levels.active(remote), false);
  assert.equal(levels.active(remote), true);
  levels.disconnect(local);
  levels.disconnect(remote);
  assert.deepEqual(disconnected, ["source", "analyser", "source", "analyser"]);
  levels.close();
  assert.equal(closed, 1);
  assert.equal(levels.active(remote), false);
});
