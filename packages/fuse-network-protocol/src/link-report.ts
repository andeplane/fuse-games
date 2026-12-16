import { isBoolean, isString, isRecord } from "./fields.js";

/** Redacted operational telemetry. No SDP, addresses, names, tokens or arbitrary error strings. */
export interface LinkReport {
  peerId: string;
  connectionId: string;
  offerer: boolean;
  healthy: boolean;
  ageMs: number;
  ice: string;
  connection: string;
  gathering: string;
  signaling: string;
  channel: string;
  local: Record<string, number>;
  remote: Record<string, number>;
  signalling: Record<string, number>;
  attempts: number;
}
export interface LinkReportFrame {
  type: "link-report";
  version: 1;
  hidden: boolean;
  links: LinkReport[];
}
const MAX_COUNT = 1_000_000_000;
const MAX_LINKS = 10;
const MAX_ATTEMPTS = 4;
const count = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= MAX_COUNT;
const candidateTypes = ["host", "srflx", "prflx", "relay", "end", "unknown"];
const signalCounts = [
  "descriptions",
  "candidates",
  "applied",
  "buffered",
  "rejected",
  "dropped",
  "offersOut",
  "offersIn",
  "answersOut",
  "answersIn",
  "candidatesOut",
  "relayFailed",
];
function counts(
  raw: unknown,
  keys: string[],
): Record<string, number> | undefined {
  if (!isRecord(raw)) return undefined;
  const result: Record<string, number> = {};
  for (const key of keys) {
    if (raw[key] === undefined) continue;
    if (!count(raw[key])) return undefined;
    result[key] = raw[key];
  }
  return result;
}
const allowed = {
  ice: [
    "new",
    "checking",
    "connected",
    "completed",
    "disconnected",
    "failed",
    "closed",
  ],
  connection: [
    "new",
    "connecting",
    "connected",
    "disconnected",
    "failed",
    "closed",
  ],
  gathering: ["new", "gathering", "complete"],
  signaling: [
    "stable",
    "have-local-offer",
    "have-remote-offer",
    "have-local-pranswer",
    "have-remote-pranswer",
    "closed",
  ],
};

function state(value: unknown, states: string[]): string | undefined {
  return isString(value) && states.includes(value) ? value : undefined;
}

function readStates(link: Record<string, unknown>) {
  const ice = state(link.ice, allowed.ice);
  const connection = state(link.connection, allowed.connection);
  const gathering = state(link.gathering, allowed.gathering);
  const signaling = state(link.signaling, allowed.signaling);
  if (!ice || !connection || !gathering || !signaling) return;
  if (
    !isString(link.channel) ||
    !/^(drained|(?:none|connecting|open|closing|closed)\/(?:none|connecting|open|closing|closed))$/.test(
      link.channel,
    )
  )
    return undefined;
  return { ice, connection, gathering, signaling, channel: link.channel };
}

function readCounters(link: Record<string, unknown>) {
  const local = counts(link.local, candidateTypes),
    remote = counts(link.remote, candidateTypes),
    signalling = counts(link.signalling, signalCounts);
  if (!local || !remote || !signalling) return undefined;
  return { local, remote, signalling };
}

function readIdentity(link: Record<string, unknown>) {
  if (
    !isString(link.peerId) ||
    !/^[a-f0-9]{24}$/.test(link.peerId) ||
    !isString(link.connectionId) ||
    !/^[a-zA-Z0-9-]{1,80}$/.test(link.connectionId)
  )
    return;
  return { peerId: link.peerId, connectionId: link.connectionId };
}

function readLink(link: unknown): LinkReport | undefined {
  if (!isRecord(link)) return;
  const identity = readIdentity(link);
  if (
    !identity ||
    !isBoolean(link.offerer) ||
    !isBoolean(link.healthy) ||
    !count(link.ageMs) ||
    !count(link.attempts) ||
    link.attempts > MAX_ATTEMPTS
  )
    return;
  const states = readStates(link);
  if (!states) return;
  const counters = readCounters(link);
  if (!counters) return;
  return {
    ...identity,
    offerer: link.offerer,
    healthy: link.healthy,
    ageMs: link.ageMs,
    attempts: link.attempts,
    ...states,
    ...counters,
  };
}

/** Reconstruct an allowlisted record: untrusted extra properties can never become log fields. */
export function readLinkReport(raw: unknown): LinkReportFrame | undefined {
  if (
    !isRecord(raw) ||
    raw.type !== "link-report" ||
    raw.version !== 1 ||
    !isBoolean(raw.hidden) ||
    !Array.isArray(raw.links) ||
    raw.links.length > MAX_LINKS
  )
    return undefined;
  const links: LinkReport[] = [];
  for (const item of raw.links) {
    const link = readLink(item);
    if (!link) return;
    links.push(link);
  }
  return { type: "link-report", version: 1, hidden: raw.hidden, links };
}
