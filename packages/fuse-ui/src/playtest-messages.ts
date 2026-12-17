import { INTENT, UUID, type RecordingContext } from "./playtest-page.js";
import { object } from "./playtest-requests.js";
import type { PlaytestRecordingState } from "./playtest.js";
interface RecordingBridge {
  ownsMicrophone: boolean;
  readonly recordingState: PlaytestRecordingState;
  toggleRecording(): void;
  mountRecording(): void;
  context(): RecordingContext | undefined;
  publishRecording(state: PlaytestRecordingState): void;
}
function hostMessage(
  win: Window,
  doc: Document,
  bridge: RecordingBridge,
  event: MessageEvent<unknown>,
) {
  const { context, toggleRecording, mountRecording } = bridge;
  if (
    event.origin !== win.location.origin ||
    !event.source ||
    !event.data ||
    typeof event.data !== "object"
  )
    return;
  const data = event.data as { type?: unknown; nonce?: unknown };
  const knownFrame = [...doc.querySelectorAll("iframe")].some(
    (frame) => frame.contentWindow === event.source,
  );
  if (!knownFrame) return;
  if (data.type === "fuse-playtest-recording-state-request") {
    (event.source as Window).postMessage(
      { type: "fuse-playtest-recording-state", state: bridge.recordingState },
      win.location.origin,
    );
    return;
  }
  if (data.type === "fuse-playtest-recording-toggle") {
    toggleRecording();
    return;
  }
  if (data.type === "fuse-playtest-recording-request") {
    try {
      win.sessionStorage.setItem(INTENT, "1");
    } catch {
      /* This prompt still requires explicit consent. */
    }
    mountRecording();
    return;
  }
  if (
    data.type !== "fuse-playtest-context-request" ||
    typeof data.nonce !== "string" ||
    !UUID.test(data.nonce)
  )
    return;
  (event.source as Window).postMessage(
    {
      type: "fuse-playtest-context",
      nonce: data.nonce,
      context: context(),
    },
    win.location.origin,
  );
}
function childMessage(
  win: Window,
  bridge: RecordingBridge,
  event: MessageEvent<unknown>,
) {
  const { publishRecording } = bridge;
  if (event.origin !== win.location.origin || event.source !== win.top) return;
  const data = object(event.data);
  const state = object(data.state);
  if (
    data.type === "fuse-playtest-recording-state" &&
    typeof state.available === "boolean" &&
    typeof state.active === "boolean" &&
    typeof state.busy === "boolean"
  )
    publishRecording({
      available: state.available,
      active: state.active,
      busy: state.busy,
    });
}
export function installRecordingBridge(
  win: Window,
  doc: Document,
  bridge: RecordingBridge,
) {
  // Only the top page responds; report text and audio never travel over this bridge.
  if (bridge.ownsMicrophone)
    win.addEventListener("message", (event) =>
      hostMessage(win, doc, bridge, event),
    );
  else
    win.addEventListener("message", (event) =>
      childMessage(win, bridge, event),
    );
}
