import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { RoomError } from "fuse-network-be";
import {
  ACTION_LIMITS,
  type ActionClaimResponse,
  type ActionItem,
  type ActionsPage,
  type ActionsQuery,
  type TranscriptActionHook,
  type TranscriptActionSegment,
} from "./action-contracts.js";
import type { ActionExtractor } from "./action-extractor.js";
import {
  actionIdentifier,
  type ActionAgentToken,
  type ActionDatabase,
  type ActionState,
} from "./action-store.js";
import {
  selectActionPage,
  RECORDINGS_PER_ACTION_PAGE,
  visible,
  type ActionCursor,
} from "./action-page.js";
import { processTranscript } from "./action-delivery.js";

export interface ActionPrincipal {
  uid: string;
  tokenId?: string;
  recordingId?: string;
  gameId?: string;
  email?: string;
}
export interface ActionServiceOptions {
  database: ActionDatabase;
  extractor: ActionExtractor;
  /** Read only nearby saved transcripts; include up to two predecessors and one successor. */
  readNeighbors: (
    recordingId: string,
    sequence: number,
  ) => Promise<TranscriptActionSegment[]>;
  /** True when this segment's transcription failed for good, so no transcript will ever arrive. */
  readFailed?: (recordingId: string, sequence: number) => Promise<boolean>;
  now?: () => number;
  randomId?: () => string;
  ownerPolicy?: (
    uid: string,
    email?: string,
  ) => Promise<{ generation: number; tokenAllowed: boolean }>;
}
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const ownerId = (principal: ActionPrincipal) =>
  principal.tokenId ? `agent_${principal.tokenId}` : principal.uid;
const checkScope = (
  principal: ActionPrincipal,
  item: { recordingId: string; gameId: string },
) => {
  if (
    (principal.recordingId && principal.recordingId !== item.recordingId) ||
    (principal.gameId && principal.gameId !== item.gameId)
  )
    throw new RoomError(403, "Action token scope denied");
};
function readCursor(parsed: unknown): ActionCursor {
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !("recording" in parsed) ||
    !("action" in parsed) ||
    !actionIdentifier(parsed.recording) ||
    typeof parsed.action !== "string" ||
    parsed.action.length > 150
  )
    throw new Error();
  return { recording: parsed.recording, action: parsed.action };
}

function decodeActionCursor(
  encoded: string | undefined,
): ActionCursor | undefined {
  if (!encoded) return;
  try {
    if (encoded.length > 500) throw new Error();
    const parsed: unknown = JSON.parse(
      Buffer.from(encoded, "base64url").toString(),
    );
    return readCursor(parsed);
  } catch {
    throw new RoomError(400, "Invalid action cursor");
  }
}

async function readActionPageStates(
  db: ActionDatabase,
  recordingId: string | undefined,
  cursor: ActionCursor | undefined,
): Promise<ActionState[]> {
  if (recordingId) {
    const state = await db.read(recordingId);
    return state ? [state] : [];
  }
  // An unscoped page resumes inside the cursor's recording before scanning subsequent recordings.
  const first = cursor ? await db.read(cursor.recording) : undefined;
  const rest = await db.list(cursor?.recording, RECORDINGS_PER_ACTION_PAGE);
  return first ? [first, ...rest] : rest;
}

type ActionOperation = "claim" | "renew" | "complete" | "release" | "dismiss";
type LeaseOperation = Exclude<ActionOperation, "claim" | "dismiss">;

function claim(
  item: ActionItem,
  rawName: unknown,
  uid: string,
  expiresAt: number,
): void {
  if (item.status !== "proposed" || item.retraction)
    throw new RoomError(
      409,
      "Action is not claimable; review status or spoken changes",
    );
  if (
    typeof rawName !== "string" ||
    !rawName.trim() ||
    rawName.length > 80 ||
    /[\u0000-\u001f]/.test(rawName)
  )
    throw new RoomError(400, "Agent name required");
  if (item.correction) {
    item.title = item.correction.title;
    item.detail = item.correction.detail;
  }
  item.status = "claimed";
  item.lease = {
    ownerId: uid,
    agentName: rawName.trim(),
    expiresAt,
    revision: item.revision + 1,
  };
}

function dismiss(
  item: ActionItem,
  note: unknown,
  principal: ActionPrincipal,
  uid: string,
  at: number,
): void {
  if (principal.tokenId)
    throw new RoomError(403, "Developer sign-in required to dismiss");
  if (item.status !== "proposed")
    throw new RoomError(409, "Only proposed actions can be dismissed");
  if (typeof note !== "string" || note.length > 1000)
    throw new RoomError(400, "Dismissal note required");
  item.status = "dismissed";
  item.resolution = { note, ownerId: uid, at };
}

