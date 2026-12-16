import type { IncomingMessage, ServerResponse } from "node:http";
import type { StoredObject } from "./storage.js";
import { OAuth2Client } from "google-auth-library";
import { RoomError } from "fuse-network-be";
import { debugAssert, DebugService, checksum } from "./debug-service.js";
import {
  recordingKey,
  segmentKey,
  type DebugRecord,
  type RecordingRecord,
  type SegmentRecord,
} from "./debug-store.js";
import {
  TranscriptionFailure,
  type AudioTranscriber,
  type FinalizedAudio,
  type TranscriptHook,
} from "./transcription.js";

export interface TranscriptionWorkerOptions {
  service: DebugService;
  transcriber: AudioTranscriber;
  bucket: string;
  afterTranscript?: TranscriptHook;
  leaseMs?: number;
  maxAttempts?: number;
  /** How long a saved transcript may wait on action extraction before it is given up visibly. */
  actionWindowMs?: number;
}

function validAudio(
  object: StoredObject | undefined,
  segment: SegmentRecord,
): asserts object is StoredObject {
  if (!object)
    throw new TranscriptionFailure("Audio object unavailable", false);
  if (
    checksum(object.bytes) !== segment.checksum ||
    object.mime !== "audio/wav"
  )
    throw new TranscriptionFailure("Audio checksum mismatch", true);
}

function validTranscript(text: unknown): asserts text is string {
  if (typeof text !== "string" || text.length > 32_000)
    throw new TranscriptionFailure("Invalid transcription response", true);
}

function segmentUpdate(service: DebugService, key: string, lease: number) {
  return async (operation: (current: SegmentRecord) => SegmentRecord) =>
    service.database.transact([key], (records) => {
      const current = records.get(key);
      debugAssert(
        current?.kind === "segment" && current.lease === lease,
        503,
        "Transcription lease replaced",
      );
      const next = operation(current);
      return { writes: new Map([[key, next]]), result: next };
    });
}

type Delivery = {
  event: FinalizedAudio;
  key: string;
  rkey: string;
  now: number;
};
function claimSegment(
  segment: SegmentRecord,
  recording: RecordingRecord,
  context: Delivery,
  options: TranscriptionWorkerOptions,
) {
  const { event, key, now } = context;
  debugAssert(segment.leaseUntil <= now, 503, "Transcription lease busy");
  // The transcription phase has an attempt limit; this bounds the action
  // phase too. Without it a segment whose extraction can never succeed
  // (an earlier chunk that was never uploaded, a corrupt neighbour) is
  // redelivered for as long as Pub/Sub retains it.
  if (
    segment.transcript !== undefined &&
    segment.actionsSince !== undefined &&
    now - segment.actionsSince > (options.actionWindowMs ?? 2 * 60 * 60_000)
  )
    return {
      writes: new Map([
        [
          key,
          {
            ...segment,
            actionsComplete: true,
            leaseUntil: 0,
            status: "complete" as const,
            error:
              "Tasks were not extracted from this segment; read its transcript.",
          },
        ],
      ]),
      result: undefined,
    };
  const next: SegmentRecord = {
    ...segment,
    ...(segment.transcript !== undefined && segment.actionsSince === undefined
      ? { actionsSince: now }
      : {}),
    generation: event.generation,
    lease: segment.lease + 1,
    leaseUntil: now + (options.leaseMs ?? 600_000),
    status: segment.transcript === undefined ? "processing" : "complete",
    attempts: segment.attempts + (segment.transcript === undefined ? 1 : 0),
  };
  return {
    writes: new Map([[key, next]]),
    result: { segment: next, gameId: next.gameId ?? recording.gameId },
  };
}

function staleDelivery(
  segment: SegmentRecord,
  recording: RecordingRecord,
  event: FinalizedAudio,
  now: number,
) {
  return (
    segment.expiresAt <= now ||
    segment.mediaExpiresAt <= now ||
    recording.expiresAt <= now ||
    (segment.generation && segment.generation !== event.generation) ||
    segment.status === "failed" ||
    segment.actionsComplete
  );
}

function failedSegment(
  current: SegmentRecord,
  failure: TranscriptionFailure | undefined,
): SegmentRecord {
  return {
    ...current,
    leaseUntil: 0,
    status:
      current.transcript !== undefined
        ? "complete"
        : failure
          ? "failed"
          : "pending",
    error: failure ? failure.message : "Processing will retry",
  };
}

function deliveryLease(
  records: ReadonlyMap<string, DebugRecord>,
  context: Delivery,
  options: TranscriptionWorkerOptions,
) {
  const { event, key, rkey, now } = context;
  const segment = records.get(key),
    recording = records.get(rkey);
  // Unknown events and replaced generations have no authority to create metadata.
  if (
    segment?.kind !== "segment" ||
    recording?.kind !== "recording" ||
    segment.objectKey !== event.name ||
    segment.owner !== recording.owner ||
    staleDelivery(segment, recording, event, now)
  )
    return { result: undefined };
  return claimSegment(segment, recording, context, options);
}

