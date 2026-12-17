import { createDialog } from "./dialog.js";
import { DEBUG_LIMITS, type ReportSubmission } from "fuse-telemetry/contracts";
import { capturePlaytestPage } from "./playtest-capture.js";
import {
  isEditableReportTarget,
  playtestInputBlocked,
  setPlaytestInputBlocked,
} from "./playtest-input.js";
import type { BrowserPlaytestOptions } from "./playtest.js";
import {
  recordingTime,
  failure,
  type PlaytestPage,
  UUID,
  type RecordingContext,
} from "./playtest-page.js";
import { json, object, type createRequests } from "./playtest-requests.js";
function validContext(value: unknown): value is RecordingContext {
  if (!value || typeof value !== "object") return false;
  const context = value as Partial<RecordingContext>;
  return (
    typeof context.recordingId === "string" &&
    UUID.test(context.recordingId) &&
    typeof context.offsetMs === "number" &&
    Number.isSafeInteger(context.offsetMs) &&
    context.offsetMs >= 0 &&
    context.offsetMs <= 7200000
  );
}

/** Best-effort shared recording context, never accepting a response from a different origin or window. */
async function parentRecordingContext(
  win: Window,
): Promise<RecordingContext | undefined> {
  if (win.top === win.self || !win.top) return undefined;
  return new Promise((resolve) => {
    const nonce = win.crypto.randomUUID();
    const timeout = win.setTimeout(() => {
      win.removeEventListener("message", received);
      resolve(undefined);
    }, 700);
    function received(event: MessageEvent<unknown>) {
      if (
        event.origin !== win.location.origin ||
        event.source !== win.top ||
        !event.data ||
        typeof event.data !== "object"
      )
        return;
      const data = event.data as {
        type?: unknown;
        nonce?: unknown;
        context?: unknown;
      };
      if (data.type !== "fuse-playtest-context" || data.nonce !== nonce) return;
      win.clearTimeout(timeout);
      win.removeEventListener("message", received);
      resolve(validContext(data.context) ? data.context : undefined);
    }
    win.addEventListener("message", received);
    win.top?.postMessage(
      { type: "fuse-playtest-context-request", nonce },
      win.location.origin,
    );
  });
}
function reportForm(
  { doc, node, button }: PlaytestPage,
  screenshot: () => Promise<void>,
) {
  const shell = createDialog({
    title: "Report",
    document: doc,
    closeOnBackdrop: false,
  });
  shell.dialog.classList.add("fui-playtest-report");
  shell.dialog.dataset.fuiPlaytest = "report";
  const form = node("form"),
    preview = node("img");
  preview.alt = "Screenshot attached to this report";
  preview.className = "fui-playtest-preview";
  const captureStatus = node("p"),
    retryCapture = button("Retry screenshot", () => {
      void screenshot();
    });
  const screenshotActions = node("div");
  screenshotActions.className = "fui-playtest-actions";
  screenshotActions.append(retryCapture);
  const categoryLabel = node("label", "Category"),
    category = node("select");
  category.name = "category";
  for (const [value, label] of [
    ["bug", "Bug"],
    ["feature", "Feature"],
    ["idea", "Idea"],
    ["other", "Other"],
  ]) {
    const option = node("option", label);
    option.value = value ?? "other";
    category.append(option);
  }
  categoryLabel.append(category);
  const textLabel = node("label", "What happened, or what would you change?"),
    text = node("textarea");
  text.name = "text";
  text.required = true;
  text.maxLength = 8000;
  text.rows = 5;
  textLabel.append(text);
  const stateOption = node("label");
  stateOption.className = "fui-playtest-state";
  const includeState = node("input");
  includeState.type = "checkbox";
  stateOption.append(includeState, node("span", "Include game state"));
  stateOption.hidden = true;
  const timeline = node("p"),
    result = node("p");
  result.setAttribute("role", "status");
  const send = node("button", "Send report");
  send.type = "submit";
  send.className = "fui-button fui-button-primary";
  form.append(
    preview,
    captureStatus,
    screenshotActions,
    categoryLabel,
    textLabel,
    stateOption,
    timeline,
    result,
    send,
  );
  shell.body.append(form);
  return {
    shell,
    form,
    preview,
    captureStatus,
    retryCapture,
    category,
    text,
    stateOption,
    includeState,
    timeline,
    result,
    send,
  };
}
function reportKeys(
  doc: Document,
  shell: ReturnType<typeof createDialog>,
  openReport: () => Promise<void>,
) {
  doc.addEventListener(
    "keydown",
    (event) => {
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.repeat &&
        event.key.toLowerCase() === "x" &&
        !isEditableReportTarget(event.target)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void openReport();
      }
    },
    true,
  );
  // Native dialog controls retain their keys; events reaching the game while capture is pending are blocked.
  doc.addEventListener(
    "keydown",
    (event) => {
      if (
        playtestInputBlocked(doc) &&
        !shell.dialog.contains(event.target as Node)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}
interface Owner {
  win: Window;
  gameId: string;
  readonly disposed: boolean;
  context(): RecordingContext | undefined;
  ownsMicrophone: boolean;
  request: ReturnType<typeof createRequests>["request"];
}
// Reporting remains available even when microphone APIs, authentication or durable browser storage are absent.
export class PlaytestReport {
  private readonly fields: ReturnType<typeof reportForm>;
  private opening = false;
  private sending = false;
  private capturing = false;
  private screenshotData: string | undefined;
  private reportId = "";
  private reportCreatedAt = 0;
  private reportContext: RecordingContext | undefined;
  private reportPayload: ReportSubmission | undefined;
  private gameState: string | undefined;
  constructor(
    private readonly options: BrowserPlaytestOptions,
    private readonly page: PlaytestPage,
    private readonly owner: Owner,
  ) {
    const { doc, overlays } = page;
    this.fields = reportForm(page, () => this.screenshot());
    const { shell, form } = this.fields;
    shell.dialog.addEventListener("close", () => {
      if (!this.opening && !this.capturing && !shell.dialog.open)
        setPlaytestInputBlocked(doc, false);
    });
    form.addEventListener("submit", (event) => this.submit(event));
    shell.dialog.addEventListener("cancel", (event) => {
      if (this.sending) event.preventDefault();
    });
    if (!options.recordingOnly) {
      overlays.append(shell.dialog);
      reportKeys(doc, shell, () => this.openReport());
    }
  }
  private updateSend() {
    const { send } = this.fields;
    send.disabled = this.sending || !this.screenshotData || this.opening;
  }
  private async screenshot() {
    const { doc } = this.page;
    const { shell, preview, retryCapture, captureStatus } = this.fields;
    this.capturing = true;
    this.screenshotData = undefined;
    preview.hidden = true;
    retryCapture.disabled = true;
    captureStatus.textContent = "Capturing screenshot…";
    this.updateSend();
    const wasOpen = shell.dialog.open;
    if (wasOpen) shell.dialog.close();
    // Retrying also freezes gameplay input until the dialog has reopened.
    setPlaytestInputBlocked(doc, true);
    try {
      this.screenshotData = await capturePlaytestPage(doc);
      preview.src = this.screenshotData;
      preview.hidden = false;
      captureStatus.textContent =
        "This screenshot will be sent with your report.";
    } catch (error) {
      captureStatus.textContent = `Screenshot failed. ${failure(error)}`;
    } finally {
      retryCapture.disabled = false;
      if (wasOpen && !this.owner.disposed && !shell.dialog.open)
        shell.dialog.showModal();
      this.capturing = false;
      this.updateSend();
    }
  }
  async openReport() {
    const { doc } = this.page;
    const { options } = this;
    const { win, context, ownsMicrophone } = this.owner;
    const {
      shell,
      text,
      category,
      result,
      send,
      retryCapture,
      stateOption,
      includeState,
      timeline,
    } = this.fields;
    if (this.opening || shell.dialog.open || options.recordingOnly) return;
    this.opening = true;
    this.reportId = win.crypto.randomUUID();
    this.reportCreatedAt = Date.now();
    this.reportPayload = undefined;
    this.reportContext = context();
    this.gameState = undefined;
    try {
      const state = options.captureGameState?.();
      if (
        state &&
        new TextEncoder().encode(state).length <= DEBUG_LIMITS.gameStateBytes
      )
        this.gameState = state;
    } catch {
      // A game's snapshot is optional. Its failure must leave reporting available.
    }
    stateOption.hidden = !this.gameState;
    includeState.checked = Boolean(this.gameState);
    includeState.disabled = false;
    text.value = "";
    category.value = "bug";
    result.textContent = "";
    this.sending = false;
    text.disabled = false;
    category.disabled = false;
    retryCapture.disabled = false;
    send.textContent = "Send report";
    setPlaytestInputBlocked(doc, true);
    const parentContext = ownsMicrophone
      ? Promise.resolve(undefined)
      : parentRecordingContext(win);
    await this.screenshot();
    this.reportContext ??= await parentContext;
    timeline.textContent = this.reportContext
      ? `Recording timestamp: ${recordingTime(this.reportContext.offsetMs)}`
      : "No microphone recording attached.";
    this.opening = false;
    this.updateSend();
    if (!this.owner.disposed) {
      shell.dialog.showModal();
      text.focus();
    }
  }
  private submit(event: Event) {
    const { shell, text, category, result, send, retryCapture, includeState } =
      this.fields;
    const { gameId, request } = this.owner;
    event.preventDefault();
    if (this.sending || !this.screenshotData || !text.value.trim()) return;
    this.sending = true;
    shell.back.disabled = true;
    result.textContent = "Saving report…";
    this.updateSend();
    // An ambiguous response retries the exact same immutable report, rather than creating duplicates.
    this.reportPayload ??= {
      id: this.reportId,
      gameId,
      category:
        category.value === "feature" ||
        category.value === "idea" ||
        category.value === "other"
          ? category.value
          : "bug",
      text: text.value.trim(),
      ...(this.gameState && includeState.checked
        ? { gameState: this.gameState }
        : {}),
      createdAt: this.reportCreatedAt,
      screenshot: {
        mime: "image/jpeg",
        base64: this.screenshotData.slice(this.screenshotData.indexOf(",") + 1),
      },
      ...this.reportContext,
    };
    text.disabled = true;
    includeState.disabled = true;
    category.disabled = true;
    retryCapture.disabled = true;
    void request(
      "/api/telemetry/reports",
      json(this.reportPayload),
      Boolean(this.reportContext),
      true,
    )
      .then((acknowledgement) => {
        const ack = object(acknowledgement);
        if (
          ack.id !== this.reportId ||
          typeof ack.receivedAt !== "number" ||
          !Number.isFinite(ack.receivedAt)
        )
          throw new Error(
            "The service did not confirm the report. Retry to check it was saved.",
          );
        result.textContent = "Report saved. Thank you.";
        send.textContent = "Saved";
        this.sending = false;
      })
      .catch((error: unknown) => {
        result.textContent = `${failure(error)} Your report is still here; press Send report to retry.`;
        this.sending = false;
        this.updateSend();
      })
      .finally(() => {
        shell.back.disabled = false;
      });
  }
}
