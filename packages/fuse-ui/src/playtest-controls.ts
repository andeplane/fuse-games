import type { Recorder, RecorderState } from "./playtest-recorder.js";
import { INTENT, recordingTime } from "./playtest-page.js";
import type { UploadState } from "./playtest-outbox.js";
interface Actions {
  begin(): Promise<void>;
  stopRecording(): Promise<void>;
  render(): void;
  retryUploads(): void;
  signIn(): void;
  clearPending(): void;
}
export function recorderView({ state, page, win }: Recorder, actions: Actions) {
  const { node, button, doc, overlays } = page;
  const { begin, stopRecording, render } = actions;
  const bar = node("section");
  state.recordingBar = bar;
  bar.className = "fui-playtest-recording";
  bar.dataset.fuiPlaytest = "recording";
  bar.setAttribute("aria-label", "Developer microphone recording");
  const panel = node("div");
  panel.id = "fui-playtest-recording-controls";
  panel.className = "fui-playtest-recording-panel";
  const compact = node("div");
  compact.className = "fui-playtest-recording-compact";
  compact.hidden = true;
  let collapsed = false;
  let gameFrame: HTMLIFrameElement | undefined;
  bar.addEventListener("pointerdown", () => {
    const focused = doc.activeElement;
    if (focused?.tagName === "IFRAME") gameFrame = focused as HTMLIFrameElement;
  });
  // Let focused recording controls receive native activation during play.
  bar.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") event.stopPropagation();
  });
  const title = node("strong", "Microphone recording"),
    status = node(
      "p",
      "Only approved developers can record. Audio is saved in short chunks.",
    ),
    detail = node("p");
  status.setAttribute("role", "status");
  detail.textContent =
    "Saved uploads survive closing this page. Queued audio retries when you return unless recording access changed; an unfinished chunk may be lost.";
  const controls = node("div");
  controls.className = "fui-playtest-actions";
  const signIn = button("Sign in", () => actions.signIn());
  const start = button("Start recording", () => {
    void begin();
  });
  const stop = button("Stop recording", () => {
    void stopRecording();
  });
  stop.hidden = true;
  const retry = button("Retry uploads", () => {
    actions.retryUploads();
  });
  const dismiss = button("Dismiss", () => {
    if (state.microphone) return;
    actions.clearPending();
    try {
      win.sessionStorage.removeItem(INTENT);
    } catch {
      /* No persistent intent to clear. */
    }
    bar.remove();
  });
  const collapse = button("Collapse", (event) => {
    collapsed = true;
    render();
    if (event.detail === 0) expand.focus();
    else if (gameFrame?.isConnected) gameFrame.focus();
    else collapse.blur();
  });
  collapse.hidden = true;
  const expand = button("Recording", (event) => {
    collapsed = false;
    render();
    if (event.detail === 0) collapse.focus();
  });
  expand.setAttribute("aria-controls", panel.id);
  expand.setAttribute("aria-expanded", "false");
  const compactStop = button("Stop", (event) => {
    if (event.detail === 0) expand.focus();
    void stopRecording();
  });
  compactStop.setAttribute("aria-label", "Stop microphone recording");
  compact.append(expand, compactStop);
  controls.append(signIn, start, stop, retry, dismiss, collapse);
  panel.append(title, status, detail, controls);
  bar.append(panel, compact);
  overlays.append(bar);
  return {
    bar,
    panel,
    compact,
    title,
    status,
    signIn,
    start,
    stop,
    retry,
    dismiss,
    collapse,
    expand,
    compactStop,
    get collapsed() {
      return collapsed;
    },
    set collapsed(value: boolean) {
      collapsed = value;
    },
    confirmingSignIn: false,
    pendingStartGeneration: undefined as number | undefined,
  };
}
export type RecorderView = ReturnType<typeof recorderView>;
export function bindRecordingSignIn(
  env: Recorder,
  view: RecorderView,
  stopRecording: () => Promise<void>,
) {
  const { state, identity } = env;
  const { signIn, start, status } = view;
  let accountReady = false;
  function updateSignIn() {
    signIn.textContent = state.signedIn ? "Confirm Google sign-in" : "Sign in";
    signIn.hidden = state.signedIn && !state.signInConfirmationRequired;
    signIn.disabled = !accountReady || view.confirmingSignIn || start.disabled;
  }
  state.renderRecordingSignIn = updateSignIn;
  updateSignIn();
  void identity
    .accountReady()
    .then(() => {
      accountReady = true;
      updateSignIn();
    })
    .catch(() => {
      status.textContent = "Sign-in could not load. Reload the page to retry.";
    });
  identity.watchAccount((user) => {
    view.pendingStartGeneration = undefined;
    if (!user && state.microphone) {
      state.stoppedReason =
        "Signed out. Recording stopped; sign in to retry pending audio.";
      void stopRecording();
    }
  });
  return updateSignIn;
}
export function requestSignIn(
  env: Recorder,
  view: RecorderView,
  actions: { updateSignIn(): void; begin(): Promise<void>; render(): void },
) {
  const { state, identity, checkAccess, requireSignInConfirmation } = env;
  const { signIn, bar } = view;
  const { updateSignIn, begin, render } = actions;
  if (signIn.disabled) return;
  const generation = state.accessGeneration;
  view.confirmingSignIn = true;
  updateSignIn();
  void (
    state.signedIn && identity.reauthenticate
      ? identity.reauthenticate()
      : identity.signIn()
  )
    .then(async () => {
      if (generation === state.accessGeneration) {
        requireSignInConfirmation(false);
        if (!state.approvedUid) await checkAccess(generation);
      }
      if (
        view.pendingStartGeneration === generation &&
        generation === state.accessGeneration &&
        state.approvedUid &&
        bar.isConnected
      ) {
        view.confirmingSignIn = false;
        await begin();
      } else if (generation === state.accessGeneration && state.approvedUid) {
        state.stoppedReason = "";
        render();
      }
    })
    .catch((error: unknown) => {
      state.stoppedReason =
        identity.signInFailure(error) || "Sign-in cancelled.";
      render();
    })
    .finally(() => {
      view.confirmingSignIn = false;
      updateSignIn();
    });
}
export function showRecording(
  view: RecorderView,
  state: RecorderState,
  uploadStatus: UploadState,
) {
  const {
    bar,
    panel,
    compact,
    title,
    status,
    dismiss,
    collapse,
    expand,
    compactStop,
    collapsed,
  } = view;
  const active = Boolean(state.microphone);
  const showCompact = collapsed && (active || Boolean(state.stopping));
  bar.dataset.recording = String(active);
  bar.dataset.collapsed = String(showCompact);
  panel.hidden = showCompact;
  compact.hidden = !showCompact;
  collapse.hidden = !active;
  collapse.disabled = Boolean(state.stopping);
  compactStop.disabled = Boolean(state.stopping);
  dismiss.hidden = active || Boolean(state.stopping);
  const elapsed =
    state.microphone?.offsetMs() ??
    state.recording?.savedMs ??
    uploadStatus.savedMs;
  title.textContent = state.microphone
    ? `Recording microphone · ${recordingTime(elapsed)}`
    : "Microphone recording";
  expand.textContent = active
    ? `Recording ${recordingTime(elapsed)}`
    : "Stopping…";
  status.textContent = [
    state.stoppedReason ||
      (state.microphone ? "Recording" : "Ready when you are."),
    `Saved through ${recordingTime(state.recording?.savedMs ?? uploadStatus.savedMs)}.`,
    `${uploadStatus.pending} pending upload${uploadStatus.pending === 1 ? "" : "s"}.`,
    uploadStatus.error ?? "",
  ]
    .filter(Boolean)
    .join(" ");
}
