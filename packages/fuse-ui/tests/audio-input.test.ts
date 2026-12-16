import assert from "node:assert/strict";
import test from "node:test";
import {
  bindAudioInput,
  browserAudioDependencies,
  createGameAudio,
} from "../src/game-audio.js";
import { createAudioRig } from "../src/game-audio-fake.js";
import { createMemoryStorage } from "../src/safe-storage.js";
import { event, page } from "./dom-fixture.js";

test("a gamepad unlock survives a hide and restore, then disposal detaches both listeners", (t) => {
  const { document, window } = page();
  const rig = createAudioRig();
  const audio = createGameAudio(rig.deps);
  const unlock = t.mock.method(audio, "unlock");
  const stop = bindAudioInput(audio, document, window as unknown as Window);
  const clock = audio.clock();
  assert.ok(clock);
  assert.equal(clock.running, false);
  window.dispatchEvent(event(window, "gamepadconnected"));
  assert.equal(clock.running, true);
  const visibility = (hidden: boolean) => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: hidden,
    });
    document.dispatchEvent(event(window, "visibilitychange"));
  };
  visibility(true);
  assert.equal(clock.running, false);
  visibility(false);
  assert.equal(clock.running, true);
  const previous = unlock.mock.callCount();
  assert.ok(previous > 0);
  stop();
  window.dispatchEvent(event(window, "gamepadconnected"));
  assert.equal(unlock.mock.callCount(), previous);
  visibility(true);
  assert.equal(clock.running, true);
});

test("an engine without a Web Audio context remains silent across browser gestures", () => {
  const { document, window } = page();
  const deps = browserAudioDependencies(createMemoryStorage());
  const audio = createGameAudio(deps);
  const stop = bindAudioInput(audio, document, window as unknown as Window);
  for (const type of ["pointerdown", "touchend", "click"])
    document.dispatchEvent(event(window, type));
  assert.equal(audio.clock(), undefined);
  assert.ok(audio.context);
  assert.equal(audio.context(), undefined);
  stop();
});
