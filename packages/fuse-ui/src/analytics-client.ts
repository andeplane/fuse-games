import type { SafeStorage } from "./safe-storage.js";
import {
  type TelemetryEvent,
  createAnalyticsStorage,
  recordScope,
  type LocalScope,
  boundedProperties,
  ANALYTICS_QUEUE_KEY,
  validGameId,
  validEventName,
} from "./analytics-storage.js";
export {
  ANALYTICS_QUEUE_KEY,
  ANALYTICS_USER_KEY,
  ANALYTICS_SESSION_KEY,
  ANALYTICS_LEDGER_KEY,
  SESSION_IDLE_MS,
  MAX_QUEUED_EVENTS,
  boundedProperties,
} from "./analytics-storage.js";
// Birds appends its semantic round to the shared runtime UUID.
const SHARED_PLAY_SCOPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?::\d{1,8})?$/i;
export interface DeliveryEnvironment {
  accountUid?(): Promise<string | undefined>;
  /** One-way, domain-separated play correlation. Never returns the original simulation scope. */
  correlate?(scope: string): Promise<string>;
  storage: SafeStorage;
  now(): number;
  uuid(): string;
  schedule(callback: () => void, delayMs: number): () => void;
  /** Serializes persisted mutations across same-origin tabs. Network requests never hold this lock. */
  exclusive<T>(operation: () => Promise<T>): Promise<T>;
  send(events: TelemetryEvent[], enabled: () => boolean): Promise<string[]>;
}
/** Standard crypto is supplied at the browser boundary; unsupported hashing leaves ordinary metrics usable. */
export function createPlayCorrelation(
  subtle: Pick<SubtleCrypto, "digest"> | undefined,
): NonNullable<DeliveryEnvironment["correlate"]> {
  return async (scope) => {
    if (!subtle) throw new Error("Play correlation unavailable");
    const bytes = new Uint8Array(
      await subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`fuse-play-v1:${scope}`),
      ),
    );
    return `p_${Array.from(bytes.slice(0, 16), (byte) =>
      byte.toString(16).padStart(2, "0"),
    )
      .join("")
      .match(/.{8}/g)!
      .join("-")}`;
  };
}
type Delivery = {
  environment: DeliveryEnvironment;
  enabled: () => boolean;
  storage: SafeStorage;
  outbox: ReturnType<typeof createAnalyticsStorage>;
};
function createDispatch({
  environment,
  storage,
  outbox: { read, write },
  enabled,
}: Delivery) {
  let pending = Promise.resolve();
  let sending = false;
  let cancel: (() => void) | undefined;
  let delay = 1000;
  const locked = (operation: () => Promise<void>, ready?: Promise<unknown>) => {
    pending = pending
      // Restoring account state can load the SDK; never hold a cross-tab lock for that.
      .then(() => ready)
      .then(() => environment.exclusive(operation))
      .catch(() => undefined);
  };
  const acknowledge = (
    events: TelemetryEvent[],
    acknowledged: ReadonlySet<string>,
  ) => {
    if (!enabled()) {
      storage.removeItem(ANALYTICS_QUEUE_KEY);
      return;
    }
    const sent = new Set(events.map((event) => event.id));
    write(
      read().filter(
        (event) => !(sent.has(event.id) && acknowledged.has(event.id)),
      ),
    );
    delay = acknowledged.size ? 1000 : Math.min(60000, delay * 2);
  };
  const schedule = () => {
    if (!cancel)
      cancel = environment.schedule(() => {
        cancel = undefined;
        flush();
      }, delay);
  };
  const flush = () => {
    if (sending) return;
    sending = true;
    const work = pending
      .then(() =>
        environment.exclusive(async () => {
          if (!enabled()) {
            storage.removeItem(ANALYTICS_QUEUE_KEY);
            return [];
          }
          return read().slice(0, 10);
        }),
      )
      .then(async (events) => {
        if (!events.length || !enabled()) return;
        try {
          const acknowledged = new Set(await environment.send(events, enabled));
          locked(async () => {
            acknowledge(events, acknowledged);
          });
        } catch {
          delay = Math.min(60000, delay * 2);
        }
        await pending;
        if (read().length && enabled()) schedule();
      })
      .catch(() => undefined)
      .finally(() => {
        sending = false;
      });
    void work;
  };
  return {
    locked,
    schedule,
    flush,
    clear() {
      cancel?.();
      cancel = undefined;
      locked(async () => {
        storage.removeItem(ANALYTICS_QUEUE_KEY);
      });
    },
  };
}

type EventClaim = {
  gameId: string;
  name: string;
  properties: Record<string, unknown>;
  localScope: LocalScope | undefined;
  id: string;
  occurredAt: number;
  account: Promise<string | undefined> | undefined;
};
async function recordEvent(
  { enabled, storage, environment, outbox: { session, read, write } }: Delivery,
  { gameId, name, properties, localScope, id, occurredAt, account }: EventClaim,
  schedule: () => void,
) {
  if (!enabled()) return;
  const identity = session();
  const accountUid = await account;
  if (localScope) {
    if (localScope.key.length > 512) return;
    if (
      !recordScope(storage, localScope, {
        sessionId: identity.sessionId,
        gameId,
        name,
      })
    )
      return;
  }
  const context: Record<string, string> = {};
  // Shared runtime IDs are random UUIDs. Seed-derived local IDs can recur across visits;
  // correlating those would invent multiplayer participants from unrelated solo runs.
  if (
    localScope?.match &&
    SHARED_PLAY_SCOPE.test(localScope.match) &&
    environment.correlate
  ) {
    try {
      context.matchRef = await environment.correlate(
        JSON.stringify(["match", gameId, localScope.match]),
      );
      if (localScope.round !== undefined)
        context.roundRef = await environment.correlate(
          JSON.stringify(["round", gameId, localScope.match, localScope.round]),
        );
    } catch {
      /* Unsupported crypto must not suppress ordinary participation metrics. */
    }
  }
  if (!enabled()) return;
  const dimensions = Object.fromEntries(
    Object.entries(boundedProperties(properties)).slice(
      0,
      24 - Object.keys(context).length,
    ),
  );
  write([
    ...read(),
    {
      v: 1,
      id,
      gameId,
      ...identity,
      ...(accountUid ? { accountUid } : {}),
      name,
      occurredAt,
      properties: { ...dimensions, ...context },
    },
  ]);
  schedule();
}
export function createAnalyticsDelivery(
  environment: DeliveryEnvironment,
  enabled: () => boolean,
) {
  const { storage, now } = environment;
  let touchedAt = -Infinity;
  const delivery = {
    environment,
    storage,
    enabled,
    outbox: createAnalyticsStorage(environment, storage, now),
  };
  const { locked, schedule, flush, clear } = createDispatch(delivery);
  return {
    enqueue(
      gameId: string,
      name: string,
      properties: Record<string, unknown>,
      localScope?: LocalScope,
    ) {
      if (!enabled() || !validGameId(gameId) || !validEventName(name)) return;
      const id = environment.uuid(),
        occurredAt = now();
      // Capture before waiting for the shared outbox lock; never assign the send-time account.
      const account = environment.accountUid?.().catch(() => undefined);
      locked(
        () =>
          recordEvent(
            delivery,
            { gameId, name, properties, localScope, id, occurredAt, account },
            schedule,
          ),
        account,
      );
    },
    touch() {
      if (now() - touchedAt < 30000) return;
      touchedAt = now();
      locked(async () => {
        if (enabled()) delivery.outbox.session();
      });
    },
    clear,
    flush,
  };
}
