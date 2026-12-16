import type { Firestore } from "@google-cloud/firestore";
import { RoomError, type HttpExtension } from "fuse-network-be";
import {
  composeHttp,
  createIdentityVerifier,
  type IdentityVerifier,
} from "fuse-platform";
import {
  createDeveloperVerifier,
  DEVELOPER_EMAILS,
} from "fuse-telemetry/developer-access";
import { OpenAITranscriber } from "fuse-telemetry/openai";
import {
  createWorkerVerifier,
  TranscriptionWorker,
  transcriptionWorkerHttp,
} from "fuse-telemetry/worker";
import type { AudioTranscriber } from "fuse-telemetry/transcription";
import { createOpenAIActionExtractor } from "fuse-telemetry/action-extractor";
import { telemetryConfiguration } from "./telemetry-config.js";
import { platform } from "./history.js";
import { parseAccount } from "fuse-platform";
import { isDeveloperInsightsPath } from "./telemetry-gateway.js";
import {
  createTelemetryServices,
  type TelemetryServicesOptions,
} from "./telemetry-services.js";
import { productionStores, unavailableExtractor } from "./telemetry-storage.js";
export { createTelemetryServices, type TelemetryServicesOptions };
export {
  createMemoryTelemetry,
  createLocalTelemetry,
} from "./telemetry-storage.js";

export const telemetryUnavailable: HttpExtension = {
  async handle(req, res) {
    const path = new URL(req.url ?? "/", "http://telemetry").pathname;
    // Every player's browser posts here. Until insights are configured that
    // is an expected, quiet "not here" that clients drop, not a logged
    // failure they retry.
    if (path === "/api/telemetry/events" || path === "/api/telemetry/session") {
      res.writeHead(404, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ error: "Metrics are not configured" }));
      return true;
    }
    if (
      path.startsWith("/api/telemetry/") ||
      isDeveloperInsightsPath(path) ||
      path === "/api/internal/transcription"
    )
      throw new RoomError(
        503,
        "Developer insights are not configured on this service",
      );
    return false;
  },
};

export interface AnalyticsProfiles {
  doc(uid: string): {
    get(): Promise<{ data(): Record<string, unknown> | undefined }>;
  };
}
/** Resolve names exclusively from the verified account's server-owned profile. */
export function createAnalyticsAccountResolver(
  verify: IdentityVerifier,
  profiles: AnalyticsProfiles,
): NonNullable<TelemetryServicesOptions["analyticsAccount"]> {
  return async (token) => {
    const uid = await verify(token);
    if (!uid) return undefined;
    const account = parseAccount(
      platform,
      (await profiles.doc(uid).get()).data() ?? {},
    );
    return {
      uid,
      name: account.username ?? account.name ?? "Signed-in player",
    };
  };
}

export function createProductionTelemetry(options: {
  firestore: Firestore;
  prefix: string;
  projectId: string;
  gameIds: readonly string[];
  environment: Readonly<Record<string, string | undefined>>;
}): HttpExtension {
  const config = telemetryConfiguration(options.environment);
  if (!config) return telemetryUnavailable;
  // No ephemeral fallback in production: accepted screenshots must survive instance shutdown.
  if (!config.bucket)
    throw new Error("TELEMETRY_BUCKET is required when telemetry is enabled");
  const verifyAccount = createIdentityVerifier(
    options.environment.FIREBASE_PROJECT_ID ?? options.projectId,
  );
  const services = createTelemetryServices({
    gameIds: options.gameIds,
    developer: createDeveloperVerifier(
      options.environment.FIREBASE_PROJECT_ID ?? options.projectId,
    ),
    identity: createIdentityVerifier(
      options.environment.FIREBASE_PROJECT_ID ?? options.projectId,
    ),
    analyticsAccount: createAnalyticsAccountResolver(
      verifyAccount,
      options.firestore.collection(`${options.prefix}-users`),
    ),
    agentEmailAllowed: (email) => DEVELOPER_EMAILS.has(email),
    ...productionStores(options, config.bucket),
    rateLimitKey: config.rateLimitKey,
    assistantKey: config.openaiKey,
    recordingEnabled: config.recordingEnabled,
    extractor: config.openaiKey
      ? createOpenAIActionExtractor({
          apiKey: config.openaiKey,
          model: config.actionModel,
          fetch,
        })
      : unavailableExtractor,
  });
  if (!config.recordingEnabled)
    return composeHttp(services.http, telemetryUnavailable);
  const transcriber: AudioTranscriber = new OpenAITranscriber({
    apiKey: config.openaiKey!,
    model: config.transcriptionModel,
    fetch,
  });
  const worker = new TranscriptionWorker({
    service: services.debug,
    transcriber,
    bucket: config.bucket,
    afterTranscript: (input) => services.actions.process(input),
  });
  const handleWorker = transcriptionWorkerHttp(
    worker,
    createWorkerVerifier(config.pushAudience!, config.pushServiceAccount!),
  );
  return composeHttp(
    { handle: (req, res) => handleWorker(req, res) },
    services.http,
  );
}
