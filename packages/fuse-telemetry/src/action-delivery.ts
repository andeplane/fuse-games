import { createHash } from "node:crypto";
import {
  ACTION_LIMITS,
  type TranscriptActionSegment,
  type TranscriptActionInput,
} from "./action-contracts.js";
import {
  validateActionCandidates,
  type ActionCandidate,
  type ActionExtractionInput,
} from "./action-extractor.js";
import {
  actionIdentifier,
  type ActionState,
  type ActionDatabase,
} from "./action-store.js";
import type { ActionServiceOptions } from "./action-service.js";
import { reconcileCandidates } from "./action-reconciliation.js";

/** Stands in `processed` for a segment that will never be transcribed. */
const SKIPPED = "0".repeat(64);
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const integer = (value: unknown, max: number) =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= max;
function invalidReportIds(segment: TranscriptActionSegment) {
  return (
    segment.reportIds &&
    (!Array.isArray(segment.reportIds) ||
      segment.reportIds.length > 20 ||
      !segment.reportIds.every(actionIdentifier))
  );
}

function validateSegment(segment: TranscriptActionSegment) {
  if (
    (segment.gameId !== undefined && !actionIdentifier(segment.gameId)) ||
    !integer(segment.sequence, ACTION_LIMITS.segments - 1) ||
    !integer(segment.startMs, 7_200_000) ||
    !integer(segment.endMs, 7_200_000) ||
    segment.endMs <= segment.startMs ||
    typeof segment.text !== "string" ||
    segment.text.length > 32_000 ||
    invalidReportIds(segment)
  )
    throw new Error("Invalid action transcript segment");
}
function transcriptContext(
  input: TranscriptActionInput,
  neighbors: TranscriptActionSegment[],
) {
  if (neighbors.length > 4) throw new Error("Action context exceeds budget");
  for (const neighbor of neighbors) validateSegment(neighbor);
  const canonical = (
    segment: TranscriptActionSegment,
  ): TranscriptActionSegment => ({
    sequence: segment.sequence,
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text,
    gameId: segment.gameId ?? input.gameId,
    reportIds: segment.reportIds ?? [],
  });
  const segments = [
    ...neighbors
      .filter((segment) => segment.sequence !== input.sequence)
      .map(canonical),
    canonical({
      ...input,
      // Worker deliveries carry transcript data, while saved context owns
      // report links added separately through the reporting endpoint.
      reportIds:
        neighbors.find((segment) => segment.sequence === input.sequence)
          ?.reportIds ?? input.reportIds,
    }),
  ].sort((a, b) => a.sequence - b.sequence);
  const bySequence = new Map(
    segments.map((segment) => [segment.sequence, segment]),
  );
  if (bySequence.size !== segments.length)
    throw new Error("Duplicate action context");
  return { segments, bySequence };
}

function previousContext(
  input: TranscriptActionInput,
  current: TranscriptActionSegment,
  preceding: TranscriptActionSegment | undefined,
  gameId: string,
) {
  const previous =
    preceding?.endMs === current.startMs &&
    (preceding.gameId ?? input.gameId) === gameId
      ? preceding
      : undefined;
  const prior = previous
    ? [
        {
          ...previous,
          text: previous.text.slice(-ACTION_LIMITS.contextChars),
        },
      ]
    : [];
  return { previous, prior };
}

function accountForSkipped(state: ActionState, skipped: number[]) {
  const earliest = skipped.at(-1);
  if (earliest !== undefined) {
    if (earliest > 0 && !state.processed[String(earliest - 1)])
      throw new Error(
        "Previous action extraction is not complete; retry delivery",
      );
    for (const sequence of skipped)
      state.processed[String(sequence)] ??= SKIPPED;
  }
}

type SegmentWindow = {
  input: TranscriptActionInput;
  current: TranscriptActionSegment;
  prior: TranscriptActionSegment[];
  skipped: number[];
};

function acquireRecording(
  stored: ActionState | undefined,
  { input, current, prior, skipped }: SegmentWindow,
  lease: string,
  startedAt: number,
) {
  const state: ActionState = stored ?? {
    recordingId: input.recordingId,
    gameId: input.gameId,
    items: [],
    processed: {},
    leaseSecrets: {},
    extractionLease: null,
    expiresAt: startedAt + ACTION_LIMITS.retentionMs,
  };
  if (state.expiresAt <= startedAt) throw new Error("Action recording expired");
  accountForSkipped(state, skipped);
  const predecessor = state.processed[String(current.sequence - 1)];
  // Saved text is not enough: a later cancellation/correction must see
  // the actions committed by every earlier extraction, even empty ones.
  // Reject rather than wait while another delivery owns that work.
  if (current.sequence > 0 && !predecessor)
    throw new Error(
      "Previous action extraction is not complete; retry delivery",
    );
  const fingerprint = hash(JSON.stringify([current, prior, predecessor]));
  if (state.processed[String(current.sequence)] === fingerprint)
    return { result: undefined };
  if (state.extractionLease && state.extractionLease.expiresAt > startedAt)
    throw new Error("Action extraction busy; retry delivery");
  state.extractionLease = {
    token: lease,
    expiresAt: startedAt + 10 * 60_000,
  };
  return { state, result: { state, fingerprint } };
}

