import { RoomError } from "fuse-network-be";
import {
  DEBUG_LIMITS as L,
  type RecordingSubmission,
  type RecordingSummary,
  type ReportSubmission,
  type ReportView,
  type RecordingDetail,
} from "./debug-contracts.js";
import {
  isReportGameState,
  recordingKey,
  reportKey,
  segmentKey,
  type DebugDatabase,
  type DebugRecord,
  type RecordingRecord,
  type ReportRecord,
  type SegmentRecord,
  type LimitRecord,
} from "./debug-store.js";
import type { PrivateObjectStorage } from "./storage.js";
import {
  checksum,
  debugAssert,
  debugUuid,
  integer,
  plain,
  readScreenshot,
  validateWav,
} from "./debug-media.js";
import {
  recordingSummary,
  reportView,
  recordingSegments,
  reportPage,
  recordingPage,
} from "./debug-views.js";
export {
  checksum,
  debugAssert,
  debugUuid,
  validateWav,
  recordingSummary,
  reportView,
};

function ofKind<K extends DebugRecord["kind"]>(
  value: DebugRecord | undefined,
  kind: K,
): Extract<DebugRecord, { kind: K }> | undefined {
  return value?.kind === kind
    ? (value as Extract<DebugRecord, { kind: K }>)
    : undefined;
}
function live<T extends DebugRecord>(
  value: T | undefined,
  now: number,
): T | undefined {
  return value && value.expiresAt > now ? value : undefined;
}
function quota(value: DebugRecord | undefined, now: number): LimitRecord {
  return (
    ofKind(live(value, now), "limit") ?? {
      kind: "limit",
      sessions: 0,
      durationMs: 0,
      reports: 0,
      expiresAt: now + 2 * 86400_000,
    }
  );
}
interface ReportReservation {
  now: number;
  bytes: number;
  fingerprint: string;
  trusted: boolean;
  hasScreenshot: boolean;
}

function newReport(
  body: Omit<ReportSubmission, "screenshot">,
  { now, fingerprint, trusted, hasScreenshot }: ReportReservation,
): ReportRecord {
  return {
    kind: "report",
    ...body,
    fingerprint,
    receivedAt: now,
    expiresAt: now + (trusted ? L.textRetentionMs : L.anonymousRetentionMs),
    mediaExpiresAt:
      now + (trusted ? L.mediaRetentionMs : L.anonymousRetentionMs),
    ready: !hasScreenshot,
    ...(hasScreenshot
      ? {
          screenshotKey: `${trusted ? "screenshots" : "anonymous-screenshots"}/${body.id}`,
        }
      : {}),
  };
}

function requireRecordingOwner(
  recording: RecordingRecord | undefined,
  owner: string,
  ownerGeneration: number,
): asserts recording is RecordingRecord {
  debugAssert(
    recording && recording.owner === owner,
    403,
    "Recording owner required",
  );
  debugAssert(
    (recording.ownerGeneration ?? 0) === ownerGeneration,
    412,
    "Recording access changed",
  );
}

function validateLinkedRecording(
  recording: RecordingRecord | undefined,
  owner: string | undefined,
  ownerGeneration: number,
) {
  // Reports expose a single denial, even when the owner generation changed.
  debugAssert(
    recording &&
      owner &&
      recording.owner === owner &&
      (recording.ownerGeneration ?? 0) === ownerGeneration,
    403,
    "Recording owner required",
  );
}

function hasReportContent(
  input: Record<string, unknown>,
): input is Record<string, unknown> &
  Pick<ReportSubmission, "category" | "text"> {
  return (
    typeof input.category === "string" &&
    ["bug", "feature", "idea", "other"].includes(input.category) &&
    typeof input.text === "string" &&
    input.text.length <= 8000 &&
    input.text.trim().length > 0
  );
}

function validateReportLink(input: Record<string, unknown>) {
  debugAssert(
    (input.recordingId === undefined && input.offsetMs === undefined) ||
      (debugUuid(input.recordingId) &&
        integer(input.offsetMs) &&
        input.offsetMs <= L.recordingMs),
  );
}

