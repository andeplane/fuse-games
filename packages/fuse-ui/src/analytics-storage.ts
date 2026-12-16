import type {
  TelemetryEvent,
  TelemetryProperty,
} from "fuse-telemetry/contracts";
import type { SafeStorage } from "./safe-storage.js";
import type { DeliveryEnvironment } from "./analytics-client.js";
export type { TelemetryEvent };
export const ANALYTICS_QUEUE_KEY = "fuse-metrics-outbox";
export const ANALYTICS_USER_KEY = "fuse-metrics-user";
export const ANALYTICS_SESSION_KEY = "fuse-metrics-session";
export const ANALYTICS_LEDGER_KEY = "fuse-metrics-rounds";
export const SESSION_IDLE_MS = 30 * 60 * 1000;
export const MAX_QUEUED_EVENTS = 200;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FORBIDDEN =
  /^(?:gameId|userId|sessionId|room|roomCode|matchId|playerId|playerName|name|email|url|token|authorization|password)$/i;
export function boundedProperties(
  properties: Record<string, unknown>,
): Record<string, TelemetryProperty> {
  const result: Record<string, TelemetryProperty> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (Object.keys(result).length >= 24) break;
    if (
      !/^[_a-zA-Z][_a-zA-Z0-9]{0,47}$/.test(key) ||
      FORBIDDEN.test(key) ||
      ["__proto__", "constructor", "prototype"].includes(key)
    )
      continue;
    if (
      value === null ||
      typeof value === "boolean" ||
      (typeof value === "number" &&
        Number.isFinite(value) &&
        Math.abs(value) <= Number.MAX_SAFE_INTEGER)
    )
      result[key] = value;
    else if (typeof value === "string") result[key] = value.slice(0, 160);
  }
  return result;
}
function validUuid(value: unknown): boolean {
  return typeof value === "string" && UUID.test(value);
}
function validIdentity(event: Partial<TelemetryEvent>) {
  return (
    validUuid(event.id) &&
    validUuid(event.userId) &&
    (event.accountUid === undefined ||
      (typeof event.accountUid === "string" &&
        /^[A-Za-z0-9_-]{1,128}$/.test(event.accountUid))) &&
    validUuid(event.sessionId)
  );
}
export function validGameId(gameId: string) {
  return /^[a-z][a-z0-9-]{0,31}$/.test(gameId);
}
export function validEventName(name: string) {
  return /^fuse\.[A-Za-z][A-Za-z0-9 ._-]{0,89}$/.test(name);
}
function validStoredEvent(
  item: unknown,
  now: () => number,
): item is TelemetryEvent {
  if (!item || typeof item !== "object") return false;
  const event = item as Partial<TelemetryEvent>;
  return (
    event.v === 1 &&
    validIdentity(event) &&
    typeof event.gameId === "string" &&
    validGameId(event.gameId) &&
    typeof event.name === "string" &&
    validEventName(event.name) &&
    typeof event.occurredAt === "number" &&
    event.occurredAt > now() - MAX_AGE &&
    event.occurredAt <= now() + 300000 &&
    !!event.properties &&
    !Array.isArray(event.properties) &&
    typeof event.properties === "object"
  );
}
export function createAnalyticsStorage(
  environment: DeliveryEnvironment,
  storage: SafeStorage,
  now: () => number,
) {
  const read = (): TelemetryEvent[] => {
    try {
      const text = storage.getItem(ANALYTICS_QUEUE_KEY) ?? "[]";
      if (text.length > 2 * 1024 * 1024) return [];
      const raw: unknown = JSON.parse(text);
      if (!Array.isArray(raw)) return [];
      return raw
        .slice(-MAX_QUEUED_EVENTS)
        .filter((item): item is TelemetryEvent => validStoredEvent(item, now))
        .map((event) => ({
          ...event,
          properties: boundedProperties(event.properties),
        }));
    } catch {
      return [];
    }
  };
  const write = (events: TelemetryEvent[]) =>
    storage.setItem(
      ANALYTICS_QUEUE_KEY,
      JSON.stringify(events.slice(-MAX_QUEUED_EVENTS)),
    );
  const session = () => {
    let userId = storage.getItem(ANALYTICS_USER_KEY);
    if (!userId || !UUID.test(userId)) {
      userId = environment.uuid();
      storage.setItem(ANALYTICS_USER_KEY, userId);
    }
    let previous: { id?: string; at?: number } = {};
    try {
      const raw: unknown = JSON.parse(
        storage.getItem(ANALYTICS_SESSION_KEY) ?? "{}",
      );
      if (raw && typeof raw === "object") previous = raw;
    } catch {
      /* corrupt local state */
    }
    const sessionId =
      typeof previous.id === "string" &&
      UUID.test(previous.id) &&
      typeof previous.at === "number" &&
      now() >= previous.at &&
      now() - previous.at < SESSION_IDLE_MS
        ? previous.id
        : environment.uuid();
    storage.setItem(
      ANALYTICS_SESSION_KEY,
      JSON.stringify({ id: sessionId, at: now() }),
    );
    return { userId, sessionId };
  };
  return { read, write, session };
}
export type LocalScope = {
  key: string;
  requires?: string;
  match?: string;
  round?: number;
};
function readLedger(storage: SafeStorage) {
  let ledger: string[] = [];
  try {
    const raw: unknown = JSON.parse(
      storage.getItem(ANALYTICS_LEDGER_KEY) ?? "[]",
    );
    if (Array.isArray(raw))
      ledger = raw
        .filter((key): key is string => typeof key === "string")
        .slice(-512);
  } catch {
    /* corrupt ledger */
  }
  return ledger;
}
export function recordScope(
  storage: SafeStorage,
  localScope: LocalScope,
  event: { sessionId: string; gameId: string; name: string },
) {
  const ledger = readLedger(storage);
  const { gameId, name } = event;
  const prefix = `${event.sessionId}/${gameId}/${localScope.key}/`;
  const key = prefix + name;
  if (
    ledger.includes(key) ||
    (localScope.requires &&
      !ledger.includes(prefix + "fuse." + localScope.requires))
  )
    return false;
  storage.setItem(
    ANALYTICS_LEDGER_KEY,
    JSON.stringify([...ledger, key].slice(-512)),
  );
  return true;
}