function ownedLease(
  item: ActionItem,
  operation: LeaseOperation,
  uid: string,
  proof: unknown,
  secret: string | undefined,
): NonNullable<ActionItem["lease"]> {
  const lease = item.lease;
  if (
    item.status !== "claimed" ||
    lease?.ownerId !== uid ||
    typeof proof !== "string" ||
    secret !== proof
  )
    throw new RoomError(409, "Claim expired or owned by another agent");
  if (
    (operation === "renew" || operation === "complete") &&
    (item.retraction ||
      (item.correction && item.correction.revision > lease.revision))
  )
    throw new RoomError(
      409,
      "Spoken change requires review; release this action",
    );
  return lease;
}

function finishLease(
  item: ActionItem,
  operation: Exclude<LeaseOperation, "renew">,
  note: unknown,
  uid: string,
  at: number,
): void {
  if (operation === "complete") {
    if (typeof note !== "string" || !note.trim() || note.length > 1000)
      throw new RoomError(400, "Completion note required");
    item.status = "done";
    item.resolution = { note, at, ownerId: uid };
  } else item.status = item.retraction ? "retracted" : "proposed";
  item.lease = null;
}

function validTimestamp(value: unknown) {
  return (
    Number.isSafeInteger(value) &&
    Number(value) >= 0 &&
    Number(value) <= Number.MAX_SAFE_INTEGER
  );
}

function invalidPage(query: ActionsQuery) {
  return (
    (query.status &&
      !["proposed", "claimed", "done", "dismissed", "retracted"].includes(
        query.status,
      )) ||
    (query.limit !== undefined &&
      (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100))
  );
}

function validateFilters(query: ActionsQuery) {
  if (
    (query.recordingId && !actionIdentifier(query.recordingId)) ||
    (query.gameId && !actionIdentifier(query.gameId)) ||
    (query.since !== undefined && !validTimestamp(query.since)) ||
    invalidPage(query)
  )
    throw new RoomError(400, "Invalid action filters");
}

function scopeActionQuery(query: ActionsQuery, principal: ActionPrincipal) {
  validateFilters(query);
  if (principal.recordingId) {
    if (query.recordingId && query.recordingId !== principal.recordingId)
      throw new RoomError(403, "Action token scope denied");
    query = { ...query, recordingId: principal.recordingId };
  }
  if (principal.gameId) {
    if (query.gameId && query.gameId !== principal.gameId)
      throw new RoomError(403, "Action token scope denied");
    query = { ...query, gameId: principal.gameId };
  }
  return query;
}

type TokenRequest = {
  recordingId?: unknown;
  gameId?: unknown;
  expiresInMs?: unknown;
};
function tokenDuration(body: TokenRequest) {
  if (
    (!body.recordingId && !body.gameId) ||
    (body.recordingId !== undefined && !actionIdentifier(body.recordingId)) ||
    (body.gameId !== undefined && !actionIdentifier(body.gameId))
  )
    throw new RoomError(400, "Choose a recording or game scope");
  const duration = body.expiresInMs ?? 3600_000;
  if (
    !Number.isSafeInteger(duration) ||
    Number(duration) < 60_000 ||
    Number(duration) > 86400_000
  )
    throw new RoomError(400, "Token lifetime must be 1 minute to 24 hours");
  return Number(duration);
}

type ServiceContext = {
  db: ActionDatabase;
  now: () => number;
  id: () => string;
  options: ActionServiceOptions;
};

type OwnerPolicy = Awaited<
  ReturnType<NonNullable<ActionServiceOptions["ownerPolicy"]>>
>;

function verifyMintPermission(
  ownerPolicy: OwnerPolicy | undefined,
  expectedGeneration?: number,
) {
  if (
    ownerPolicy &&
    (!ownerPolicy.tokenAllowed ||
      (expectedGeneration !== undefined &&
        ownerPolicy.generation !== expectedGeneration))
  )
    throw new RoomError(403, "Developer capability required");
}

async function mintToken(
  { id, now, options, db }: ServiceContext,
  body: TokenRequest,
  uid: string,
  email?: string,
  expectedGeneration?: number,
) {
  const duration = tokenDuration(body);
  const tokenId = id(),
    secret = randomBytes(32).toString("base64url");
  const ownerPolicy = await options.ownerPolicy?.(uid, email);
  verifyMintPermission(ownerPolicy, expectedGeneration);
  const token = `fa1.${tokenId}.${secret}`;
  const record: ActionAgentToken = {
    id: tokenId,
    hash: hash(token),
    ownerId: uid,
    recordingId: typeof body.recordingId === "string" ? body.recordingId : null,
    gameId: typeof body.gameId === "string" ? body.gameId : null,
    expiresAt: now() + duration,
    revoked: false,
    ...(ownerPolicy ? { ownerGeneration: ownerPolicy.generation } : {}),
    ...(email ? { ownerEmail: email } : {}),
  };
  await db.putToken(record);
  return {
    id: tokenId,
    token,
    expiresAt: record.expiresAt,
    ...(record.recordingId ? { recordingId: record.recordingId } : {}),
    ...(record.gameId ? { gameId: record.gameId } : {}),
  };
}

