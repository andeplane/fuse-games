import * as account from "./browser-account.js";
import { PORTAL_GAMES } from "./portal.js";
import { installPlaytestGameFocus } from "./playtest-focus.js";
import { RecordingAccess } from "./playtest-access.js";
import { installRecordingBridge } from "./playtest-messages.js";
import {
  INTENT,
  mountOverlays,
  recordingRequested,
  type RecordingContext,
} from "./playtest-page.js";
export { recordingTime, recordingRequested } from "./playtest-page.js";
import { PlaytestReport } from "./playtest-report.js";
import { RecorderState, mountRecorder } from "./playtest-recorder.js";
import type { startPcmMicrophone } from "./playtest-audio.js";
import {
  indexedDbPlaytestOutbox,
  type PlaytestOutbox,
} from "./playtest-outbox.js";
export interface BrowserPlaytestOptions {
  document: Document;
  window: Window;
  gameId: string;
  base?: string;
  apiOrigin?: string;
  /** FuseOS owns the microphone, while each game's frame owns its report UI. */
  recordingOnly?: boolean;
  captureGameState?: () => string | undefined;
  /** Browser capabilities supplied by the composition root or typed test adapters. */
  account?: PlaytestAccount;
  outbox?: PlaytestOutbox;
  startMicrophone?: typeof startPcmMicrophone;
  fetch?: typeof fetch;
}
export type PlaytestAccount = Pick<
  typeof account,
  "signedInToken" | "watchAccount" | "accountReady" | "signIn" | "signInFailure"
> &
  Partial<Pick<typeof account, "reauthenticate">>;
export interface PlaytestRecordingState {
  available: boolean;
  active: boolean;
  busy: boolean;
}
export interface BrowserPlaytest {
  openReport(): void;
  toggleRecording(): void;
  watchRecording(changed: (state: PlaytestRecordingState) => void): () => void;
}
const installed = new WeakMap<Document, BrowserPlaytest>();
function resumeRecording(
  win: Window,
  state: RecorderState,
  mountRecording: () => void,
) {
  let stored: string | null = null;
  try {
    stored = win.sessionStorage.getItem(INTENT);
  } catch {
    /* An explicit URL still works when session storage is refused. */
  }
  const intent = recordingRequested(win.location.search, stored);
  if (intent) {
    try {
      win.sessionStorage.setItem(INTENT, "1");
    } catch {
      /* Keep this page's explicit opt-in. */
    }
    mountRecording();
  } else if (win.indexedDB) {
    // Upload recovery is independent of whether the recording prompt was dismissed.
    void indexedDbPlaytestOutbox(win.indexedDB)
      .list()
      .then((items) => {
        if (
          !state.disposed &&
          items.some(
            (item) =>
              item.kind === "segment" ||
              (item.kind === "recording" && item.finished),
          )
        )
          mountRecording();
      })
      .catch(() => undefined);
  }
}
function requestRecordingFromHost(win: Window) {
  win.top?.postMessage(
    { type: "fuse-playtest-recording-state-request" },
    win.location.origin,
  );
  if (recordingRequested(win.location.search, null)) {
    // An embedded game can request the visible prompt, but only its desktop may own the microphone.
    win.top?.postMessage(
      { type: "fuse-playtest-recording-request" },
      win.location.origin,
    );
  }
}

