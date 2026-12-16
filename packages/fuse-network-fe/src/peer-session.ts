import type { IceConfig } from "./ice-config.js";
import type {
  PeerTransportExtension,
  TransportCallbacks,
  TransportCopy,
} from "./peer-transport.js";
import type { RoomSocket } from "./room-api.js";

/**
 * What `PeerTransport` does with the room socket. A browser `WebSocket` satisfies it, so
 * `browserTransportDependencies` hands one straight over; a test passes a typed fake it drives itself.
 */
export interface RoomServiceSocket extends RoomSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  /** The frame handler is asynchronous, so a test can await the work one delivered frame starts. */
  onmessage: ((event: MessageEvent) => void | Promise<void>) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  close(code?: number, reason?: string): void;
}
/** `WebSocket.OPEN`, named here so the transport reads no browser global. */
export const SOCKET_OPEN = 1;
/**
 * Every browser surface the mesh reaches for: the RTC factory, the timers, the clock, page visibility, the room
 * socket and the ICE fetch. It defaults to the real globals, so no caller passes one; a test passes typed fakes and
 * owns time, so no unit test waits on a real 200 ms interval.
 */
export interface TransportDependencies {
  /** Monotonic milliseconds. */
  now(): number;
  /** The page is hidden: the health check stands down and the time probe does not renew. */
  hidden(): boolean;
  /** Subscribes to page visibility changes; the returned function unsubscribes. */
  onVisibilityChange(callback: () => void): () => void;
  /** A repeating timer; the returned function cancels it. */
  schedule(callback: () => void, intervalMs: number): () => void;
  /** A one-shot timer; the returned function cancels it. */
  delay(callback: () => void, ms: number): () => void;
  /** Runs `callback` in one macrotask that background timer throttling cannot delay (see `PeerMesh.defer`). */
  defer(callback: () => void): void;
  connection(configuration: RTCConfiguration): RTCPeerConnection;
  socket(url: string): RoomServiceSocket;
  /** Used for the room service's ICE list only. */
  fetcher: typeof fetch;
}
/**
 * The real browser surfaces. It is a factory, not a shared constant, because the deferral channel belongs to one
 * transport: the channel is created on first use and lives as long as the page's transport does.
 */
export function browserTransportDependencies(): TransportDependencies {
  let port: MessagePort | undefined;
  const queued: Array<() => void> = [];
  return {
    now: () => performance.now(),
    hidden: () => document.hidden,
    onVisibilityChange: (callback) => {
      document.addEventListener("visibilitychange", callback);
      return () => document.removeEventListener("visibilitychange", callback);
    },
    schedule: (callback, intervalMs) => {
      const timer = setInterval(callback, intervalMs);
      return () => clearInterval(timer);
    },
    delay: (callback, ms) => {
      const timer = setTimeout(callback, ms);
      return () => clearTimeout(timer);
    },
    defer: (callback) => {
      if (!port) {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => queued.shift()?.();
        port = channel.port2;
      }
      queued.push(callback);
      port.postMessage(null);
    },
    connection: (configuration) => new RTCPeerConnection(configuration),
    socket: (url) => new WebSocket(url),
    fetcher: (input, init) => fetch(input, init),
  };
}

/** The member identifiers remain live as the room recovers or replaces the socket. */
interface LocalMember {
  readonly id: string;
  readonly hostId: string;
  readonly connectionId: string;
  sentBytes: number;
}
export interface PeerSession {
  readonly local: LocalMember;
  readonly socket: RoomServiceSocket | undefined;
  readonly stopped: boolean;
  readonly connections: ReadonlyMap<string, string>;
  readonly deps: TransportDependencies;
  readonly ice: IceConfig;
  readonly maxFastBytes: number;
  readonly extension: PeerTransportExtension | undefined;
  readonly callbacks: TransportCallbacks;
  readonly copy: TransportCopy;
}

/** The smaller id offers; the other answers. Symmetric for every pair, so no member needs the creator to link. */
export function initiator(local: LocalMember, id: string): boolean {
  return local.id < id;
}
