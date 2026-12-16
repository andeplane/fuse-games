import {
  DEBUG_LIMITS,
  type RecordingSummary,
  type ReportView,
  type SegmentView,
} from "./debug-contracts.js";

export function isReportGameState(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    Buffer.byteLength(value) > DEBUG_LIMITS.gameStateBytes
  )
    return false;
  try {
    const parsed: unknown = JSON.parse(value);
    return (
      parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    );
  } catch {
    return false;
  }
}

export interface RecordingRecord extends RecordingSummary {
  kind: "recording";
  owner: string;
  ownerGeneration?: number;
  fingerprint: string;
  mediaExpiresAt: number;
}
export interface ReportRecord extends ReportView {
  kind: "report";
  fingerprint: string;
  screenshotKey?: string;
  screenshotGeneration?: string;
  mediaExpiresAt: number;
  expiresAt: number;
  ready: boolean;
}
export interface SegmentRecord extends SegmentView {
  kind: "segment";
  recordingId: string;
  owner: string;
  checksum: string;
  objectKey: string;
  generation?: string;
  bytes: number;
  attempts: number;
  lease: number;
  leaseUntil: number;
  expiresAt: number;
  mediaExpiresAt: number;
  actionsComplete?: boolean;
  /** When action extraction was first attempted on the saved transcript. */
  actionsSince?: number;
}
export interface LimitRecord {
  kind: "limit";
  sessions: number;
  durationMs: number;
  reports: number;
  expiresAt: number;
}
export type DebugRecord =
  RecordingRecord | ReportRecord | SegmentRecord | LimitRecord;
export interface DebugMutation<T> {
  writes?: ReadonlyMap<string, DebugRecord>;
  result: T;
}
export interface DebugDatabase {
  /** Atomically read all keys before writes. Callbacks may be retried and must have no side effects. */
  transact<T>(
    keys: readonly string[],
    operation: (records: ReadonlyMap<string, DebugRecord>) => DebugMutation<T>,
  ): Promise<T>;
  read(key: string): Promise<DebugRecord | undefined>;
  /** Ready, unexpired links in an inclusive chunk range, ordered by offset, expiry then id. */
  reportsInRange(
    recordingId: string,
    startMs: number,
    endMs: number,
    now: number,
    limit: number,
  ): Promise<ReportRecord[]>;
  /** Bounded keyset pagination. Implementations must order by document id. */
  list(
    kind: "recording" | "report" | "segment",
    prefix: string,
    after: string | undefined,
    limit: number,
    recordingId?: string,
  ): Promise<{ key: string; value: DebugRecord }[]>;
}
export const recordingKey = (id: string): string => `recording:${id}`;
export const reportKey = (id: string): string => `report:${id}`;
export const segmentKey = (id: string, sequence: number): string =>
  `segment:${id}:${String(sequence).padStart(4, "0")}`;

const integer = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) <= max;
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
    v,
  );
const hash = (v: unknown): v is string =>
  typeof v === "string" && /^[\da-f]{64}$/.test(v);

function invalidRecordingOwner(record: RecordingRecord) {
  return (
    !uuid(record.id) ||
    !text(record.owner, 128) ||
    (record.ownerGeneration !== undefined &&
      !integer(record.ownerGeneration)) ||
    !text(record.gameId, 80) ||
    !hash(record.fingerprint)
  );
}

function validateRecording(record: RecordingRecord) {
  if (
    invalidRecordingOwner(record) ||
    !integer(record.startedAt) ||
    !integer(record.lastUploadAt) ||
    !integer(record.durationMs, 7_200_000) ||
    !integer(record.bytes, 400 * 1024 * 1024) ||
    !integer(record.mediaExpiresAt) ||
    !["recording", "finished"].includes(record.status)
  )
    throw new Error("Invalid recording metadata");
}

function invalidSegmentTiming(record: SegmentRecord) {
  return (
    !integer(record.startMs, 7_200_000) ||
    !integer(record.endMs, 7_200_000) ||
    record.endMs <= record.startMs ||
    record.endMs - record.startMs > 10_000
  );
}

