import type {
  BrowserPlaytestOptions,
  PlaytestRecordingState,
  PlaytestAccount,
} from "./playtest.js";
import type { installPlaytestGameFocus } from "./playtest-focus.js";
import {
  recorderView,
  bindRecordingSignIn,
  requestSignIn,
  showRecording,
  type RecorderView,
} from "./playtest-controls.js";
import { failure, type PlaytestPage } from "./playtest-page.js";
import {
  PlaytestRequestError,
  json,
  object,
  recordingUpload,
  type createRequests,
} from "./playtest-requests.js";
import {
  startPcmMicrophone,
  type MicrophoneCapture,
  type WavSegment,
} from "./playtest-audio.js";
import {
  createRecordingUploader,
  indexedDbPlaytestOutbox,
  type StoredRecording,
  type StoredSegment,
  type UploadState,
  type PlaytestOutbox,
} from "./playtest-outbox.js";
export class RecorderState {
  recording: StoredRecording | undefined;
  microphone: MicrophoneCapture | undefined;
  stopping: Promise<void> | undefined;
  writes: Promise<void> = Promise.resolve();
  stoppedReason = "";
  disposed = false;
  recorderMounted = false;
  recordingBar: HTMLElement | undefined;
  beginRecording: (() => Promise<void>) | undefined;
  endRecording: (() => Promise<void>) | undefined;
  accessGeneration = 0;
  signedIn = false;
  approvedUid: string | undefined;
  signInConfirmationRequired = false;
  renderRecordingSignIn: (() => void) | undefined;
  retryUploads: (() => void) | undefined;
}
export type Recorder = ReturnType<typeof createRequests> & {
  state: RecorderState;
  options: BrowserPlaytestOptions;
  page: PlaytestPage;
  win: Window;
  gameId: string;
  identity: PlaytestAccount;
  focus: ReturnType<typeof installPlaytestGameFocus>;
  checkAccess(generation: number): Promise<void>;
  requireSignInConfirmation(required: boolean): void;
  publishRecording(change: Partial<PlaytestRecordingState>): void;
};
function newRecording(win: Window, state: RecorderState, gameId: string) {
  const session: StoredRecording = {
    kind: "recording",
    key: win.crypto.randomUUID(),
    id: "",
    ownerUid: state.approvedUid ?? "",
    gameId,
    startedAt: Date.now(),
    savedMs: 0,
    finished: false,
  };
  session.id = session.key;
  return session;
}
function ensureCurrent(state: RecorderState, generation: number) {
  if (state.disposed || generation !== state.accessGeneration)
    throw new Error("Account changed. Start recording again after sign-in.");
}
function checkRecording(
  acknowledgement: Record<string, unknown>,
  session: StoredRecording,
) {
  if (object(acknowledgement.recording).id !== session.id)
    throw new Error(
      "The service did not authorize this recording. Retry before allowing the microphone.",
    );
}
function stopReason(error: unknown, needsConfirmation: boolean) {
  return needsConfirmation
    ? "Confirm your Google sign-in to start recording."
    : error instanceof DOMException && error.name === "NotAllowedError"
      ? "Microphone permission was denied. Allow it in browser settings and try again."
      : failure(error);
}
function unavailable(state: RecorderState, view: RecorderView) {
  return (
    state.microphone ||
    view.start.disabled ||
    state.stopping ||
    view.confirmingSignIn
  );
}
type SessionControls = {
  view: RecorderView;
  store: PlaytestOutbox;
  render(): void;
  retryUploads(): void;
};
function stopSession(env: Recorder, controls: SessionControls): Promise<void> {
  const { view, store, render, retryUploads } = controls;
  const { compact, stop, start, dismiss } = view;
  const { state, publishRecording } = env;
  const { doc } = env.page;
  if (state.stopping) return state.stopping;
  const capture = state.microphone;
  if (!capture) return Promise.resolve();
  stop.disabled = true;
  publishRecording({ busy: true });
  state.stopping = (async () => {
    try {
      await capture.stop();
    } finally {
      // A failed stop still ends this capture: never keep showing
      // "Recording" or stamping reports with a dead microphone's time.
      state.microphone = undefined;
    }
    await state.writes;
    if (state.recording) {
      state.recording = await store.updateRecording(
        state.recording.key,
        (current) => ({ ...current, finished: true }),
      );
    }
    retryUploads();
    if (!state.stoppedReason) state.stoppedReason = "Recording stopped.";
  })()
    .catch((error: unknown) => {
      state.stoppedReason = failure(error);
    })
    .finally(() => {
      const returnFocus = compact.contains(doc.activeElement);
      state.stopping = undefined;
      view.collapsed = false;
      stop.disabled = false;
      stop.hidden = true;
      start.hidden = false;
      dismiss.disabled = false;
      publishRecording({ active: Boolean(state.microphone), busy: false });
      render();
      if (returnFocus) start.focus();
    });
  render();
  return state.stopping;
}

