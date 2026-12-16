import type { IdentityVerifier } from "fuse-platform";
import { MetricsStore } from "fuse-telemetry/metrics";
import {
  SharedTelemetryQuota,
  TelemetryAdmission,
} from "fuse-telemetry/limits";
import type { TelemetryDatabase } from "fuse-telemetry/metrics-database";
import type { DeveloperVerifier } from "fuse-telemetry/developer-access";
import {
  MemoryDeveloperSecurityStore,
  type DeveloperSecurityStore,
} from "fuse-telemetry/developer-security";
import { DebugService } from "fuse-telemetry/debug-service";
import { segmentKey, type DebugDatabase } from "fuse-telemetry/debug-store";
import type { PrivateObjectStorage } from "fuse-telemetry/storage";
import { createActionService } from "fuse-telemetry/action-service";
import type { ActionExtractor } from "fuse-telemetry/action-extractor";
import type { ActionDatabase } from "fuse-telemetry/action-store";
import type { TranscriptActionSegment } from "fuse-telemetry/action-contracts";
import type { TelemetryAccount } from "fuse-telemetry/contracts";
import { telemetryGateway } from "./telemetry-gateway.js";

export interface TelemetryServicesOptions {
  gameIds: readonly string[];
  developer: DeveloperVerifier;
  identity?: IdentityVerifier;
  analyticsAccount?(token: string): Promise<TelemetryAccount | undefined>;
  metricsDatabase: TelemetryDatabase;
  debugDatabase: DebugDatabase;
  actionDatabase: ActionDatabase;
  objects: PrivateObjectStorage;
  rateLimitKey: string;
  recordingEnabled?: boolean;
  extractor: ActionExtractor;
  now?: () => number;
  security?: DeveloperSecurityStore;
  agentEmailAllowed?: (email: string) => boolean;
  privateAdmission?: TelemetryAdmission;
  uploadAdmission?: TelemetryAdmission;
  assistantKey?: string;
  request?: typeof fetch;
}

function actionQueue(
  options: TelemetryServicesOptions,
  security: DeveloperSecurityStore,
  now: () => number,
) {
  return createActionService({
    database: options.actionDatabase,
    extractor: options.extractor,
    now,
    async ownerPolicy(uid, email) {
      const policy = await security.policy(uid);
      return {
        generation: policy.generation,
        tokenAllowed:
          policy.capabilities.includes("token") &&
          (!options.agentEmailAllowed ||
            (email !== undefined && options.agentEmailAllowed(email))),
      };
    },
    async readFailed(recordingId, sequence) {
      const segment = await options.debugDatabase.read(
        segmentKey(recordingId, sequence),
      );
      return segment?.kind === "segment" && segment.status === "failed";
    },
    async readNeighbors(recordingId, sequence) {
      const indices = [
        sequence - 2,
        sequence - 1,
        sequence,
        sequence + 1,
      ].filter((n) => n >= 0 && n < 720);
      const records = await Promise.all(
        indices.map((n) =>
          options.debugDatabase.read(segmentKey(recordingId, n)),
        ),
      );
      const segments = await Promise.all(
        records.map(async (segment): Promise<TranscriptActionSegment[]> => {
          const at = now();
          if (
            segment?.kind !== "segment" ||
            segment.transcript === undefined ||
            segment.expiresAt <= at
          )
            return [];
          // Evidence metadata is capped; the session's paginated report list retains every report.
          const reports = await options.debugDatabase.reportsInRange(
            recordingId,
            segment.startMs,
            segment.endMs,
            at,
            20,
          );
          return [
            {
              sequence: segment.sequence,
              startMs: segment.startMs,
              endMs: segment.endMs,
              text: segment.transcript,
              ...("gameId" in segment && typeof segment.gameId === "string"
                ? { gameId: segment.gameId }
                : {}),
              reportIds: reports.map((report) => report.id),
            },
          ];
        }),
      );
      return segments.flat();
    },
  });
}

/** The same composition serves production, local previews and injected integration tests. */
export function createTelemetryServices(options: TelemetryServicesOptions) {
  const now = options.now ?? Date.now;
  const security = options.security ?? new MemoryDeveloperSecurityStore();
  const games = new Set([...options.gameIds, "fuseos"]);
  const quota = new SharedTelemetryQuota(
    options.metricsDatabase,
    options.rateLimitKey,
    now,
  );
  const metrics = new MetricsStore(
    options.metricsDatabase,
    [...games],
    quota,
    now,
  );
  const debug = new DebugService({
    database: options.debugDatabase,
    objects: options.objects,
    gameIds: games,
    now,
  });
  const actions = actionQueue(options, security, now);
  const http = telemetryGateway(options, {
    metrics,
    debug,
    actions,
    games,
    quota,
    now,
    security,
  });
  return { metrics, debug, actions, http };
}
