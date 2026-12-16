import type {
  RecordingDetail,
  RecordingSummary,
  ReportView,
  SegmentView,
} from "fuse-telemetry/contracts";
import type { Dom } from "./dom.js";
import { screenshot, type PrivateMedia } from "./private-media.js";
import { timestamp } from "./model.js";
import { recordingPlayer } from "./recording-player.js";

export const utcDate = (value: number): string =>
  new Date(value).toLocaleString("en-GB", {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " UTC";

export { createPrivateMedia, type PrivateMedia } from "./private-media.js";

export type PlaytestReview = (
  kind: "reports" | "recordings",
  id: string,
  handled: boolean,
) => Promise<{ handled: boolean }>;

function reviewControl(
  dom: Dom,
  kind: "reports" | "recordings",
  item: { id: string; handled?: boolean },
  save?: PlaytestReview,
): HTMLElement {
  const { node, button } = dom;
  const row = node("div", "inline-controls");
  const status = node("span", "status");
  if (save) status.setAttribute("role", "status");
  const error = node("span", "error");
  error.setAttribute("role", "alert");
  const control = button(
    "",
    () => {
      if (!save || control.disabled) return;
      control.disabled = true;
      error.textContent = "";
      void save(kind, item.id, !item.handled)
        .then(({ handled }) => {
          item.handled = handled;
          render();
        })
        .catch((reason: unknown) => {
          if (!row.isConnected) return;
          error.textContent =
            reason instanceof Error
              ? reason.message
              : "Could not save review status. Try again.";
        })
        .finally(() => {
          control.disabled = false;
        });
    },
    "quiet",
  );
  function render() {
    status.textContent = item.handled ? "Handled" : "Open";
    status.classList.toggle("status-done", Boolean(item.handled));
    control.textContent = item.handled ? "Reopen" : "Mark handled";
  }
  render();
  row.append(status);
  if (save) row.append(control, error);
  return row;
}

export function recordingList(
  dom: Dom,
  recordings: readonly RecordingSummary[],
  open: (id: string) => void,
): HTMLElement {
  const { node, button } = dom;
  const list = node("div", "session-list");
  if (!recordings.length)
    list.append(
      node(
        "p",
        "empty-state",
        "No playtest sessions yet. Developer recordings will appear here after the first saved audio chunk.",
      ),
    );
  for (const recording of recordings) {
    const row = node("article", "session-row");
    const title = button(
      recording.gameId,
      () => open(recording.id),
      "text-button session-title",
    );
    const heading = node("h3");
    heading.append(title);
    row.append(
      heading,
      node("p", "muted", utcDate(recording.startedAt)),
      recording.status === "finished"
        ? reviewControl(dom, "recordings", recording)
        : node("span", "status status-recording", "Recording"),
      node("span", "number", `${timestamp(recording.durationMs)} saved audio`),
    );
    list.append(row);
  }
  return list;
}

function attachState(
  article: HTMLElement,
  node: Dom["node"],
  gameState: ReportView["gameState"],
) {
  if (!gameState) return;
  const state = node("details", "report-state");
  const data = node("pre", "private-copy");
  state.append(node("summary", "", "Game state"), data);
  state.addEventListener(
    "toggle",
    () => {
      try {
        data.textContent = JSON.stringify(JSON.parse(gameState), null, 2);
      } catch {
        data.textContent = gameState;
      }
    },
    { once: true },
  );
  article.append(state);
}

export function reportArticle(
  dom: Dom,
  report: ReportView,
  media: PrivateMedia,
  open: (id: string) => void,
  seek?: (offset: number) => void,
  review?: PlaytestReview,
): HTMLElement {
  const { node, button } = dom;
  const article = node("article", "report");
  article.id = `report-${report.id}`;
  const heading = node("div", "report-heading");
  heading.append(
    node("h3", "", `${report.category} · ${report.gameId}`),
    node("span", "muted", utcDate(report.createdAt)),
  );
  article.append(
    heading,
    node("p", "private-copy", report.text || "Screenshot report"),
  );
  attachState(article, node, report.gameState);
  const controls = node("div", "inline-controls");
  article.append(reviewControl(dom, "reports", report, review));
  if (report.offsetMs !== undefined && seek)
    controls.append(
      button(
        `Play at ${timestamp(report.offsetMs)}`,
        () => seek(report.offsetMs!),
        "text-button",
      ),
    );
  if (report.recordingId && !seek)
    controls.append(
      button(
        "Open playtest session",
        () => open(report.recordingId!),
        "text-button",
      ),
    );
  if (!report.recordingId)
    controls.append(node("span", "muted", "Standalone report"));
  if (report.screenshotUrl) {
    const { show, preview } = screenshot(dom, report, media);
    controls.append(show);
    article.append(controls, preview);
  } else article.append(controls);
  return article;
}

function showTranscript(
  dom: Dom,
  li: HTMLElement,
  segment: SegmentView,
  seek: (offset: number) => void,
) {
  const { node, button } = dom;
  const heading = node("div", "transcript-heading");
  const play = button(
    `${timestamp(segment.startMs)}–${timestamp(segment.endMs)}`,
    () => seek(segment.startMs),
    "text-button timestamp",
  );
  play.disabled = !segment.audioUrl;
  heading.append(
    play,
    node(
      "span",
      `status status-${segment.status}`,
      segment.status === "complete"
        ? "Transcribed"
        : segment.status === "failed"
          ? "Transcription failed"
          : segment.status === "processing"
            ? "Transcribing"
            : "Queued",
    ),
  );
  li.append(
    heading,
    node(
      "p",
      "private-copy",
      segment.transcript ||
        (segment.status === "complete"
          ? "No speech detected."
          : segment.status === "failed"
            ? "Transcription is unavailable for this chunk. The saved audio can still be played."
            : "Transcript will appear after processing."),
    ),
  );
}

export function recordingDetail(
  dom: Dom,
  detail: RecordingDetail,
  media: PrivateMedia,
  open: (id: string) => void,
  initialOffset?: number,
  review?: PlaytestReview,
): HTMLElement {
  const { node } = dom;
  const section = node("section", "recording-detail");
  const recording = detail.recording;
  section.append(node("h2", "", recording.gameId));
  if (recording.status === "finished")
    section.append(reviewControl(dom, "recordings", recording, review));
  section.append(
    node(
      "p",
      "muted",
      `${utcDate(recording.startedAt)} · ${recording.status} · ${timestamp(recording.durationMs)} saved audio`,
    ),
    node(
      "p",
      "muted",
      "Timestamps follow the recording timeline. Transcript timing is accurate to each audio chunk, not to individual words. Refresh to see newly processed chunks.",
    ),
  );
  const seek = recordingPlayer(node, section, detail, media);
  const timeline = node("ol", "timeline");
  const entries = [
    ...detail.segments.map((segment) => ({ offset: segment.startMs, segment })),
    ...detail.reports.map((report) => ({
      offset: report.offsetMs ?? 0,
      report,
    })),
  ].sort((a, b) => a.offset - b.offset || ("segment" in a ? -1 : 1));
  for (const entry of entries) {
    const li = node("li", "timeline-entry");
    if ("segment" in entry) {
      showTranscript(dom, li, entry.segment, seek);
    } else
      li.append(reportArticle(dom, entry.report, media, open, seek, review));
    timeline.append(li);
  }
  section.append(node("h2", "", "Transcript & reports"));
  if (!entries.length)
    section.append(
      node(
        "p",
        "empty-state",
        "No saved audio or reports yet. Refresh after the recording uploads its first chunk.",
      ),
    );
  section.append(timeline);
  if (initialOffset !== undefined) seek(initialOffset);
  return section;
}