function audioQueue(
  state: RecorderState,
  { store, render, retryUploads }: SessionControls,
  stopRecording: () => Promise<void>,
) {
  let captureStorageFailed = false;
  function received(chunk: WavSegment) {
    const session = state.recording;
    if (!session || captureStorageFailed) return;
    const segment: StoredSegment = {
      ...chunk,
      kind: "segment",
      key: `${session.id}:${chunk.sequence}`,
      recordingId: session.id,
    };
    state.writes = state.writes
      .then(async () => {
        if (captureStorageFailed) return;
        await store.put(segment);
        retryUploads();
      })
      .catch((error: unknown) => {
        captureStorageFailed = true;
        state.stoppedReason = `${failure(error)} The latest unsaved audio could not be retained.`;
        void stopRecording();
        render();
      });
  }

  return {
    received,
    reset() {
      captureStorageFailed = false;
    },
  };
}
function delivery(
  env: Recorder,
  controls: SessionControls,
  stopRecording: () => Promise<void>,
  changed: (status: UploadState) => void,
) {
  const { store, render } = controls;
  const { state, schedule, request } = env;
  return createRecordingUploader({
    store,
    ownerUid: () => state.approvedUid,
    schedule,
    upload: recordingUpload(request, {
      denied(path) {
        if (
          state.recording &&
          path.startsWith(`/api/telemetry/recordings/${state.recording.id}/`)
        ) {
          state.stoppedReason =
            "Recording access changed. Recording stopped; unsent audio remains on this device.";
          void stopRecording();
          render();
        }
      },
      saved(id, endMs) {
        if (state.recording?.id === id)
          state.recording.savedMs = Math.max(state.recording.savedMs, endMs);
      },
    }),
    changed,
  });
}
async function startSession(
  env: Recorder,
  controls: SessionControls,
  actions: {
    updateSignIn(): void;
    stopRecording(): Promise<void>;
    queue: ReturnType<typeof audioQueue>;
  },
) {
  const { stopRecording, updateSignIn, queue } = actions;
  const { view, render, store, retryUploads } = controls;
  const { start, dismiss, stop } = view;
  const {
    state,
    options,
    win,
    gameId,
    focus,
    request,
    publishRecording,
    schedule,
    requireSignInConfirmation,
  } = env;
  if (unavailable(state, view)) return;
  const generation = state.accessGeneration;
  view.pendingStartGeneration = undefined;
  publishRecording({ busy: true });
  queue.reset();
  start.disabled = true;
  updateSignIn();
  dismiss.disabled = true;
  state.stoppedReason = "Checking developer access…";
  render();
  const session = newRecording(win, state, gameId);
  try {
    if (!session.ownerUid)
      throw new Error(
        "Sign in with an approved developer account to record audio.",
      );
    // Authorization succeeds before the microphone is touched; a query flag cannot grant recording access.
    const acknowledgement = object(
      await request(
        "/api/telemetry/recordings",
        json({ id: session.id, gameId, startedAt: session.startedAt }),
        true,
      ),
    );
    checkRecording(acknowledgement, session);
    ensureCurrent(state, generation);
    requireSignInConfirmation(false);
    await store.put(session);
    state.recording = session;
    ensureCurrent(state, generation);
    state.stoppedReason = "Allow microphone access to begin.";
    render();
    state.microphone = await (options.startMicrophone ?? startPcmMicrophone)(
      {
        getUserMedia: (constraints) =>
          win.navigator.mediaDevices.getUserMedia(constraints),
        createContext: () => new AudioContext({ sampleRate: 24000 }),
        createNode: (context, name) => new AudioWorkletNode(context, name),
        connect(context, node, stream) {
          const source = context.createMediaStreamSource(stream);
          source.connect(node);
          node.connect(context.destination);
          return source;
        },
        createUrl: (blob) => URL.createObjectURL(blob),
        revokeUrl: (url) => URL.revokeObjectURL(url),
        schedule,
      },
      queue.received,
      (reason) => {
        state.stoppedReason = reason;
        void stopRecording();
      },
      focus,
    );
    if (state.disposed || generation !== state.accessGeneration) {
      await stopRecording();
      return;
    }
    state.stoppedReason = "";
    stop.hidden = false;
    start.hidden = true;
  } catch (error) {
    const needsConfirmation =
      error instanceof PlaytestRequestError &&
      error.status === 401 &&
      generation === state.accessGeneration;
    if (needsConfirmation) view.pendingStartGeneration = generation;
    state.stoppedReason = stopReason(error, needsConfirmation);
    if (state.recording?.id === session.id) {
      session.finished = true;
      await store.put(session).catch(() => undefined);
      retryUploads();
    }
  } finally {
    start.disabled = false;
    updateSignIn();
    dismiss.disabled = Boolean(state.microphone);
    publishRecording({ active: Boolean(state.microphone), busy: false });
    render();
  }
}
export function mountRecorder(env: Recorder) {
  const { state, options, page, win } = env;
  const { overlays } = page;
  if (state.disposed) return;
  if (state.recorderMounted) {
    if (state.recordingBar && !state.recordingBar.isConnected)
      overlays.append(state.recordingBar);
    return;
  }
  state.recorderMounted = true;
  const view = recorderView(env, {
    begin,
    stopRecording,
    render: () => render(),
    retryUploads: () => void uploader.kick(),
    signIn: () => requestSignIn(env, view, { updateSignIn, begin, render }),
    clearPending() {
      view.pendingStartGeneration = undefined;
    },
  });
  const { status, start, retry } = view;
  const updateSignIn = bindRecordingSignIn(env, view, stopRecording);
  const store =
    options.outbox ??
    (win.indexedDB ? indexedDbPlaytestOutbox(win.indexedDB) : undefined);
  if (!store) {
    status.textContent =
      "Durable browser storage is unavailable. Recording is disabled.";
    start.disabled = true;
    retry.disabled = true;
    updateSignIn();
    return;
  }
  let uploadStatus: UploadState = { pending: 0, savedMs: 0 };
  const render = () => showRecording(view, state, uploadStatus);
  const controls: SessionControls = {
    view,
    store,
    render,
    retryUploads: () => void uploader.kick(),
  };
  const uploader = delivery(env, controls, stopRecording, (status) => {
    uploadStatus = status;
    render();
  });
  state.retryUploads = () => {
    void uploader.kick();
  };
  void uploader.kick();
  const queue = audioQueue(state, controls, stopRecording);
  function begin() {
    return startSession(env, controls, { updateSignIn, stopRecording, queue });
  }
  function stopRecording() {
    return stopSession(env, controls);
  }
  state.beginRecording = begin;
  state.endRecording = stopRecording;
  const refresh = win.setInterval(render, 1000);
  win.addEventListener("online", () => {
    void uploader.kick();
  });
  win.addEventListener("pagehide", () => {
    win.clearInterval(refresh);
    void stopRecording();
    uploader.dispose();
  });
}
