import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { VoiceControls } from "../src/online/voice-controls.js";
import { VoiceSession } from "../src/online/voice-session.js";
import { installGlobals, riderDom } from "./fixtures/rider-dom.js";

function track() {
  const audio = Object.assign(new EventTarget(), {
    enabled: false,
    readyState: "live",
    stop() {
      this.readyState = "ended";
    },
  });
  return audio as unknown as MediaStreamTrack;
}
function panel(
  t: TestContext,
  capture: (id: string) => Promise<MediaStreamTrack>,
) {
  riderDom(t);
  installGlobals(t, {
    navigator: {
      mediaDevices: {
        getUserMedia: () => assert.fail("use the session capture callback"),
      },
    },
  });
  const controls = new VoiceControls();
  const session: VoiceSession<MediaStreamTrack> = new VoiceSession(
    capture,
    () => controls.render(session),
  );
  t.after(() => session.close());
  const levels: number[] = [];
  let unlocks = 0;
  controls.bind(
    session,
    () => unlocks++,
    (level) => levels.push(level),
  );
  controls.render(session);
  return { controls, session, levels, unlocks: () => unlocks };
}

test("listen-only retries playback without capturing and a cancelled mic prompt stays muted", async (t) => {
  let grant!: (track: MediaStreamTrack) => void;
  const permission = new Promise<MediaStreamTrack>((resolve) => {
    grant = resolve;
  });
  const stream = track();
  let requests = 0;
  const { controls, session, levels, unlocks } = panel(t, () => {
    requests++;
    return permission;
  });
  controls.listen.click();
  controls.retry.click();
  assert.equal(unlocks(), 2);
  assert.equal(requests, 0);
  assert.equal(controls.button.textContent, "MIC OFF");
  const volume = controls.controls.querySelector("input")!;
  volume.value = "35";
  volume.dispatchEvent(new document.defaultView!.Event("input"));
  assert.deepEqual(levels, [0.35]);
  controls.mute.click();
  assert.equal(requests, 1);
  assert.equal(controls.mute.textContent, "CANCEL MIC");
  assert.equal(controls.devices.disabled, true);
  controls.mute.click();
  grant(stream);
  await permission;
  assert.equal(stream.readyState, "ended");
  assert.equal(session.track, undefined);
  assert.equal(controls.devices.disabled, false);
  controls.leave.click();
  assert.equal(session.state, "off");
});

test("changing microphone keeps explicit mute through deafen and only unmutes the replacement", async (t) => {
  const tracks: MediaStreamTrack[] = [];
  const used: string[] = [];
  const { controls } = panel(t, async (id) => {
    used.push(id);
    const next = track();
    tracks.push(next);
    return next;
  });
  for (const id of ["first", "second"]) {
    const option = document.createElement("option");
    option.value = id;
    controls.devices.append(option);
  }
  controls.devices.value = "first";
  controls.join.click();
  await Promise.resolve();
  assert.equal(controls.button.textContent, "MIC ON");
  assert.equal(tracks[0]!.enabled, true);
  controls.mute.click();
  controls.devices.value = "second";
  controls.devices.dispatchEvent(new document.defaultView!.Event("change"));
  await Promise.resolve();
  assert.deepEqual(used, ["first", "second"]);
  assert.equal(tracks[0]!.readyState, "ended");
  assert.equal(tracks[1]!.enabled, false);
  controls.deafen.click();
  assert.equal(controls.mute.disabled, true);
  assert.equal(controls.deafen.getAttribute("aria-pressed"), "true");
  controls.deafen.click();
  assert.equal(tracks[1]!.enabled, false);
  controls.mute.click();
  assert.equal(tracks[1]!.enabled, true);
  controls.leave.click();
  assert.equal(tracks[1]!.readyState, "ended");
});
