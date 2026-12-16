import type { RecordingSummary, ReportView } from "./debug-contracts.js";
import type {
  DebugRecord,
  RecordingRecord,
  ReportRecord,
} from "./debug-store.js";

export function recordingSummary(r: RecordingRecord): RecordingSummary {
  const {
    id,
    gameId,
    startedAt,
    lastUploadAt,
    status,
    durationMs,
    bytes,
    expiresAt,
  } = r;
  return {
    id,
    gameId,
    startedAt,
    lastUploadAt,
    status,
    durationMs,
    bytes,
    expiresAt,
    ...(r.handled !== undefined ? { handled: r.handled } : {}),
  };
}
export function reportView(r: ReportRecord, now: number): ReportView {
  const {
    id,
    gameId,
    category,
    text,
    createdAt,
    receivedAt,
    recordingId,
    offsetMs,
    gameState,
  } = r;
  return {
    id,
    gameId,
    category,
    text,
    createdAt,
    receivedAt,
    ...(gameState === undefined ? {} : { gameState }),
    ...(recordingId ? { recordingId, offsetMs } : {}),
    ...(r.handled !== undefined ? { handled: r.handled } : {}),
    ...(r.screenshotKey && r.ready && r.mediaExpiresAt > now
      ? { screenshotUrl: `/api/dev/reports/${id}/screenshot` }
      : {}),
  };
}

type Rows = Array<{ key: string; value: DebugRecord }>;

export function reportPage(
  rows: Rows,
  limit: number,
  recordingId: string | undefined,
  now: () => number,
) {
  const visible = rows.slice(0, limit);
  return {
    reports: visible.flatMap(({ value }) =>
      value.kind === "report" &&
      value.ready &&
      value.expiresAt > now() &&
      (!recordingId || value.recordingId === recordingId)
        ? [reportView(value, now())]
        : [],
    ),
    ...(rows.length > limit ? { nextCursor: visible.at(-1)!.key } : {}),
  };
}

export function recordingPage(rows: Rows, limit: number, now: () => number) {
  const visible = rows.slice(0, limit);
  return {
    recordings: visible.flatMap(({ value }) =>
      value.kind === "recording" && value.expiresAt > now()
        ? [recordingSummary(value)]
        : [],
    ),
    ...(rows.length > limit ? { nextCursor: visible.at(-1)!.key } : {}),
  };
}

export function recordingSegments(rows: Rows, id: string, now: number) {
  return rows.flatMap(({ value: s }) =>
    s.kind === "segment" && s.expiresAt > now
      ? [
          {
            sequence: s.sequence,
            ...(s.gameId ? { gameId: s.gameId } : {}),
            startMs: s.startMs,
            endMs: s.endMs,
            status: s.status,
            ...(s.transcript !== undefined ? { transcript: s.transcript } : {}),
            ...(s.error ? { error: s.error } : {}),
            ...(s.generation && s.mediaExpiresAt > now
              ? {
                  audioUrl: `/api/dev/recordings/${id}/segments/${s.sequence}/audio`,
                }
              : {}),
          },
        ]
      : [],
  );
}
