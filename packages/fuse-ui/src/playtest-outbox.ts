import type { WavSegment } from "./playtest-audio.js";

export const MAX_OUTBOX_BYTES = 32 * 1024 * 1024;
export interface StoredRecording {
  kind: "recording";
  key: string;
  id: string;
  /** Server-approved owner; another signed-in developer must not upload this backlog. */
  ownerUid: string;
  gameId: string;
  startedAt: number;
  savedMs: number;
  finished: boolean;
  /** An obsolete server session cannot accept more audio; retain its private chunks. */
  blocked?: boolean;
}
export interface StoredSegment extends WavSegment {
  kind: "segment";
  key: string;
  recordingId: string;
  /** Attribution is frozen before upload so retries cannot move audio to a different game. */
  gameId?: string;
}
export type OutboxItem = StoredRecording | StoredSegment;
export interface PlaytestOutbox {
  list(): Promise<OutboxItem[]>;
  put(item: OutboxItem): Promise<void>;
  updateRecording(
    key: string,
    change: (recording: StoredRecording) => StoredRecording,
  ): Promise<StoredRecording>;
  remove(key: string): Promise<void>;
}

/** All changes commit before resolving. No token or microphone permission is written to disk. */
export function indexedDbPlaytestOutbox(factory: IDBFactory): PlaytestOutbox {
  let opened: Promise<IDBDatabase> | undefined;
  const database = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open("fuse-playtest-v1", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("outbox", { keyPath: "key" });
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          opened = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        opened = undefined;
        reject(request.error ?? new Error("Recording storage is unavailable."));
      };
      request.onblocked = () => {
        opened = undefined;
        reject(new Error("Close older game tabs to enable recording storage."));
      };
    }));
  return {
    async list() {
      const db = await database();
      return new Promise<OutboxItem[]>((resolve, reject) => {
        const tx = db.transaction("outbox", "readonly");
        const request = tx.objectStore("outbox").getAll();
        tx.oncomplete = () => resolve(request.result as OutboxItem[]);
        tx.onerror = tx.onabort = () =>
          reject(tx.error ?? new Error("Could not read recording storage."));
      });
    },
    async put(item) {
      const db = await database();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction("outbox", "readwrite");
        const store = tx.objectStore("outbox");
        let failure: Error | undefined;
        const request = store.getAll();
        request.onsuccess = () => {
          const items = request.result as OutboxItem[];
          const bytes = items.reduce(
            (sum, value) =>
              sum +
              (value.kind === "segment" && value.key !== item.key
                ? value.blob.size
                : 0),
            0,
          );
          if (
            item.kind === "segment" &&
            bytes + item.blob.size > MAX_OUTBOX_BYTES
          ) {
            failure = new Error(
              "Recording storage is full. Recording stopped; retry pending uploads.",
            );
            tx.abort();
            return;
          }
          if (
            items.length > 1500 &&
            !items.some((value) => value.key === item.key)
          ) {
            failure = new Error(
              "Too many pending recordings. Retry uploads before starting another.",
            );
            tx.abort();
            return;
          }
          store.put(item);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () =>
          reject(
            failure ??
              tx.error ??
              new Error(
                "Could not save microphone audio locally. Recording stopped.",
              ),
          );
      });
    },
    async remove(key) {
      const db = await database();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction("outbox", "readwrite");
        tx.objectStore("outbox").delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () =>
          reject(tx.error ?? new Error("Could not update recording storage."));
      });
    },
    async updateRecording(key, change) {
      const db = await database();
      return new Promise<StoredRecording>((resolve, reject) => {
        const tx = db.transaction("outbox", "readwrite"),
          store = tx.objectStore("outbox");
        const request = store.get(key);
        let updated: StoredRecording | undefined;
        request.onsuccess = () => {
          const current = request.result as OutboxItem | undefined;
          if (current?.kind !== "recording") {
            tx.abort();
            return;
          }
          updated = change(current);
          store.put(updated);
        };
        tx.oncomplete = () =>
          updated
            ? resolve(updated)
            : reject(new Error("Recording no longer exists."));
        tx.onerror = tx.onabort = () =>
          reject(tx.error ?? new Error("Could not update recording storage."));
      });
    },
  };
}

/** The service refused this upload for good; retrying cannot succeed. */
export class PermanentUploadError extends Error {}
/** The server invalidated this session; keep its chunks but do not retry it. */
export class StaleUploadError extends Error {}
export interface RecordingUpload {
  segment(recording: StoredRecording, segment: StoredSegment): Promise<void>;
  finish(recording: StoredRecording): Promise<void>;
}
export interface UploadState {
  pending: number;
  savedMs: number;
  error?: string;
}
export interface UploadDependencies {
  store: PlaytestOutbox;
  ownerUid(): string | undefined;
  upload: RecordingUpload;
  schedule(run: () => void, ms: number): () => void;
  changed(state: UploadState): void;
}

