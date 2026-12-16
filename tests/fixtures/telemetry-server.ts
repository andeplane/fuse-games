import { composeHttp } from "fuse-platform";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import { RoomError, type HttpExtension } from "fuse-network-be";

type ErrorFormat = "status" | "json";
function sendError(res: ServerResponse, error: unknown, errors: ErrorFormat) {
  const status = error instanceof RoomError ? error.status : 500;
  if (errors === "status") {
    res.writeHead(status);
    res.end();
    return;
  }
  res.writeHead(status, {
    "content-type": "application/json",
  });
  res.end(
    JSON.stringify({
      error: error instanceof RoomError ? error.message : "Server error",
    }),
  );
}

export function serveInsights(
  t: TestContext,
  http: HttpExtension,
  worker: HttpExtension,
) {
  return serveTelemetry(t, composeHttp(worker, http), "json");
}

export async function serveTelemetry(
  t: TestContext,
  routes: HttpExtension,
  errors: ErrorFormat = "status",
) {
  const server = createServer((req, res) => {
    void routes
      .handle(req, res, "127.0.0.1")
      .then((handled) => {
        if (!handled) {
          res.writeHead(404);
          res.end();
        }
      })
      .catch((error: unknown) => {
        sendError(res, error, errors);
      });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return address;
}
