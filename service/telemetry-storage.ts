import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Firestore } from "@google-cloud/firestore";
import { MemoryTelemetryDatabase } from "fuse-telemetry/metrics-memory";
import { FirestoreTelemetryDatabase } from "fuse-telemetry/metrics-firestore";
import type { DeveloperVerifier } from "fuse-telemetry/developer-access";
import {
  FileDeveloperSecurityStore,
  FirestoreDeveloperSecurityStore,
} from "fuse-telemetry/developer-security";
import {
  MemoryDebugDatabase,
  MemoryPrivateObjectStorage,
} from "fuse-telemetry/debug-memory";
import {
  FileDebugDatabase,
  FilePrivateObjectStorage,
} from "fuse-telemetry/debug-file";
import { FirestoreDebugDatabase } from "fuse-telemetry/debug-firestore";
import {
  GcsPrivateObjectStorage,
  googleStorageAuthorization,
} from "fuse-telemetry/gcp-storage";
import type { ActionExtractor } from "fuse-telemetry/action-extractor";
import {
  MemoryActionDatabase,
  FileActionDatabase,
  FirestoreActionDatabase,
} from "fuse-telemetry/action-adapters";
import { createTelemetryServices } from "./telemetry-services.js";

export const unavailableExtractor: ActionExtractor = {
  async extract() {
    throw new Error("Action extraction is not configured");
  },
};

export function createMemoryTelemetry(options: {
  gameIds: readonly string[];
  developer: DeveloperVerifier;
  now?: () => number;
  recordingEnabled?: boolean;
  extractor?: ActionExtractor;
}) {
  return createTelemetryServices({
    ...options,
    metricsDatabase: new MemoryTelemetryDatabase(),
    debugDatabase: new MemoryDebugDatabase(),
    actionDatabase: new MemoryActionDatabase(),
    objects: new MemoryPrivateObjectStorage(),
    rateLimitKey: randomBytes(32).toString("hex"),
    extractor: options.extractor ?? unavailableExtractor,
  });
}

/** Local reports/media survive service restarts; metrics deliberately reset with the local service. */
export async function createLocalTelemetry(options: {
  directory: string;
  gameIds: readonly string[];
  developer: DeveloperVerifier;
  now?: () => number;
}) {
  return createTelemetryServices({
    ...options,
    metricsDatabase: new MemoryTelemetryDatabase(),
    debugDatabase: await FileDebugDatabase.open(
      join(options.directory, "reports"),
    ),
    actionDatabase: await FileActionDatabase.open(
      join(options.directory, "actions.json"),
    ),
    security: await FileDeveloperSecurityStore.open(
      join(options.directory, "security"),
    ),
    objects: new FilePrivateObjectStorage(join(options.directory, "objects")),
    rateLimitKey: randomBytes(32).toString("hex"),
    recordingEnabled: false,
    extractor: unavailableExtractor,
  });
}

export function productionStores(
  options: { firestore: Firestore; prefix: string },
  bucket: string,
) {
  return {
    metricsDatabase: new FirestoreTelemetryDatabase(
      options.firestore,
      options.prefix,
    ),
    debugDatabase: new FirestoreDebugDatabase(
      options.firestore,
      options.prefix,
    ),
    actionDatabase: new FirestoreActionDatabase(
      options.firestore,
      options.prefix,
    ),
    security: new FirestoreDeveloperSecurityStore(
      options.firestore,
      options.prefix,
    ),
    objects: new GcsPrivateObjectStorage(bucket, googleStorageAuthorization()),
  };
}