function tokenOwner(
  stored: ActionAgentToken,
  ownerPolicy?: OwnerPolicy,
): ActionPrincipal | undefined {
  if (
    ownerPolicy &&
    (!stored.ownerEmail ||
      !ownerPolicy.tokenAllowed ||
      ownerPolicy.generation !== (stored.ownerGeneration ?? 0))
  )
    return;
  return {
    uid: stored.ownerId,
    tokenId: stored.id,
    ...(stored.ownerEmail ? { email: stored.ownerEmail } : {}),
    ...(stored.recordingId ? { recordingId: stored.recordingId } : {}),
    ...(stored.gameId ? { gameId: stored.gameId } : {}),
  };
}

async function verifyAgentToken(
  { db, options, now }: ServiceContext,
  token: string,
): Promise<ActionPrincipal | undefined> {
  const match = token.match(
    /^fa1\.([A-Za-z0-9_-]{1,100})\.([A-Za-z0-9_-]{43})$/,
  );
  if (!match) return;
  const stored = await db.readToken(match[1]!);
  if (
    !stored ||
    stored.revoked ||
    stored.expiresAt <= now() ||
    !timingSafeEqual(
      Buffer.from(stored.hash, "hex"),
      Buffer.from(hash(token), "hex"),
    )
  )
    return;
  const ownerPolicy = await options.ownerPolicy?.(
    stored.ownerId,
    stored.ownerEmail,
  );
  return tokenOwner(stored, ownerPolicy);
}

function leaseDuration(body: Record<string, unknown>) {
  const leaseMs = body.leaseMs ?? ACTION_LIMITS.leaseMs;
  if (
    !Number.isSafeInteger(leaseMs) ||
    Number(leaseMs) < 10_000 ||
    Number(leaseMs) > ACTION_LIMITS.maxLeaseMs
  )
    throw new RoomError(400, "Invalid lease duration");
  return Number(leaseMs);
}

function applyMutation(
  state: ActionState | undefined,
  change: {
    actionId: string;
    operation: ActionOperation;
    body: Record<string, unknown>;
    principal: ActionPrincipal;
    at: number;
    secret: string;
  },
) {
  const { actionId, operation, body, principal, at, secret } = change;
  const index = state?.items.findIndex((item) => item.id === actionId) ?? -1;
  const original = state?.items[index];
  if (!state || state.expiresAt <= at || !original)
    throw new RoomError(404, "Action not found");
  checkScope(principal, original);
  const item = visible(original, at),
    uid = ownerId(principal);
  const leaseMs = leaseDuration(body);
  if (operation === "claim") {
    claim(item, body.agentName, uid, at + leaseMs);
    state.leaseSecrets[actionId] = secret;
  } else if (operation === "dismiss") {
    dismiss(item, body.note, principal, uid, at);
  } else {
    const lease = ownedLease(
      item,
      operation,
      uid,
      body.token,
      state.leaseSecrets[actionId],
    );
    if (operation === "renew") lease.expiresAt = at + leaseMs;
    else {
      finishLease(item, operation, body.note, uid, at);
      delete state.leaseSecrets[actionId];
    }
  }
  item.updatedAt = at;
  item.revision++;
  state.items[index] = item;
  return {
    state,
    result:
      operation === "claim" || operation === "renew"
        ? { action: item, token: state.leaseSecrets[actionId]! }
        : item,
  };
}

export function createActionService(options: ActionServiceOptions) {
  const db = options.database,
    now = options.now ?? Date.now,
    id = options.randomId ?? randomUUID;
  const context = { db, now, id, options };
  const service = {
    process: processTranscript.bind(undefined, context),
    async list(
      query: ActionsQuery,
      principal: ActionPrincipal,
    ): Promise<ActionsPage> {
      query = scopeActionQuery(query, principal);
      const cursor = decodeActionCursor(query.cursor);
      if (query.recordingId && cursor && cursor.recording !== query.recordingId)
        throw new RoomError(400, "Action cursor scope mismatch");
      const limit = query.limit ?? 50,
        at = now();
      const states = await readActionPageStates(db, query.recordingId, cursor);
      return selectActionPage(states, query, cursor, at, limit);
    },
    async mutate(
      actionId: string,
      operation: ActionOperation,
      body: Record<string, unknown>,
      principal: ActionPrincipal,
    ): Promise<ActionItem | ActionClaimResponse> {
      const match = actionId.match(/^([A-Za-z0-9_-]{1,100})_([a-f0-9]{16})$/);
      if (!match) throw new RoomError(404, "Action not found");
      const at = now(),
        secret = id();
      const change = { actionId, operation, body, principal, at, secret };
      return db.transact(match[1]!, (state) => applyMutation(state, change));
    },
    mintToken: mintToken.bind(undefined, context),
    verifyAgentToken: verifyAgentToken.bind(undefined, context),
    async revokeToken(tokenId: string, uid: string) {
      if (!actionIdentifier(tokenId))
        throw new RoomError(400, "Invalid token id");
      if (!(await db.revokeToken(tokenId, uid)))
        throw new RoomError(404, "Agent token not found");
    },
  } satisfies TranscriptActionHook & Record<string, unknown>;
  return service;
}
export type ActionService = ReturnType<typeof createActionService>;