function recordingChanges(win: Window, doc: Document, ownsMicrophone: boolean) {
  let recordingState: PlaytestRecordingState = {
    available: false,
    active: false,
    busy: false,
  };
  const recordingListeners = new Set<(state: PlaytestRecordingState) => void>();
  function publishRecording(change: Partial<PlaytestRecordingState>) {
    recordingState = { ...recordingState, ...change };
    for (const changed of recordingListeners) changed({ ...recordingState });
    if (ownsMicrophone)
      for (const frame of doc.querySelectorAll("iframe"))
        frame.contentWindow?.postMessage(
          { type: "fuse-playtest-recording-state", state: recordingState },
          win.location.origin,
        );
  }
  return {
    publishRecording,
    get recordingState() {
      return recordingState;
    },
    watchRecording(changed: (state: PlaytestRecordingState) => void) {
      recordingListeners.add(changed);
      changed({ ...recordingState });
      return () => {
        recordingListeners.delete(changed);
      };
    },
  };
}
export function installBrowserPlaytest(
  options: BrowserPlaytestOptions,
): BrowserPlaytest {
  const { document: doc, window: win, gameId } = options;
  const previous = installed.get(doc);
  if (previous) return previous;
  const identity = options.account ?? account;
  const page = mountOverlays(doc);
  const state = new RecorderState();

  const ownsMicrophone = win.top === win.self;
  const changes = recordingChanges(win, doc, ownsMicrophone);
  const { publishRecording } = changes;
  const {
    request,
    schedule,
    requireSignInConfirmation,
    checkAccess,
    watchAccess,
  } = new RecordingAccess(options, state, identity, changes);
  const context = (): RecordingContext | undefined =>
    state.recording && state.microphone
      ? {
          recordingId: state.recording.id,
          offsetMs: state.microphone.offsetMs(),
        }
      : undefined;
  const focus = installPlaytestGameFocus({
    document: doc,
    window: win,
    gameId,
    knownGames: new Set([
      gameId,
      "dice",
      ...PORTAL_GAMES.map((game) => game.id),
    ]),
    changed: () => undefined,
  });

  installRecordingBridge(win, doc, {
    ownsMicrophone,
    context,
    toggleRecording,
    mountRecording,
    publishRecording,
    get recordingState() {
      return changes.recordingState;
    },
  });
  const report = new PlaytestReport(options, page, {
    win,
    gameId,
    context,
    ownsMicrophone,
    request,
    get disposed() {
      return state.disposed;
    },
  });
  const api = {
    openReport: () => {
      void report.openReport();
    },
    toggleRecording,

    watchRecording: changes.watchRecording,
  };
  installed.set(doc, api);
  if (ownsMicrophone) {
    watchAccess();
    resumeRecording(win, state, mountRecording);
  } else requestRecordingFromHost(win);
  function toggleRecording() {
    if (
      state.disposed ||
      !changes.recordingState.available ||
      changes.recordingState.busy
    )
      return;
    if (!ownsMicrophone) {
      win.top?.postMessage(
        { type: "fuse-playtest-recording-toggle" },
        win.location.origin,
      );
      return;
    }
    mountRecording();
    if (state.microphone) void state.endRecording?.();
    else void state.beginRecording?.();
  }
  function mountRecording() {
    mountRecorder({
      state,
      options,
      page,
      win,
      gameId,
      identity,
      focus,
      checkAccess,
      requireSignInConfirmation,
      publishRecording,
      request,
      schedule,
    });
  }
  win.addEventListener("pagehide", () => {
    state.disposed = true;
  });
  win.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    // Only a mounted recorder tore down state it cannot rebuild; an ordinary
    // player's page comes back from the back/forward cache as it was.
    if (state.recorderMounted) win.location.reload();
    else state.disposed = false;
  });
  return api;
}

/** The shared header calls this once; tests without real browser surfaces still render a functional Report button. */
export function browserPlaytestFor(
  document: Document,
  gameId: string,
  captureGameState?: BrowserPlaytestOptions["captureGameState"],
): BrowserPlaytest | undefined {
  const win = document.defaultView;
  if (
    !win?.location?.href ||
    !win.crypto?.randomUUID ||
    typeof win.fetch !== "function"
  )
    return undefined;
  try {
    return installBrowserPlaytest({
      document,
      window: win,
      gameId,
      ...(captureGameState ? { captureGameState } : {}),
    });
  } catch {
    // Reporting is tooling: a sandboxed frame or a bad API origin must cost
    // the Report button, never the game's header.
    return undefined;
  }
}
