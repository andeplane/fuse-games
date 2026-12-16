import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { AdmissionGate } from "./admission-gate.js";
import { RoomError, validCode, type RoomStore } from "./room-store.js";
import type { RoomGateway } from "./gateway.js";
import {
  RoomSocket,
  closeRefusedRoomSocket,
  type RoomSchedule,
} from "./room-socket.js";
import {
  ROOM_ROUTE,
  createRoomResponse,
  roomLookupHandlers,
  type RoomJson,
} from "./room-routes.js";
export { ROOM_LOOKUP_BURST, ROOM_LOOKUP_PER_SECOND } from "./room-routes.js";

/** Optional game-owned HTTP routes, behind the common Origin and error boundaries. */
export interface HttpExtension {
  methods?: readonly string[];
  headers?: readonly string[];
  handle(
    req: IncomingMessage,
    res: ServerResponse,
    clientAddress: string,
  ): Promise<boolean>;
}
export interface RoomHttpOptions {
  extension?: HttpExtension;
  store: RoomStore;
  gateway: RoomGateway;
  /** Decides a request's Origin header; WebSocket upgrades must always carry an allowed one. */
  allowOrigin: (origin: string, req: IncomingMessage) => boolean;
  /** Rate-limit identity for room creation and admission failures. */
  clientAddress: (req: IncomingMessage) => string;
  now?: () => number;
  /** Runs the socket authentication deadline and the refused-socket cut-off; returns the cancellation. Defaults to an unreferenced timer. */
  schedule?: (callback: () => void, delayMs: number) => () => void;
  /** Structured operational log. Entries never carry a request URL, a token or a frame. */
  log?: (entry: Record<string, unknown>) => void;
  /** Local development only: serve this built frontend with single-page fallback. Production serves no files. */
  staticDirectory?: string;
  /** The deployed source revision, reported by the health route so a frontend release can wait for the backend it needs. */
  revision?: string;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
async function serveStatic(
  root: string,
  pathname: string,
  method: string,
  res: ServerResponse,
): Promise<boolean> {
  if (method !== "GET" && method !== "HEAD") return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  const base = path.resolve(root);
  let file = path.resolve(base, `.${decoded}`);
  if (file !== base && !file.startsWith(base + path.sep)) return false;
  let info = await stat(file).catch(() => undefined);
  // A directory serves its own page: a second game's build lives at /<game>/index.html beside the first's.
  if (info?.isDirectory()) {
    file = path.join(file, "index.html");
    info = await stat(file).catch(() => undefined);
  }
  if (!info?.isFile()) {
    // Navigations fall back to the app shell; a missing asset stays a 404.
    if (path.extname(decoded)) return false;
    file = path.join(base, "index.html");
    info = await stat(file).catch(() => undefined);
    if (!info?.isFile()) return false;
  }
  const body = await readFile(file);
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream",
    "Content-Length": body.length,
  });
  res.end(method === "HEAD" ? undefined : body);
  return true;
}

export interface RoomServer extends Server {
  /** Drops open WebSockets without a close handshake, so shutdown cannot wait on an unresponsive client. */
  terminateSockets(): void;
}

/** Apply the Origin policy and answer preflights before dispatch or body reads. */
function acceptHttpRequest(
  options: RoomHttpOptions,
  req: IncomingMessage,
  res: ServerResponse,
): boolean {
  const origin = req.headers.origin;
  if (origin && !options.allowOrigin(origin, req)) {
    res.writeHead(403);
    res.end("Origin denied");
    return false;
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") {
    res.setHeader(
      "Access-Control-Allow-Methods",
      ["GET", "POST", "OPTIONS", ...(options.extension?.methods ?? [])].join(
        ", ",
      ),
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      [
        "Content-Type",
        "Authorization",
        ...(options.extension?.headers ?? []),
      ].join(", "),
    );
    // `/ice` carries `Authorization`, so a cross-origin page preflights it on every admission without this.
    res.setHeader("Access-Control-Max-Age", "600");
    res.writeHead(204);
    res.end();
    return false;
  }
  return true;
}

