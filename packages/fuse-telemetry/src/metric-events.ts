import { RoomError } from "fuse-network-be";
import type { TelemetryEvent, TelemetryProperty } from "./contracts.js";
import { record } from "./metrics-database.js";

export const EVENT_RETENTION = 90 * 86_400_000;
export const MAX_EVENT_BATCH = 50;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRIVATE_KEY =
  /^(?:name|username|displayname|playername|ridername|email|uid|userid|sessionid|room|roomcode|roomid|invite|inviteurl|url|.*(?:token|password|secret|authorization|capability|url)|matchid|roundid|peerid)$/i;
const EVENT_FIELDS = new Set([
  "v",
  "id",
  "gameId",
  "userId",
  "accountUid",
  "sessionId",
  "name",
  "occurredAt",
  "properties",
]);
const RESERVED_PROPERTY_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);
const MAX_EVENT_PROPERTIES = 24;
const MAX_PROPERTY_TEXT_LENGTH = 200;
const MAX_EVENT_CLOCK_SKEW_MS = 300_000;

/** Server-side privacy guard; the browser also removes game-known names and room codes before sending. */
export function scrubTelemetryText(value: string): string {
  return value
    .replace(/\p{Cf}/gu, "")
    .replace(/%(?:3[ADF]|26|2F)/gi, (text) => decodeURIComponent(text))
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]+/gi, "[url]")
    .replace(/\?[\w.%~-]+=[^\s"'<>)\]]*/g, "[query]")
    .replace(
      /\b(room|token|secret|auth|authorization|password)\s*[=:]\s*(?:(?:bearer|basic)\s+)?[^\s"'<>&,;)\]]+/gi,
      "$1=[redacted]",
    )
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, "[email]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "[token]",
    )
    .replace(/\b[0-9a-f]{24,}\b/gi, "[token]")
    .replace(/[\w-]{40,}/g, "[token]")
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim()
    .slice(0, MAX_PROPERTY_TEXT_LENGTH);
}
function validAccountUid(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/.test(value) &&
      !/^__.*__$/.test(value))
  );
}

function propertyValue(item: unknown): TelemetryProperty {
  if (typeof item === "string" && item.length <= MAX_PROPERTY_TEXT_LENGTH)
    return scrubTelemetryText(item);
  if (
    typeof item === "boolean" ||
    item === null ||
    (typeof item === "number" &&
      Number.isFinite(item) &&
      Math.abs(item) <= Number.MAX_SAFE_INTEGER)
  )
    return item;
  throw new RoomError(400, "Properties must be bounded primitive values");
}

function invalidIdentifiers(e: Record<string, unknown>) {
  return (
    !validAccountUid(e.accountUid) ||
    ![e.id, e.userId, e.sessionId].every(
      (id) => typeof id === "string" && UUID.test(id),
    )
  );
}

function parseEventProperties(
  value: unknown,
): Record<string, TelemetryProperty> {
  const input = record(value);
  if (!input || Object.keys(input).length > MAX_EVENT_PROPERTIES)
    throw new RoomError(400, "Invalid event properties");
  const properties: Record<string, TelemetryProperty> = {};
  for (const key of Object.keys(input).sort()) {
    const item = input[key];
    if (
      !/^[A-Za-z_][A-Za-z0-9_]{0,47}$/.test(key) ||
      RESERVED_PROPERTY_KEYS.has(key)
    )
      throw new RoomError(400, "Invalid property key");
    if (PRIVATE_KEY.test(key.replace(/_/g, ""))) continue;
    properties[key] = propertyValue(item);
  }
  return properties;
}
function invalidTimestamp(e: Record<string, unknown>, now: number) {
  return (
    !Number.isSafeInteger(e.occurredAt) ||
    Number(e.occurredAt) < now - EVENT_RETENTION ||
    Number(e.occurredAt) > now + MAX_EVENT_CLOCK_SKEW_MS
  );
}
function parseTelemetryEvent(
  raw: unknown,
  games: ReadonlySet<string>,
  now: number,
): TelemetryEvent {
  const e = record(raw);
  if (
    !e ||
    Object.keys(e).some((key) => !EVENT_FIELDS.has(key)) ||
    e.v !== 1 ||
    invalidIdentifiers(e) ||
    typeof e.gameId !== "string" ||
    !games.has(e.gameId) ||
    typeof e.name !== "string" ||
    !/^fuse\.[A-Za-z][A-Za-z0-9 ._-]{0,89}$/.test(e.name) ||
    invalidTimestamp(e, now)
  )
    throw new RoomError(400, "Invalid telemetry event");
  const properties = parseEventProperties(e.properties);
  return {
    v: 1,
    id: String(e.id).toLowerCase(),
    gameId: e.gameId,
    userId: String(e.userId).toLowerCase(),
    ...(typeof e.accountUid === "string" ? { accountUid: e.accountUid } : {}),
    sessionId: String(e.sessionId).toLowerCase(),
    name: e.name,
    occurredAt: Number(e.occurredAt),
    properties,
  };
}
export function parseTelemetryEvents(
  value: unknown,
  games: ReadonlySet<string>,
  now: number,
): TelemetryEvent[] {
  const body = record(value);
  if (
    !body ||
    Object.keys(body).some((key) => key !== "events") ||
    !Array.isArray(body.events) ||
    body.events.length < 1 ||
    body.events.length > MAX_EVENT_BATCH
  )
    throw new RoomError(400, "Expected 1–50 telemetry events");
  return body.events.map((raw) => parseTelemetryEvent(raw, games, now));
}