export class TranscriptionWorker {
  constructor(private options: TranscriptionWorkerOptions) {}
  async process(event: FinalizedAudio): Promise<void> {
    if (event.bucket !== this.options.bucket) return;
    const match = /^recordings\/([\da-f-]{36})\/(\d{1,3})\.wav$/i.exec(
      event.name,
    );
    if (!match || !/^\d+$/.test(event.generation)) return;
    const id = match[1]!,
      sequence = Number(match[2]),
      key = segmentKey(id, sequence),
      rkey = recordingKey(id),
      { service } = this.options,
      now = service.now();
    const context = { key, rkey, event, now };
    const acquired = await service.database.transact([key, rkey], (records) =>
      deliveryLease(records, context, this.options),
    );
    if (!acquired) return;
    const { segment, gameId } = acquired,
      lease = segment.lease;
    const update = segmentUpdate(service, key, lease);
    let savedTranscript = segment.transcript !== undefined;
    try {
      let text = segment.transcript;
      if (text === undefined) {
        if (segment.attempts > (this.options.maxAttempts ?? 8))
          throw new TranscriptionFailure(
            "Transcription retry limit reached",
            true,
          );
        const object = await service.objects.get(event.name, event.generation);
        validAudio(object, segment);
        text = await this.options.transcriber.transcribe(object.bytes);
        validTranscript(text);
        await update((current) => ({
          ...current,
          transcript: text,
          status: "complete",
          actionsSince: service.now(),
        }));
        savedTranscript = true;
      }
      if (this.options.afterTranscript)
        await this.options.afterTranscript({
          recordingId: id,
          gameId,
          sequence,
          startMs: segment.startMs,
          endMs: segment.endMs,
          text,
        });
      await update((current) => {
        const { error: _error, ...rest } = current;
        return {
          ...rest,
          actionsComplete: true,
          leaseUntil: 0,
          status: "complete",
        };
      });
    } catch (error) {
      const permanent =
        error instanceof TranscriptionFailure && error.permanent;
      await update((current) =>
        failedSegment(current, permanent ? error : undefined),
      );
      if (!permanent || savedTranscript)
        throw new RoomError(503, "Transcription delivery must retry");
    }
  }
}

/** Signed Pub/Sub OIDC token, restricted to the dedicated push service account and exact audience. */
export function createWorkerVerifier(
  audience: string,
  serviceAccountEmail: string,
  client = new OAuth2Client(),
): (req: IncomingMessage) => Promise<boolean> {
  if (!audience || !serviceAccountEmail)
    throw new Error("Worker identity must be configured");
  return async (req) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return false;
    try {
      const ticket = await client.verifyIdToken({ idToken: token, audience });
      const payload = ticket.getPayload();
      return (
        payload?.email === serviceAccountEmail &&
        payload.email_verified === true &&
        (payload.iss === "https://accounts.google.com" ||
          payload.iss === "accounts.google.com")
      );
    } catch {
      return false;
    }
  };
}
export async function readDebugBody(
  req: IncomingMessage,
  max: number,
): Promise<Buffer> {
  const declared = req.headers["content-length"];
  debugAssert(
    declared === undefined ||
      (/^\d+$/.test(declared) && Number(declared) <= max),
    413,
    "Request too large",
  );
  const chunks: Buffer[] = [];
  let size = 0;
  const deadline = setTimeout(
    () => req.destroy(new RoomError(408, "Upload deadline exceeded")),
    30_000,
  );
  deadline.unref();
  try {
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as Uint8Array);
      size += bytes.length;
      debugAssert(size <= max, 413, "Request too large");
      chunks.push(bytes);
    }
  } finally {
    clearTimeout(deadline);
  }
  return Buffer.concat(chunks);
}

function validateMessage(
  value: unknown,
): asserts value is { message: { data: string } } {
  debugAssert(
    !!value &&
      typeof value === "object" &&
      "message" in value &&
      !!value.message &&
      typeof value.message === "object" &&
      "data" in value.message &&
      typeof value.message.data === "string",
  );
}

function objectEvent(value: unknown): FinalizedAudio {
  validateMessage(value);

  let event: unknown;
  try {
    event = JSON.parse(Buffer.from(value.message.data, "base64").toString());
  } catch {
    throw new RoomError(400, "Invalid object event");
  }
  debugAssert(
    !!event &&
      typeof event === "object" &&
      "bucket" in event &&
      typeof event.bucket === "string" &&
      "name" in event &&
      typeof event.name === "string" &&
      "generation" in event &&
      typeof event.generation === "string",
  );
  return {
    bucket: event.bucket,
    name: event.name,
    generation: event.generation,
  };
}

export function transcriptionWorkerHttp(
  worker: TranscriptionWorker,
  verify: (req: IncomingMessage) => Promise<boolean>,
) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> => {
    if (
      new URL(req.url ?? "/", "http://worker").pathname !==
      "/api/internal/transcription"
    )
      return false;
    debugAssert(req.method === "POST", 405);
    debugAssert(await verify(req), 401, "Worker identity required");
    let value: unknown;
    try {
      value = JSON.parse((await readDebugBody(req, 32_768)).toString());
    } catch (error) {
      if (error instanceof RoomError) throw error;
      throw new RoomError(400, "Invalid queue payload");
    }
    await worker.process(objectEvent(value));
    res.writeHead(204);
    res.end();
    return true;
  };
}
