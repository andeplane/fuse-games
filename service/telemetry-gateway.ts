import { createHmac } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  RoomError,
  rateLimitAddress,
  type HttpExtension,
} from "fuse-network-be";
import { composeHttp } from "fuse-platform";
import type { MetricsStore } from "fuse-telemetry/metrics";
import { createWorkspaceHttp } from "fuse-telemetry/workspace-http";
import { createMetricsHttp } from "fuse-telemetry/metrics-http";
import { MetricsSessions } from "fuse-telemetry/metrics-session";
import {
  type SharedTelemetryQuota,
  TelemetryAdmission,
} from "fuse-telemetry/limits";
import {
  developerBearer,
  requireDeveloper,
  type DeveloperPrincipal,
} from "fuse-telemetry/developer-access";
import {
  auditDeveloper,
  authorizeDeveloper,
  type DeveloperSecurityStore,
  type DeveloperCapability,
  type DeveloperPolicy,
} from "fuse-telemetry/developer-security";
import type { DebugService } from "fuse-telemetry/debug-service";
import { createDebugHttpExtension } from "fuse-telemetry/debug-http";
import type { ActionService } from "fuse-telemetry/action-service";
import { createActionHttp } from "fuse-telemetry/action-http";
import type { TelemetryServicesOptions } from "./telemetry-services.js";

/** Namespaces owned by developer insights, leaving other /api/dev extensions alone. */
export const isDeveloperInsightsPath = (path: string): boolean =>
  /^\/api\/dev\/(?:me|metrics|events|catalog|assistant|github|reports|recordings|actions|agent-tokens)(?:\/|$)/.test(
    path,
  );

type Dependencies = {
  metrics: MetricsStore;
  debug: DebugService;
  actions: ActionService;
  games: Set<string>;
  quota: SharedTelemetryQuota;
  now: () => number;
  security: DeveloperSecurityStore;
};
type Gates = { admission: TelemetryAdmission; uploads: TelemetryAdmission };

function recordingPath(path: string) {
  return (
    path === "/api/telemetry/recordings" ||
    path.startsWith("/api/telemetry/recordings/")
  );
}

function guardPrivate(
  privateRoutes: HttpExtension,
  quota: SharedTelemetryQuota,
  { admission, uploads }: Gates,
): HttpExtension {
  const isGuarded = (path: string) =>
    isDeveloperInsightsPath(path) || recordingPath(path);
  return {
    methods: privateRoutes.methods,
    headers: privateRoutes.headers,
    async handle(req, res, address) {
      const path = new URL(req.url ?? "/", "http://telemetry").pathname;
      if (!path.startsWith("/api/telemetry/") && !path.startsWith("/api/dev/"))
        return false;
      if (path.startsWith("/api/dev/") && !isDeveloperInsightsPath(path))
        return false;
      const heavy =
        req.method === "PUT" ||
        (req.method === "POST" && path === "/api/telemetry/reports");
      const execute = async () => {
        await quota.consume([
          {
            dimension: "private-api",
            identity: rateLimitAddress(address),
            cost: 1,
            limit: 300,
            windowMs: 60_000,
          },
        ]);
        return privateRoutes.handle(req, res, address);
      };
      return isGuarded(path)
        ? execute()
        : (heavy ? uploads : admission).run(address, execute);
    },
  };
}

function requiredCapability(
  path: string,
  req: IncomingMessage,
  recordingRoute: boolean,
): DeveloperCapability {
  return path.startsWith("/api/dev/agent-tokens") ||
    (path.startsWith("/api/dev/github") && req.method !== "GET") ||
    (path.startsWith("/api/dev/actions/") && req.method !== "GET")
    ? "token"
    : recordingRoute
      ? "record"
      : "read";
}

function needsStepUp(path: string, req: IncomingMessage) {
  return (
    (path === "/api/dev/github" && req.method === "POST") ||
    (path === "/api/telemetry/recordings" && req.method === "POST") ||
    (path === "/api/dev/agent-tokens" && req.method === "POST")
  );
}

