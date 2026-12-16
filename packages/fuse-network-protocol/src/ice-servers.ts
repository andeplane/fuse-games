import { isRecord, isString } from "./fields.js";

/** Structural subset of RTCIceServer usable from the service/worker builds without the DOM lib. */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}
/** STUN only (ADR035: no TURN). Two providers so one unreachable STUN host cannot leave a peer host-only. */
export const DEFAULT_ICE_SERVERS: readonly IceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
];
function parseIceServer(item: unknown): IceServer | undefined {
  if (!isRecord(item)) return;
  const { urls } = item;
  const entries = (Array.isArray(urls) ? urls : [urls]).filter(isString);
  if (
    !entries.length ||
    !entries.every((url) => /^(stun|stuns):[^\s]{1,200}$/.test(url))
  )
    return;
  return { urls: entries };
}

/** The service response is validated at the client boundary; undefined means nothing usable, so the caller substitutes the defaults. */
export function parseIceServers(raw: unknown): IceServer[] | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.iceServers)) return;
  const servers = raw.iceServers
    .map(parseIceServer)
    .filter((server) => server !== undefined);
  return servers.length ? servers : undefined;
}