function validateSegment(record: SegmentRecord) {
  if (
    !uuid(record.recordingId) ||
    !text(record.owner, 128) ||
    !hash(record.checksum) ||
    !integer(record.sequence, 719) ||
    record.objectKey !==
      `recordings/${record.recordingId}/${record.sequence}.wav` ||
    invalidSegmentTiming(record) ||
    !integer(record.bytes, 2 * 1024 * 1024) ||
    invalidTranscript(record)
  )
    throw new Error("Invalid segment metadata");
}

function invalidTranscript(record: SegmentRecord) {
  return (
    !integer(record.attempts) ||
    !integer(record.lease) ||
    !integer(record.leaseUntil) ||
    !integer(record.mediaExpiresAt) ||
    !["pending", "processing", "complete", "failed"].includes(record.status) ||
    invalidTranscriptDetails(record)
  );
}

function invalidActionProgress(record: SegmentRecord) {
  return (
    (record.gameId !== undefined && !text(record.gameId, 80)) ||
    (record.actionsComplete !== undefined &&
      typeof record.actionsComplete !== "boolean") ||
    (record.actionsSince !== undefined && !integer(record.actionsSince))
  );
}

function invalidTranscriptDetails(record: SegmentRecord) {
  return (
    (record.transcript !== undefined &&
      (typeof record.transcript !== "string" ||
        record.transcript.length > 32_000)) ||
    (record.error !== undefined && !text(record.error, 256)) ||
    (record.generation !== undefined && !text(record.generation, 128)) ||
    invalidActionProgress(record)
  );
}

function invalidReportContent(record: ReportRecord) {
  return (
    !uuid(record.id) ||
    !text(record.gameId, 80) ||
    !text(record.text, 8000) ||
    (record.gameState !== undefined && !isReportGameState(record.gameState)) ||
    !hash(record.fingerprint)
  );
}

function validateReport(record: ReportRecord) {
  if (
    invalidReportContent(record) ||
    !integer(record.createdAt) ||
    !integer(record.receivedAt) ||
    !integer(record.mediaExpiresAt) ||
    typeof record.ready !== "boolean" ||
    !["bug", "feature", "idea", "other"].includes(record.category) ||
    invalidAttachments(record)
  )
    throw new Error("Invalid report metadata");
}

function invalidAttachments(record: ReportRecord) {
  return (
    (record.recordingId !== undefined &&
      (!uuid(record.recordingId) || !integer(record.offsetMs, 7_200_000))) ||
    (record.screenshotKey !== undefined &&
      record.screenshotKey !== `screenshots/${record.id}` &&
      record.screenshotKey !== `anonymous-screenshots/${record.id}`) ||
    (record.screenshotGeneration !== undefined &&
      !text(record.screenshotGeneration, 128))
  );
}

function validateReviewStatus(record: DebugRecord) {
  if (
    (record.kind === "recording" || record.kind === "report") &&
    record.handled !== undefined &&
    typeof record.handled !== "boolean"
  )
    throw new Error("Invalid playtest review status");
}

function validateQuota(record: DebugRecord) {
  if (
    record.kind === "limit" &&
    (!integer(record.sessions) ||
      !integer(record.durationMs) ||
      !integer(record.reports))
  )
    throw new Error("Invalid debug quota metadata");
}

function checkedDebugRecord(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("kind" in value) ||
    !("expiresAt" in value) ||
    !Number.isSafeInteger(value.expiresAt)
  )
    throw new Error("Invalid debug metadata");
  const record = value as DebugRecord;
  if (!["recording", "report", "segment", "limit"].includes(record.kind))
    throw new Error("Invalid debug metadata kind");
  return record;
}

/** Fail closed on corrupt local files or incompatible database documents. */
export function storedDebugRecord(value: unknown): DebugRecord | undefined {
  if (value === undefined || value === null) return;
  const record = checkedDebugRecord(value);
  validateReviewStatus(record);
  if (record.kind === "recording") validateRecording(record);
  if (record.kind === "segment") validateSegment(record);
  if (record.kind === "report") validateReport(record);
  validateQuota(record);
  return record;
}