type LogFailure = (kind: string, error: unknown) => void;
interface RoomEndpoint {
  options: RoomHttpOptions;
  store: RoomStore;
  gateway: RoomGateway;
  now: () => number;
  logFailure: LogFailure;
}
function healthResponse(
  pathname: string,
  options: RoomHttpOptions,
  gateway: RoomGateway,
  json: RoomJson,
): boolean {
  if (pathname === "/api/health" || pathname === "/healthz") {
    json({
      ok: true,
      ...(options.revision ? { revision: options.revision } : {}),
    });
    return true;
  }
  if (pathname === "/api/ready" || pathname === "/readyz") {
    json(
      {
        ok: gateway.state !== "failed",
        state: gateway.state,
        connections: gateway.connections,
        socketCapacity: gateway.capacity,
      },
      gateway.state === "failed" ? 503 : 200,
    );
    return true;
  }
  return false;
}
function roomRequests(
  { options, store, gateway, now, logFailure }: RoomEndpoint,
  handleRoomLookup: ReturnType<typeof roomLookupHandlers>,
) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!acceptHttpRequest(options, req, res)) return;
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url ?? "/", "http://gateway");
      if (healthResponse(url.pathname, options, gateway, json)) return;
      if (url.pathname === "/api/rooms" && req.method === "POST") {
        await createRoomResponse(options, store, now, req, url, json);
        return;
      }
      if (await handleRoomLookup(req, url, json)) return;
      if (await options.extension?.handle(req, res, options.clientAddress(req)))
        return;
      if (
        url.pathname !== "/api" &&
        !url.pathname.startsWith("/api/") &&
        options.staticDirectory &&
        (await serveStatic(
          options.staticDirectory,
          url.pathname,
          req.method ?? "GET",
          res,
        ))
      )
        return;
      json({ error: "Not found" }, 404);
    } catch (error) {
      logFailure("http-operation", error);
      json(
        {
          error:
            error instanceof RoomError
              ? error.message
              : "Room service unavailable",
        },
        error instanceof RoomError ? error.status : 503,
      );
    }
  };
}
function requestedRoom(
  req: IncomingMessage,
  options: RoomHttpOptions,
): string | undefined {
  // An unparsable request target must be refused, not thrown: this handler runs outside the HTTP try/catch.
  let url: URL;
  try {
    url = new URL(req.url ?? "/", "http://gateway");
  } catch {
    return;
  }
  const origin = req.headers.origin,
    route = url.pathname.match(ROOM_ROUTE);
  if (
    !origin ||
    !options.allowOrigin(origin, req) ||
    route?.[2] !== "ws" ||
    !validCode(route[1]!)
  ) {
    return;
  }
  return route[1]!;
}
function roomUpgrades(
  server: Server,
  sockets: WebSocketServer,
  { options, gateway, logFailure }: RoomEndpoint,
  admissions: AdmissionGate,
  schedule: RoomSchedule,
) {
  server.on("upgrade", (req, socket, head) => {
    const forbidden = () => {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    };
    const code = requestedRoom(req, options);
    if (code === undefined) return forbidden();
    // The request carries no credential: the socket authenticates with its first frame, inside the admission
    // slot taken below, so unauthenticated sockets are bounded per address and in total like any other admission.
    let upgraded: WebSocket | undefined;
    socket.on("error", () => socket.destroy());
    const address = options.clientAddress(req);
    void admissions
      .run(address, () =>
        new Promise<void>((resolve, reject) => {
          if (socket.destroyed) {
            reject(new RoomError(503, "Connection closed"));
            return;
          }
          // ws can reject malformed upgrade headers without invoking its callback.
          // Release the pending slot when that rejected connection closes.
          const aborted = () =>
            reject(new RoomError(400, "Invalid WebSocket upgrade"));
          socket.once("close", aborted);
          sockets.handleUpgrade(req, socket, head, (ws) => {
            socket.off("close", aborted);
            upgraded = ws;
            new RoomSocket({
              ws,
              code,
              address,
              gateway,
              schedule,
              resolve,
              reject,
            }).listen();
          });
        }).catch(async (error: unknown) => {
          // A refused upgraded socket still occupies a Cloud Run request until the close handshake finishes.
          // Keep its pending slot until then, so repeated refusals cannot bypass the concurrency budget.
          if (upgraded) await closeRefusedRoomSocket(upgraded, error, schedule);
          throw error;
        }),
      )
      .catch((error) => {
        logFailure("admission", error);
        if (!upgraded && !socket.destroyed)
          socket.end(
            `HTTP/1.1 ${error instanceof RoomError && error.status === 429 ? "429 Too Many Requests" : "503 Service Unavailable"}\r\nConnection: close\r\n\r\n`,
          );
      });
  });
}

/** The room service's HTTP and WebSocket surface, shared by the Cloud Run service and the local development service. */
export function createRoomServer(options: RoomHttpOptions): RoomServer {
  const { store, gateway } = options,
    now = options.now ?? Date.now;
  const schedule =
    options.schedule ??
    ((callback: () => void, delayMs: number) => {
      const timer = setTimeout(callback, delayMs);
      timer.unref();
      return () => clearTimeout(timer);
    });
  // Never log requests, query strings, room tokens or raw transport frames.
  const log =
    options.log ??
    ((entry: Record<string, unknown>) => console.error(JSON.stringify(entry)));
  const logFailure = (kind: string, error: unknown) =>
    log({
      kind,
      errorType: error instanceof Error ? error.name : "unknown",
      code: (error as { code?: unknown })?.code,
    });
  const admissions = new AdmissionGate(store.database, now, log);
  // Count only aggregate refusals, without room IDs or addresses. Emit one bounded record per 30 misses;
  // log-based metrics can sum these across instances without a shared database write per request.
  let lookupMisses = 0;
  const recordLookupMiss = () => {
    if (++lookupMisses >= 30) {
      log({ kind: "room-lookup-misses", count: lookupMisses });
      lookupMisses = 0;
    }
  };
  const handleRoomLookup = roomLookupHandlers(options, now, recordLookupMiss);
  const endpoint = { options, store, gateway, now, logFailure };
  const handle = roomRequests(endpoint, handleRoomLookup);
  const server = createServer((req, res) => {
    // node:http drops the handler's promise. What rejects here is whatever the boundary above could
    // not answer, so it must neither hang nor become an unhandled rejection that ends the process.
    // A failure before the response started (the Origin decision threw) still gets a status; one
    // after it started cannot, so that connection is dropped. The body never carries the error.
    handle(req, res).catch((error: unknown) => {
      logFailure("http-handler", error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      try {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Room service unavailable" }));
      } catch {
        // A header set before the failure can make even this answer unwritable.
        res.destroy();
      }
    });
  });
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 32_000,
    perMessageDeflate: false,
  });
  roomUpgrades(server, sockets, endpoint, admissions, schedule);
  server.on("close", () => {
    sockets.close();
  });
  return Object.assign(server, {
    terminateSockets: () => {
      for (const client of sockets.clients) client.terminate();
    },
  });
}
