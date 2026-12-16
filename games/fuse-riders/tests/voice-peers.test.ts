import assert from "node:assert/strict";
import test from "node:test";
import { VoiceChat } from "../src/online/voice-chat.js";
import { riderDom, installGlobals } from "./fixtures/rider-dom.js";

function answerPeer(chat: VoiceChat) {
  const receiver = { track: { kind: "audio" } };
  const audio = {
    receiver,
    direction: "recvonly",
    sender: { async replaceTrack() {} },
  };
  const video = {
    receiver: { track: { kind: "video" } },
    direction: "recvonly",
  };
  const pc = Object.assign(new EventTarget(), {
    getTransceivers: () => [video, audio],
  });
  chat.attach("remote", pc as unknown as RTCPeerConnection, false);
  chat.answer("remote");
  assert.equal(audio.direction, "sendrecv");
  assert.equal(video.direction, "recvonly");
  assert.equal(
    chat.receive("remote", { type: "voice", version: 1, state: "live" }),
    true,
  );
}

function remoteControls(chat: VoiceChat) {
  return {
    sound: () =>
      document.querySelector<HTMLAudioElement>(
        'audio[data-voice-peer="remote"]',
      )!,
    control: () =>
      chat.controls.querySelector<HTMLButtonElement>(
        '[data-peer="remote"] button',
      )!,
  };
}

function silenceAndRenamePeer(chat: VoiceChat) {
  chat.setRoster("local", [{ id: "remote", name: "Bo" }]);
  const { sound, control } = remoteControls(chat);
  answerPeer(chat);
  const original = sound();
  assert.ok(original.muted);
  chat.session.listen();
  assert.equal(original.muted, false);
  const mute = control();
  assert.equal(mute.getAttribute("aria-label"), "Silence Bo");
  mute.click();
  assert.equal(original.muted, true);
  assert.equal(chat.indicator("remote"), "SILENCED");
  chat.setRoster("local", [{ id: "remote", name: "Ada" }]);
  assert.equal(control(), mute);
  assert.equal(mute.getAttribute("aria-label"), "Unsilence Ada");
  return { sound, control, original };
}

test("a silenced room device stays silent on reconnect, even after a rider name change", (t) => {
  riderDom(t);
  installGlobals(t, { navigator: { mediaDevices: new EventTarget() } });
  const chat = new VoiceChat();
  try {
    const { sound, control, original } = silenceAndRenamePeer(chat);
    answerPeer(chat);
    assert.equal(original.isConnected, false);
    assert.equal(sound().muted, true);
    assert.equal(control().getAttribute("aria-pressed"), "true");
    control().click();
    assert.equal(sound().muted, false);
    chat.session.setDeafened(true);
    assert.equal(sound().muted, true);
    chat.reset();
    assert.equal(control(), null);
    assert.equal(sound(), null);
  } finally {
    chat.close();
  }
});