function matchingActions(state: ActionState, gameId: string) {
  return state.items
    .filter((item) => item.gameId === gameId)
    .map(({ id, title, status }) => ({
      id,
      title,
      status,
      detail: "",
    }));
}

function* segmentWindows(
  current: TranscriptActionSegment,
  prior: TranscriptActionSegment[],
  existing: ActionExtractionInput["existing"],
) {
  for (
    let offset = 0;
    offset < current.text.length;
    offset += ACTION_LIMITS.transcriptChars - 1000
  ) {
    const text = current.text.slice(
      offset,
      offset + ACTION_LIMITS.transcriptChars,
    );
    yield {
      currentSequence: current.sequence,
      segments: [...prior, { ...current, text }],
      existing: existing.map((item) => ({ ...item })),
    };
  }
}

type DeliveryContext = {
  db: ActionDatabase;
  now: () => number;
  id: () => string;
  options: ActionServiceOptions;
};
function releaseExtraction(state: ActionState | undefined, lease: string) {
  if (state?.extractionLease?.token === lease) {
    state.extractionLease = null;
    return { state, result: undefined };
  }
  return { result: undefined };
}

function commitExtraction(
  stored: ActionState | undefined,
  delivery: {
    lease: string;
    now: () => number;
    candidates: ActionCandidate[];
    bySequence: Map<number, TranscriptActionSegment>;
    input: TranscriptActionInput;
    gameId: string;
    current: TranscriptActionSegment;
    fingerprint: string;
  },
) {
  const {
    lease,
    now,
    candidates,
    bySequence,
    input,
    gameId,
    current,
    fingerprint,
  } = delivery;
  if (!stored || stored.extractionLease?.token !== lease)
    throw new Error("Stale action extraction lease");
  const updatedAt = now();
  reconcileCandidates(stored.items, candidates, bySequence, {
    recordingId: input.recordingId,
    gameId,
    sequence: current.sequence,
    updatedAt,
  });
  stored.processed[String(current.sequence)] = fingerprint;
  stored.extractionLease = null;
  return { state: stored, result: undefined };
}

function verifiedCandidates(
  actions: ActionCandidate[],
  extraction: ActionExtractionInput,
  previous: TranscriptActionSegment | undefined,
  current: TranscriptActionSegment,
) {
  return validateActionCandidates(
    { actions },
    {
      ...extraction,
      segments: [...(previous ? [previous] : []), current],
    },
  );
}

function affectedSegments(
  segments: TranscriptActionSegment[],
  input: TranscriptActionInput,
) {
  return segments.filter(
    (segment) =>
      segment.sequence === input.sequence ||
      segment.sequence === input.sequence + 1,
  );
}

export async function processTranscript(
  { db, now, id, options }: DeliveryContext,
  input: TranscriptActionInput,
): Promise<void> {
  if (!actionIdentifier(input.recordingId) || !actionIdentifier(input.gameId))
    throw new Error("Invalid action recording");
  validateSegment(input);
  const neighbors = await options.readNeighbors(
    input.recordingId,
    input.sequence,
  );
  const { segments, bySequence } = transcriptContext(input, neighbors);
  // A late predecessor also processes its immediate successor, repairing chunk-crossing directives.
  for (const current of affectedSegments(segments, input)) {
    const gameId = current.gameId ?? input.gameId;
    // Segments just before this one that failed transcription for good.
    // They carry no directives, so they must not hold up every later one.
    const skipped: number[] = [];
    const preceding = bySequence.get(current.sequence - 1);
    if (current.sequence > 0 && !preceding) {
      for (
        let earlier = current.sequence - 1;
        earlier >= 0 &&
        (await options.readFailed?.(input.recordingId, earlier)) === true;
        earlier--
      )
        skipped.push(earlier);
      if (!skipped.length)
        throw new Error(
          "Previous transcript is not ready; retry action extraction",
        );
    }
    const { previous, prior } = previousContext(
      input,
      current,
      preceding,
      gameId,
    );
    const lease = id(),
      startedAt = now();
    const window = { input, current, prior, skipped };
    const acquired = await db.transact(input.recordingId, (stored) =>
      acquireRecording(stored, window, lease, startedAt),
    );
    if (!acquired) continue;
    const { state, fingerprint } = acquired;
    try {
      const candidates: ActionCandidate[] = [];
      const existing = matchingActions(state, gameId);
      for (const extraction of segmentWindows(current, prior, existing)) {
        candidates.push(
          ...verifiedCandidates(
            await options.extractor.extract(extraction),
            extraction,
            previous,
            current,
          ),
        );
      }
      await db.transact(input.recordingId, (stored) =>
        commitExtraction(stored, {
          lease,
          now,
          candidates,
          bySequence,
          input,
          gameId,
          current,
          fingerprint,
        }),
      );
    } catch (error) {
      await db.transact(input.recordingId, (state) =>
        releaseExtraction(state, lease),
      );
      throw error;
    }
  }
}
