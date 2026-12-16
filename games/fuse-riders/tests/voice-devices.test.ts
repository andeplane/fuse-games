import assert from "node:assert/strict";
import test from "node:test";
import { VoiceControls } from "../src/online/voice-controls.js";
import { VoiceSession } from "../src/online/voice-session.js";
import { installGlobals, riderDom } from "./fixtures/rider-dom.js";

// The browser's Option constructor is global. Use its argument types with the isolated test document.
function option(
  ...[label = "", value = label]: ConstructorParameters<typeof Option>
) {
  const item = document.createElement("option");
  item.textContent = label;
  item.value = value;
  return item;
}
const audio = (deviceId: string, label = "") => ({
  kind: "audioinput",
  deviceId,
  label,
});

test("microphone refresh keeps the latest list and falls back to the system device after removal", async (t) => {
  riderDom(t);
  let first!: (rows: ReturnType<typeof audio>[]) => void;
  const delayed = new Promise<ReturnType<typeof audio>[]>((resolve) => {
    first = resolve;
  });
  const updates = [
    delayed,
    Promise.resolve([
      audio("default"),
      audio(""),
      audio("aux", "Headset"),
      audio("desk"),
      { kind: "audiooutput", deviceId: "speaker" },
    ]),
    Promise.resolve([audio("desk")]),
    Promise.resolve([]),
  ];
  installGlobals(t, {
    Option: option,
    navigator: { mediaDevices: { enumerateDevices: () => updates.shift()! } },
  });
  const panel = new VoiceControls();
  const session = new VoiceSession<MediaStreamTrack>(
    async () => assert.fail("listing devices must not start a recording"),
    () => {},
  );
  const old = panel.refreshDevices(session);
  await panel.refreshDevices(session);
  panel.devices.value = "aux";
  first([audio("stale")]);
  await old;
  assert.equal(panel.devices.value, "aux");
  assert.deepEqual(
    Array.from(panel.devices.options, (opt) => [opt.value, opt.textContent]),
    [
      ["", "System default"],
      ["aux", "Headset"],
      ["desk", "Microphone 2"],
    ],
  );
  await panel.refreshDevices(session);
  assert.equal(panel.devices.value, "");
  const pending = panel.refreshDevices(session);
  session.close();
  await pending;
  assert.equal(
    panel.devices.options.length,
    2,
    "a late enumeration must not change the closed panel",
  );
});