export interface DebugServiceOptions {
  database: DebugDatabase;
  objects: PrivateObjectStorage;
  gameIds: ReadonlySet<string>;
  now: () => number;
}
export class DebugService {
  private lastReportWarning = 0;
  readonly database: DebugDatabase;
  readonly objects: PrivateObjectStorage;
  constructor(private options: DebugServiceOptions) {
    this.database = options.database;
    this.objects = options.objects;
  }
  now(): number {
    return this.options.now();
  }
  private validGame(v: unknown): v is string {
    return typeof v === "string" && this.options.gameIds.has(v);
  }
  private validTime(v: unknown): v is number {
    return (
      integer(v) && v <= this.now() + 300_000 && v >= this.now() - 7 * 86400_000
    );
  }
  async createRecording(
    owner: string,
    input: unknown,
    ownerGeneration = 0,
  ): Promise<RecordingSummary> {
    debugAssert(
      plain(input) &&
        debugUuid(input.id) &&
        this.validGame(input.gameId) &&
        this.validTime(input.startedAt),
    );
    const body: RecordingSubmission = {
      id: input.id,
      gameId: input.gameId,
      startedAt: input.startedAt,
    };
    const now = this.now(),
      key = recordingKey(body.id),
      day = `limit:record:${checksum(owner)}:${Math.floor(now / 86400_000)}`,
      fingerprint = checksum(JSON.stringify(body));
    return this.database.transact([key, day], (records) => {
      const current = ofKind(records.get(key), "recording");
      if (current) {
        debugAssert(
          current.owner === owner &&
            (current.ownerGeneration ?? 0) === ownerGeneration &&
            current.fingerprint === fingerprint,
          409,
          "Recording id conflict",
        );
        debugAssert(current.expiresAt > now, 410, "Recording expired");
        return { result: recordingSummary(current) };
      }
      const q = quota(records.get(day), now);
      debugAssert(
        q.sessions < L.dailySessions,
        429,
        "Daily recording session limit reached",
      );
      const record: RecordingRecord = {
        kind: "recording",
        ...body,
        owner,
        ownerGeneration,
        fingerprint,
        lastUploadAt: now,
        status: "recording",
        durationMs: 0,
        bytes: 0,
        expiresAt: now + L.textRetentionMs,
        mediaExpiresAt: now + L.mediaRetentionMs,
      };
      return {
        writes: new Map<string, DebugRecord>([
          [key, record],
          [day, { ...q, sessions: q.sessions + 1 }],
        ]),
        result: recordingSummary(record),
      };
    });
  }
  async recording(id: string): Promise<RecordingRecord> {
    debugAssert(debugUuid(id));
    const record = ofKind(
      live(await this.database.read(recordingKey(id)), this.now()),
      "recording",
    );
    debugAssert(record, 404, "Recording not found");
    return record;
  }
  async upload(
    owner: string,
    id: string,
    sequence: number,
    startMs: number,
    bytes: Uint8Array,
    gameId?: string,
    ownerGeneration = 0,
  ) {
    debugAssert(
      debugUuid(id) &&
        integer(sequence) &&
        sequence < L.recordingSegments &&
        integer(startMs),
    );
    const { durationMs } = validateWav(bytes),
      endMs = startMs + durationMs;
    debugAssert(gameId === undefined || this.validGame(gameId));
    debugAssert(
      durationMs > 0 &&
        endMs <= L.recordingMs &&
        (sequence !== 0 || startMs === 0),
    );
    const now = this.now(),
      rkey = recordingKey(id),
      skey = segmentKey(id, sequence),
      previous = segmentKey(id, sequence - 1),
      next = segmentKey(id, sequence + 1),
      day = `limit:audio:${checksum(owner)}:${Math.floor(now / 86400_000)}`,
      hash = checksum(bytes),
      objectKey = `recordings/${id}/${sequence}.wav`;
    const segment = await this.database.transact(
      [rkey, skey, previous, next, day],
      (records) => {
        const recording = ofKind(live(records.get(rkey), now), "recording");
        requireRecordingOwner(recording, owner, ownerGeneration);
        debugAssert(
          recording.mediaExpiresAt > now,
          410,
          "Recording media expired",
        );
        const existing = ofKind(records.get(skey), "segment");
        if (existing) {
          debugAssert(
            existing.checksum === hash &&
              existing.startMs === startMs &&
              existing.endMs === endMs &&
              existing.gameId === (gameId ?? recording.gameId),
            409,
            "Immutable segment conflict",
          );
          return { result: existing };
        }
        // Finish records the user's intent; already queued chunks may arrive afterwards.
        const before = ofKind(records.get(previous), "segment"),
          after = ofKind(records.get(next), "segment");
        debugAssert(
          (!before || before.endMs === startMs) &&
            (!after || after.startMs === endMs),
          409,
          "Segment timeline conflict",
        );
        const q = quota(records.get(day), now);
        debugAssert(
          q.durationMs + durationMs <= L.dailyRecordingMs &&
            recording.bytes + bytes.length <= L.recordingBytes,
          429,
          "Recording quota reached",
        );
        const value: SegmentRecord = {
          kind: "segment",
          recordingId: id,
          owner,
          gameId: gameId ?? recording.gameId,
          sequence,
          startMs,
          endMs,
          status: "pending",
          checksum: hash,
          objectKey,
          bytes: bytes.length,
          attempts: 0,
          lease: 0,
          leaseUntil: 0,
          expiresAt: recording.expiresAt,
          mediaExpiresAt: recording.mediaExpiresAt,
        };
        return {
          writes: new Map<string, DebugRecord>([
            [skey, value],
            [
              rkey,
              {
                ...recording,
                lastUploadAt: now,
                durationMs: Math.max(recording.durationMs, endMs),
                bytes: recording.bytes + bytes.length,
              },
            ],
            [day, { ...q, durationMs: q.durationMs + durationMs }],
          ]),
          result: value,
        };
      },
    );
    const object = await this.objects.put(objectKey, bytes, "audio/wav");
    await this.database.transact([skey], (records) => {
      const current = ofKind(records.get(skey), "segment");
      debugAssert(current && current.checksum === segment.checksum, 409);
      debugAssert(
        !current.generation || current.generation === object.generation,
        409,
      );
      return {
        writes: new Map([
          [skey, { ...current, generation: object.generation }],
        ]),
        result: undefined,
      };
    });
    return { sequence, startMs, endMs, saved: true as const };
  }
  async finish(
    owner: string,
    id: string,
    ownerGeneration = 0,
  ): Promise<RecordingSummary> {
    debugAssert(debugUuid(id));
    const key = recordingKey(id),
      now = this.now();
    return this.database.transact([key], (records) => {
      const record = ofKind(live(records.get(key), now), "recording");
      requireRecordingOwner(record, owner, ownerGeneration);
      const next: RecordingRecord = { ...record, status: "finished" };
      return { writes: new Map([[key, next]]), result: recordingSummary(next) };
    });
  }
  private parseReport(input: unknown) {
    debugAssert(
      plain(input) &&
        debugUuid(input.id) &&
        this.validGame(input.gameId) &&
        hasReportContent(input) &&
        this.validTime(input.createdAt),
    );
    validateReportLink(input);
    const gameState = input.gameState;
    debugAssert(gameState === undefined || isReportGameState(gameState));
    const { screenshot, mime } = readScreenshot(input);
    const body: Omit<ReportSubmission, "screenshot"> = {
      id: input.id,
      gameId: input.gameId,
      category: input.category,
      text: input.text,
      ...(gameState === undefined ? {} : { gameState }),
      createdAt: input.createdAt,
      ...(typeof input.recordingId === "string"
        ? { recordingId: input.recordingId, offsetMs: input.offsetMs as number }
        : {}),
    };
    return { body, screenshot, mime };
  }