function initialProgress(items: OutboxItem[]) {
  const pending = items.filter((item) => item.kind === "segment").length;
  const savedMs = items.reduce(
    (saved, item) =>
      item.kind === "recording" ? Math.max(saved, item.savedMs) : saved,
    0,
  );
  const discarded: string | undefined = items.some(
    (item) => item.kind === "recording" && item.blocked,
  )
    ? "An earlier recording cannot be uploaded after access changed; its unsent audio remains on this device."
    : undefined;
  return { pending, savedMs, discarded };
}
type Progress = ReturnType<typeof initialProgress>;
function hasPendingSegments(remaining: OutboxItem[]) {
  const blocked = new Set(
    remaining.flatMap((item) =>
      item.kind === "recording" && item.blocked ? [item.id] : [],
    ),
  );
  return remaining.some(
    (item) => item.kind === "segment" && !blocked.has(item.recordingId),
  );
}
class RecordingDelivery {
  constructor(private readonly deps: UploadDependencies) {}
  async ownedItems() {
    const { deps } = this;
    const ownerUid = deps.ownerUid();
    const items = await deps.store.list();
    const recordings = new Set(
      items
        .filter(
          (item): item is StoredRecording =>
            item.kind === "recording" &&
            Boolean(ownerUid) &&
            item.ownerUid === ownerUid,
        )
        .map((item) => item.id),
    );
    return items.filter((item) =>
      recordings.has(item.kind === "recording" ? item.id : item.recordingId),
    );
  }
  private readonly segmentsOf = async (id: string) =>
    (await this.deps.store.list())
      .filter(
        (value): value is StoredSegment =>
          value.kind === "segment" && value.recordingId === id,
      )
      .sort((a, b) => a.sequence - b.sequence);
  cancelled = false;
  private async send(item: StoredRecording, progress: Progress) {
    const { deps, segmentsOf } = this;
    let recording = item;
    try {
      for (;;) {
        // Listed afresh each pass: the final segment of a recording is
        // often stored while an earlier one is still uploading, and
        // finishing from a stale list would drop it.
        const segments = await segmentsOf(item.id);
        for (const segment of segments) {
          if (this.cancelled || recording.ownerUid !== deps.ownerUid())
            return false;
          await deps.upload.segment(recording, segment);
          // First persist acknowledgement; a crash before removal simply retries an immutable upload.
          recording = await deps.store.updateRecording(
            recording.key,
            (current) => ({
              ...current,
              savedMs: Math.max(current.savedMs, segment.endMs),
            }),
          );
          await deps.store.remove(segment.key);
          progress.pending = Math.max(0, progress.pending - 1);
          progress.savedMs = recording.savedMs;
          deps.changed({
            pending: progress.pending,
            savedMs: progress.savedMs,
          });
        }
        if (this.cancelled || recording.ownerUid !== deps.ownerUid())
          return false;
        // `finished` and the segment list are read together, after every
        // upload above: nothing stored before the stop can be missed.
        recording = await deps.store.updateRecording(
          recording.key,
          (current) => current,
        );
        if ((await segmentsOf(item.id)).length) continue;
        if (recording.finished) {
          await deps.upload.finish(recording);
          await deps.store.remove(recording.key);
        }
        return true;
      }
    } catch (error) {
      if (error instanceof StaleUploadError) {
        await deps.store.updateRecording(item.key, (current) => ({
          ...current,
          blocked: true,
        }));
        progress.discarded =
          "Recording access changed. Unsent audio remains on this device.";
        deps.changed({
          pending: progress.pending,
          savedMs: progress.savedMs,
          error: progress.discarded,
        });
        return true;
      }
      if (!(error instanceof PermanentUploadError)) throw error;
      // The service will never take this recording: keeping it would block
      // every later one and fill the storage cap.
      for (const segment of await segmentsOf(item.id))
        await deps.store.remove(segment.key);
      await deps.store.remove(recording.key);
      progress.discarded = `A recording could not be saved and was discarded. ${error.message}`;
      progress.pending = (await this.ownedItems()).filter(
        (value) => value.kind === "segment",
      ).length;
      deps.changed({
        pending: progress.pending,
        savedMs: progress.savedMs,
        error: progress.discarded,
      });
    }
    return true;
  }
  async drain() {
    const { deps } = this;
    // A segment whose recording row is gone can never upload, yet would count
    // toward the storage cap forever.
    const everything = await deps.store.list();
    const known = new Set(
      everything.flatMap((item) =>
        item.kind === "recording" ? [item.id] : [],
      ),
    );
    for (const item of everything)
      if (item.kind === "segment" && !known.has(item.recordingId))
        await deps.store.remove(item.key);
    const items = await this.ownedItems();
    const progress = initialProgress(items);
    deps.changed({
      pending: progress.pending,
      savedMs: progress.savedMs,
      error: progress.discarded,
    });
    for (const item of items) {
      if (item.kind !== "recording" || item.blocked) continue;
      if (!(await this.send(item, progress))) return;
    }
    // New recordings may have arrived while a request was pending.
    const remaining = await this.ownedItems();
    return { again: hasPendingSegments(remaining) && !this.cancelled };
  }
}
/** Serial, retry-safe uploads. A failed first segment blocks later ones, preserving one gap-free saved-through time. */
export function createRecordingUploader(deps: UploadDependencies) {
  let running: Promise<void> | undefined;
  const delivery = new RecordingDelivery(deps);
  let retry = 0;
  let cancelRetry: (() => void) | undefined;
  let again = false;
  function kick(): Promise<void> {
    if (delivery.cancelled) return Promise.resolve();
    cancelRetry?.();
    cancelRetry = undefined;
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        const result = await delivery.drain();
        if (result) {
          if (result.again) again = true;
          retry = 0;
        }
      } while (again && !delivery.cancelled);
    })()
      .catch(async (error: unknown) => {
        const items = await delivery.ownedItems().catch(() => []);
        const pending = items.filter((item) => item.kind === "segment").length;
        deps.changed({
          pending,
          savedMs: 0,
          error:
            error instanceof Error
              ? error.message
              : "Upload failed. Retry uploads.",
        });
        if (!delivery.cancelled)
          cancelRetry = deps.schedule(
            () => {
              void kick();
            },
            Math.min(60000, 1000 * 2 ** Math.min(retry++, 6)),
          );
      })
      .finally(() => {
        running = undefined;
      });
    return running;
  }
  return {
    kick,
    dispose() {
      delivery.cancelled = true;
      cancelRetry?.();
    },
  };
}
