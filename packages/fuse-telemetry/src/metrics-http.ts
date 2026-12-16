import type { IncomingMessage } from "node:http";
import { RoomError, type HttpExtension } from "fuse-network-be";
import type { MetricsPeriod, TelemetryAccount } from "./contracts.js";
import {
  requireDeveloper,
  type DeveloperVerifier,
} from "./developer-access.js";
import { TelemetryAdmission } from "./limits.js";
import { MAX_EVENT_BODY_BYTES, type MetricsStore } from "./metrics.js";
import type { MetricsSessions } from "./metrics-session.js";
import type { DeveloperSecurityStore } from "./developer-security.js";

export async function readTelemetryBody(
  req: IncomingMessage,
): Promise<unknown> {
  const contentType = req.headers["content-type"]
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
  if (contentType !== "application/json")
    throw new RoomError(415, "Expected application/json");
  const length = req.headers["content-length"];
  if (
    length &&
    (!/^\d+$/.test(length) || Number(length) > MAX_EVENT_BODY_BYTES)
  )
    throw new RoomError(413, "Telemetry body exceeds 64 KiB");
  const chunks: Buffer[] = [];
  let size = 0;
  const deadline = setTimeout(
    () => req.destroy(new RoomError(408, "Request too slow")),
    10_000,
  );
  deadline.unref();
  try {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_EVENT_BODY_BYTES)
        throw new RoomError(413, "Telemetry body exceeds 64 KiB");
      chunks.push(chunk);
    }
  } finally {
    clearTimeout(deadline);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RoomError(400, "Invalid JSON");
  }
}

type MetricsOptions = {
  metrics: MetricsStore;
  developer: DeveloperVerifier;
  sessions: MetricsSessions;
  admission?: TelemetryAdmission;
  security?: DeveloperSecurityStore;
  developerPreAdmitted?: boolean;
  account?(token: string): Promise<TelemetryAccount | undefined>;
};

function metricQuery(url: URL) {
  const period = url.searchParams.get("period");
  if (period !== "day" && period !== "week" && period !== "month")
    throw new RoomError(400, "Choose day, week or month");
  if (
    [...url.searchParams.keys()].some(
      (key) => !["period", "from", "to", "gameId"].includes(key),
    ) ||
    ["period", "from", "to", "gameId"].some(
      (key) => url.searchParams.getAll(key).length > 1,
    )
  )
    throw new RoomError(400, "Invalid metric query parameters");
  const gameId = url.searchParams.get("gameId");
  return {
    period: period as MetricsPeriod,
    from: url.searchParams.get("from") ?? "",
    to: url.searchParams.get("to") ?? "",
    ...(gameId === null ? {} : { gameId }),
  };
}

function eventAccount(req: IncomingMessage, options: MetricsOptions) {
  const identity = req.headers["x-fuse-identity"];
  return typeof identity === "string" && identity.length <= 4096
    ? () => options.account?.(identity) ?? Promise.resolve(undefined)
    : undefined;
}

type MetricsRequest = {
  req: IncomingMessage;
  json: (value: unknown) => void;
  url: URL;
  address: string;
};
async function publicMetrics(
  { req, json, address, url }: MetricsRequest,
  options: MetricsOptions,
) {
  if (url.pathname === "/api/telemetry/session") {
    if (req.method !== "POST") throw new RoomError(405, "Use POST");
    json({ token: await options.sessions.issue(address) });
    return;
  }
  if (req.method !== "POST") throw new RoomError(405, "Use POST");
  options.sessions.verify(req.headers.authorization);
  const account = eventAccount(req, options);
  json(
    await options.metrics.ingest(
      await readTelemetryBody(req),
      address,
      account,
    ),
  );
}

async function developerMetrics(
  { req, json, url }: MetricsRequest,
  options: MetricsOptions,
) {
  if (req.method !== "GET") throw new RoomError(405, "Use GET");
  const principal = await requireDeveloper(req, options.developer);
  if (url.pathname === "/api/dev/me") {
    json(
      options.security
        ? {
            ...principal,
            capabilities: (await options.security.policy(principal.uid))
              .capabilities,
          }
        : principal,
    );
    return;
  }
  json(await options.metrics.metrics(metricQuery(url)));
}

export function createMetricsHttp(options: MetricsOptions): HttpExtension {
  const admission = options.admission ?? new TelemetryAdmission();
  return {
    headers: ["X-Fuse-Identity"],
    async handle(req, res, address) {
      const url = new URL(req.url ?? "/", "http://telemetry");
      if (
        ![
          "/api/telemetry/events",
          "/api/telemetry/session",
          "/api/dev/metrics",
          "/api/dev/me",
        ].includes(url.pathname)
      )
        return false;
      const json = (value: unknown) => {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(value));
      };
      const request = { req, json, url, address };
      const execute = () =>
        url.pathname.startsWith("/api/dev/")
          ? developerMetrics(request, options)
          : publicMetrics(request, options);
      if (options.developerPreAdmitted && url.pathname.startsWith("/api/dev/"))
        await execute();
      else await admission.run(address, execute);
      return true;
    },
  };
}
