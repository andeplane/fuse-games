import assert from "node:assert/strict";
import test from "node:test";
import { VoiceChat } from "../src/online/voice-chat.js";
import { installGlobals, riderDom } from "./fixtures/rider-dom.js";

function device() {
  const requests: MediaStreamConstraints[] = [];
  const closed: string[] = [];
  const microphone = Object.assign(new EventTarget(), {
    enabled: false,
    readyState: "live",
    stop: () => closed.push("audio"),
  });
  const mediaDevices = Object.assign(new EventTarget(), {
    async getUserMedia(options: MediaStreamConstraints) {
      requests.push(options);
      if (requests.length === 1)
        return {
          getAudioTracks: () => [],
          getTracks: () => [{ stop: () => closed.push("unusable") }],
        };
      return { getAudioTracks: () => [microphone] };
    },
  });
  return { requests, closed, microphone, mediaDevices };
}

const deskCapture: MediaStreamConstraints = {
  video: false,
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    deviceId: { exact: "desk" },
  },
};

test("a failed microphone selection releases every unused track before a retry", async (t) => {
  riderDom(t);
  const { requests, closed, microphone, mediaDevices } = device();
  installGlobals(t, { navigator: { mediaDevices } });
  const chat = new VoiceChat();
  try {
    chat.setRoster("me", []);
    assert.deepEqual(requests, []);
    await chat.session.microphone();
    assert.deepEqual(closed, ["unusable"]);
    assert.equal(chat.indicator("me"), "MIC OFF");
    assert.match(
      chat.controls.querySelector('[role="status"]')!.textContent!,
      /unavailable/,
    );
    await chat.session.microphone("desk");
    assert.deepEqual(requests[1], deskCapture);
    assert.equal(chat.indicator("me"), "MIC ON");
    assert.equal(microphone.enabled, true);
    microphone.dispatchEvent(new Event("ended"));
    assert.equal(microphone.enabled, false);
    assert.deepEqual(closed, ["unusable", "audio"]);
    assert.match(
      chat.controls.querySelector('[role="status"]')!.textContent!,
      /disconnected/,
    );
  } finally {
    chat.close();
  }
});