  private checkReportBudget(
    global: LimitRecord,
    { now, bytes }: ReportReservation,
  ) {
    if (
      global.reports >= L.dailyGlobalReports ||
      global.durationMs + bytes > L.dailyGlobalReportBytes
    ) {
      if (now - this.lastReportWarning >= 60_000) {
        this.lastReportWarning = now;
        console.error("Telemetry global report budget exceeded");
      }
      throw new RoomError(429, "Daily report budget reached");
    }
  }

  async submitReport(
    identity: string,
    owner: string | undefined,
    input: unknown,
    ownerGeneration = 0,
    trusted = Boolean(owner),
  ) {
    const { body, screenshot, mime } = this.parseReport(input);
    const now = this.now(),
      key = reportKey(body.id),
      day = `limit:report:${checksum(identity)}:${Math.floor(now / 86400_000)}`,
      globalDay = `limit:report-global:${Math.floor(now / 86400_000)}`,
      fingerprint = checksum(
        JSON.stringify([
          body,
          screenshot ? checksum(screenshot) : null,
          mime ?? null,
        ]),
      ),
      rkey = body.recordingId ? recordingKey(body.recordingId) : undefined;
    const record = await this.database.transact(
      [key, day, globalDay, ...(rkey ? [rkey] : [])],
      (records) => {
        if (rkey) {
          const recording = ofKind(live(records.get(rkey), now), "recording");
          validateLinkedRecording(recording, owner, ownerGeneration);
        }
        const current = ofKind(records.get(key), "report");
        if (current) {
          debugAssert(
            current.fingerprint === fingerprint,
            409,
            "Report id conflict",
          );
          debugAssert(current.expiresAt > now, 410);
          return { result: current };
        }
        const q = quota(records.get(day), now);
        debugAssert(
          q.reports < (trusted ? L.dailyReports : L.dailyAnonymousReports),
          429,
          "Daily report limit reached",
        );
        const global = quota(records.get(globalDay), now);
        // Reserve space for metadata and indexes as well as submitted payload.
        const bytes =
          4096 +
          Buffer.byteLength(JSON.stringify(body)) +
          (screenshot?.length ?? 0);
        const reservation = {
          now,
          bytes,
          fingerprint,
          trusted,
          hasScreenshot: Boolean(screenshot),
        };
        this.checkReportBudget(global, reservation);
        const value = newReport(body, reservation);
        return {
          writes: new Map<string, DebugRecord>([
            [key, value],
            [day, { ...q, reports: q.reports + 1 }],
            [
              globalDay,
              {
                ...global,
                reports: global.reports + 1,
                durationMs: global.durationMs + bytes,
              },
            ],
          ]),
          result: value,
        };
      },
    );
    if (screenshot && mime && record.screenshotKey) {
      const object = await this.objects.put(
        record.screenshotKey,
        screenshot,
        mime,
      );
      await this.database.transact([key], (records) => {
        const current = ofKind(records.get(key), "report");
        debugAssert(current && current.fingerprint === fingerprint, 409);
        return {
          writes: new Map([
            [
              key,
              {
                ...current,
                ready: true,
                screenshotGeneration: object.generation,
              },
            ],
          ]),
          result: undefined,
        };
      });
    }
    return { id: record.id, receivedAt: record.receivedAt };
  }
  async setHandled(kind: "report" | "recording", id: string, handled: boolean) {
    debugAssert(debugUuid(id));
    const key = kind === "report" ? reportKey(id) : recordingKey(id);
    return this.database.transact([key], (records) => {
      const record = ofKind(live(records.get(key), this.now()), kind);
      debugAssert(
        record && (record.kind !== "report" || record.ready),
        404,
        "Playtest item not found",
      );
      debugAssert(
        record.kind !== "recording" || record.status === "finished",
        409,
        "Finish this recording before reviewing it",
      );
      return {
        ...(Boolean(record.handled) !== handled
          ? { writes: new Map([[key, { ...record, handled }]]) }
          : {}),
        result: { handled },
      };
    });
  }
  async listReports(limit = 25, cursor?: string, recordingId?: string) {
    debugAssert(
      integer(limit) &&
        limit > 0 &&
        limit <= 50 &&
        (!cursor || /^report:[\da-f-]{36}$/i.test(cursor)) &&
        (!recordingId || debugUuid(recordingId)),
    );
    const rows = await this.database.list(
      "report",
      "report:",
      cursor,
      limit + 1,
      recordingId,
    );
    return reportPage(rows, limit, recordingId, () => this.now());
  }
  async listRecordings(limit = 25, cursor?: string) {
    debugAssert(
      integer(limit) &&
        limit > 0 &&
        limit <= 50 &&
        (!cursor || /^recording:[\da-f-]{36}$/i.test(cursor)),
    );
    const rows = await this.database.list(
      "recording",
      "recording:",
      cursor,
      limit + 1,
    );
    return recordingPage(rows, limit, () => this.now());
  }
  async detail(id: string): Promise<RecordingDetail> {
    const recording = await this.recording(id),
      now = this.now();
    const rows = await this.database.list(
      "segment",
      `segment:${id}:`,
      undefined,
      L.recordingSegments,
    );
    const segments = recordingSegments(rows, id, now);
    // Reports are paginated separately; detail exposes the first bounded page explicitly via the reports list API.
    const page = await this.listReports(50, undefined, id);
    return {
      recording: recordingSummary(recording),
      segments,
      reports: page.reports,
      ...(page.nextCursor ? { reportsNextCursor: page.nextCursor } : {}),
      transcript: segments
        .filter((s) => s.transcript)
        .map((s) => `[${(s.startMs / 1000).toFixed(1)}s] ${s.transcript}`)
        .join("\n"),
    };
  }
  async audio(id: string, sequence: number) {
    await this.recording(id);
    debugAssert(integer(sequence) && sequence < L.recordingSegments);
    const segment = ofKind(
      live(await this.database.read(segmentKey(id, sequence)), this.now()),
      "segment",
    );
    debugAssert(
      segment?.generation && segment.mediaExpiresAt > this.now(),
      404,
      "Audio not found or expired",
    );
    return this.objects.get(segment.objectKey, segment.generation);
  }
  async report(id: string): Promise<ReportView> {
    debugAssert(debugUuid(id));
    const record = ofKind(
      live(await this.database.read(reportKey(id)), this.now()),
      "report",
    );
    debugAssert(record?.ready, 404, "Report not found");
    return reportView(record, this.now());
  }
  async screenshot(id: string) {
    debugAssert(debugUuid(id));
    const report = ofKind(
      live(await this.database.read(reportKey(id)), this.now()),
      "report",
    );
    debugAssert(
      report?.ready &&
        report.screenshotKey &&
        report.mediaExpiresAt > this.now(),
      404,
      "Screenshot not found or expired",
    );
    return this.objects.get(report.screenshotKey, report.screenshotGeneration);
  }
}
