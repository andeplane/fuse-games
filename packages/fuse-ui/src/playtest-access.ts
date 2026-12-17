import {
  PlaytestRequestError,
  createRequests,
  object,
} from "./playtest-requests.js";
import { DENIED, recordingRequested } from "./playtest-page.js";
import type { RecorderState } from "./playtest-recorder.js";
import type {
  PlaytestAccount,
  BrowserPlaytestOptions,
  PlaytestRecordingState,
} from "./playtest.js";
interface RecordingChanges {
  readonly recordingState: PlaytestRecordingState;
  publishRecording(change: Partial<PlaytestRecordingState>): void;
}
function checkPrincipal(
  state: RecorderState,
  generation: number,
  value: unknown,
  events: {
    revokeAccess(generation: number): void;
    publishRecording(change: Partial<PlaytestRecordingState>): void;
  },
) {
  const { revokeAccess, publishRecording } = events;
  if (state.disposed || generation !== state.accessGeneration) return;
  const principal = object(value);
  if (
    typeof principal.uid !== "string" ||
    !principal.uid ||
    typeof principal.email !== "string" ||
    !principal.email
  ) {
    revokeAccess(generation);
    return;
  }
  state.approvedUid = principal.uid;
  if (
    Array.isArray(principal.capabilities) &&
    !principal.capabilities.includes("record")
  ) {
    revokeAccess(generation);
    return;
  }
  publishRecording({ available: true });
  state.retryUploads?.();
}
function deniedAccounts(win: Window) {
  const deniedName = (): string | null => {
    try {
      return win.sessionStorage.getItem(DENIED);
    } catch {
      return null;
    }
  };
  const rememberDenied = (name: string | undefined) => {
    try {
      if (name) win.sessionStorage.setItem(DENIED, name);
      else win.sessionStorage.removeItem(DENIED);
    } catch {
      /* Without session storage the check simply repeats. */
    }
  };
  return { deniedName, rememberDenied };
}
export class RecordingAccess {
  private readonly win: Window;
  private readonly denied: ReturnType<typeof deniedAccounts>;
  readonly request: ReturnType<typeof createRequests>["request"];
  readonly schedule: ReturnType<typeof createRequests>["schedule"];
  private accountName: string | undefined;
  private accessCheck:
    { generation: number; promise: Promise<void> } | undefined;
  constructor(
    options: BrowserPlaytestOptions,
    private readonly state: RecorderState,
    private readonly identity: PlaytestAccount,
    private readonly changes: RecordingChanges,
  ) {
    const win = options.window;
    this.win = win;
    this.denied = deniedAccounts(win);
    const { request, schedule } = createRequests(options, {
      win,
      identity,
      checkAccess: this.checkAccess,
      requireSignInConfirmation: this.requireSignInConfirmation,
      get generation() {
        return state.accessGeneration;
      },
    });
    this.request = request;
    this.schedule = schedule;
  }
  readonly requireSignInConfirmation = (required: boolean) => {
    const { state } = this;
    state.signInConfirmationRequired = required;
    state.renderRecordingSignIn?.();
  };
  private readonly revokeAccess = (generation: number) => {
    const { state } = this;
    if (state.disposed || generation !== state.accessGeneration) return;
    state.accessGeneration++;
    state.approvedUid = undefined;
    this.changes.publishRecording({ available: false });
    state.stoppedReason = "Developer access expired. Recording stopped.";
    void state.endRecording?.();
  };
  readonly checkAccess = (
    generation = this.state.accessGeneration,
  ): Promise<void> => {
    const {
      state,
      request,
      changes: { publishRecording },
      revokeAccess,
    } = this;
    if (
      state.disposed ||
      !state.signedIn ||
      generation !== state.accessGeneration
    )
      return Promise.resolve();
    if (this.accessCheck?.generation === generation)
      return this.accessCheck.promise;
    const promise = request("/api/dev/me", {}, true)
      .then((value) =>
        checkPrincipal(state, generation, value, {
          revokeAccess,
          publishRecording,
        }),
      )
      .catch((error: unknown) => {
        if (
          error instanceof PlaytestRequestError &&
          (error.status === 401 || error.status === 403)
        ) {
          if (error.status === 403 && generation === state.accessGeneration)
            this.denied.rememberDenied(this.accountName);
          revokeAccess(generation);
        }
        // Network/server failures retain current approval and retry on online.
      })
      .finally(() => {
        if (this.accessCheck?.generation === generation)
          this.accessCheck = undefined;
      });
    this.accessCheck = { generation, promise };
    return promise;
  };
  readonly watchAccess = () => {
    const {
      win,
      identity,
      state,
      changes,
      requireSignInConfirmation,
      denied: { deniedName, rememberDenied },
      checkAccess,
    } = this;
    // Guests never load the sign-in SDK or make a developer-access request.
    // Every account transition invalidates outstanding checks and any active capture.
    const explicitIntent = recordingRequested(win.location.search, null);
    identity.watchAccount((user) => {
      const generation = ++state.accessGeneration;
      state.signedIn = Boolean(user);
      requireSignInConfirmation(false);
      state.approvedUid = undefined;
      changes.publishRecording({ available: false });
      if (state.microphone || changes.recordingState.busy) {
        state.stoppedReason = "Account changed. Recording stopped.";
        void state.endRecording?.();
      }
      this.accountName = user?.name;
      if (!user) {
        rememberDenied(undefined);
        return;
      }
      if (deniedName() === user.name && !explicitIntent) return;
      void checkAccess(generation);
    });
    win.addEventListener("online", () => {
      if (
        this.accountName &&
        deniedName() === this.accountName &&
        !explicitIntent
      )
        return;
      void checkAccess();
    });
  };
}