function checkDeveloperProfile(
  principal: DeveloperPrincipal,
  policy: DeveloperPolicy,
) {
  if (!policy.capabilities.length)
    throw new RoomError(403, "Developer access revoked");
  if (
    policy.notBefore &&
    (principal.authTime === undefined || principal.authTime < policy.notBefore)
  )
    throw new RoomError(401, "Sign in again after your access changed");
}

function auditResource(path: string) {
  return path.length <= 240 && /^\/[A-Za-z0-9_/-]+$/.test(path)
    ? path
    : "invalid-path";
}

function securedGateway(
  options: TelemetryServicesOptions,
  routes: HttpExtension,
  { admission, uploads }: Gates,
  { security, now }: Dependencies,
): HttpExtension {
  return {
    methods: routes.methods,
    headers: routes.headers,
    async handle(req, res, address) {
      const path = new URL(req.url ?? "/", "http://telemetry").pathname;
      const developerRoute = isDeveloperInsightsPath(path);
      const recordingRoute = recordingPath(path);
      const agent =
        (path === "/api/dev/actions" || path.startsWith("/api/dev/actions/")) &&
        developerBearer(req).startsWith("fa1.");
      if (!developerRoute && !recordingRoute)
        return routes.handle(req, res, address);
      return (req.method === "PUT" ? uploads : admission).run(
        address,
        async () => {
          if (!agent) {
            const principal = await requireDeveloper(req, options.developer);
            const at = now();
            const capability = requiredCapability(path, req, recordingRoute);
            if (path === "/api/dev/me") {
              const policy = await security.policy(principal.uid);
              checkDeveloperProfile(principal, policy);
            } else {
              const stepUp = needsStepUp(path, req);
              await authorizeDeveloper(
                security,
                principal,
                capability,
                at,
                stepUp,
              );
            }
            const resource = auditResource(path);
            await auditDeveloper(
              security,
              principal,
              `${req.method ?? "UNKNOWN"} ${capability}`,
              resource,
              at,
            );
          }
          return routes.handle(req, res, address);
        },
      );
    },
  };
}

export function telemetryGateway(
  options: TelemetryServicesOptions,
  deps: Dependencies,
) {
  const { games, quota, now, actions, debug, metrics, security } = deps;
  const privateRoutes = composeHttp(
    createWorkspaceHttp({
      database: options.metricsDatabase,
      games,
      developer: options.developer,
      quota,
      secret: options.rateLimitKey,
      apiKey: options.assistantKey,
      request: options.request ?? fetch,
      now,
      actions,
    }),
    createDebugHttpExtension({
      service: debug,
      verifier: options.developer,
      identity: options.identity,
      recordingEnabled: options.recordingEnabled ?? false,
      security,
      now,
      reportIdentity: (_request, address) =>
        createHmac("sha256", options.rateLimitKey)
          .update(rateLimitAddress(address))
          .digest("hex"),
    }),
    createActionHttp(actions, options.developer, security, now),
  );
  const admission = options.privateAdmission ?? new TelemetryAdmission(now);
  // Screenshot reports and audio chunks buffer megabytes each, and reports
  // are anonymous. The instance also holds every room's signalling sockets,
  // so far fewer of these may be in flight than of the small requests.
  const uploads = options.uploadAdmission ?? new TelemetryAdmission(now, 8, 2);
  const gates = { admission, uploads };
  const protectedRoutes = guardPrivate(privateRoutes, quota, gates);
  const routes = composeHttp(
    createMetricsHttp({
      metrics,
      account: options.analyticsAccount,
      developer: options.developer,
      sessions: new MetricsSessions(options.rateLimitKey, quota, now),
      security,
      developerPreAdmitted: true,
    }),
    protectedRoutes,
  );
  return securedGateway(options, routes, gates, deps);
}
