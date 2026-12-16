import type { MatchResult } from "fuse-platform/history-api";

/** A game-owned immutable outcome, with the log tick at which it became final. */
export interface HistoryReceipt {
  tick: number;
  result: MatchResult;
}
/** Read afresh from the runtime: predictions can change until their log tick is confirmed. */
export interface HistorySnapshot {
  receipts: readonly HistoryReceipt[];
  confirmedTick: number;
}
export interface ResultsHistoryOptions {
  fetch: typeof fetch;
  apiUrl(path: string): string;
  gameId: string;
  room?: { code: string; token: string };
  signedIn(): boolean;
  playerId(): string;
  now(): number;
  schedule?(callback: () => void, ms: number): () => void;
}
interface ConfirmationDrain {
  stop(): void;
  cancel?: () => void;
  check?(): void;
}

interface ReportJob {
  body: string;
  path: string;
  attempts: number;
  at: number;
  sending: boolean;
}
function reportOutcome(response: Response) {
  const transient =
    [403, 408, 429].includes(response.status) || response.status >= 500;
  const seconds = Number(response.headers.get("Retry-After"));
  const retryMs =
    response.headers.has("Retry-After") &&
    Number.isFinite(seconds) &&
    seconds >= 0
      ? Math.min(60_000, seconds * 1000)
      : 0;
  return { done: response.ok || !transient, retryMs };
}
function scheduleRetry(callback: () => void, ms: number) {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
}
class HistoryReporter {
  private readonly completed = new Set<string>();
  private readonly pending = new Map<string, ReportJob>();
  private disposed = false;
  private closing: ConfirmationDrain | undefined;
  private closed = false;
  private readonly options: ResultsHistoryOptions;
  private readonly schedule: NonNullable<ResultsHistoryOptions["schedule"]>;
  constructor(options: ResultsHistoryOptions) {
    this.options = options;
    this.schedule = options.schedule ?? scheduleRetry;
  }
  private keyOf(result: MatchResult) {
    const { options } = this;
    return JSON.stringify([
      result.matchId,
      result.round ?? "match",
      options.signedIn(),
    ]);
  }
  private eligible(result: MatchResult) {
    const { options } = this;
    return (
      (options.room || options.signedIn()) &&
      !!options.playerId() &&
      result.finishers.includes(options.playerId())
    );
  }
  dispose = () => {
    this.disposed = true;
    this.pending.clear();
    this.completed.clear();
    const drain = this.closing;
    this.closing = undefined;
    drain?.cancel?.();
    if (drain) {
      this.closed = true;
      drain.stop();
    }
  };
  private finish(key: string) {
    this.pending.delete(key);
    this.completed.add(key);
    // Eight archived matches plus the current match, each with 99 rounds and a summary, can remain in
    // every frame. Preserve both guest and signed-in keys for that entire bounded source (1,800 keys).
    if (this.completed.size > 2048)
      this.completed.delete(this.completed.values().next().value!);
  }
  private enqueue(
    receipts: readonly HistoryReceipt[],
    confirmedTick: number,
    me: string,
  ) {
    for (const { tick, result } of receipts) {
      if (tick > confirmedTick || !result.finishers.includes(me)) continue;
      // A room result reported as a guest must be re-posted once sign-in can link its own seat.
      const key = this.keyOf(result);
      if (
        this.completed.has(key) ||
        this.pending.has(key) ||
        this.pending.size >= 8
      )
        continue;
      const path = result.round === undefined ? "results" : "round-results";
      this.pending.set(key, {
        body: JSON.stringify({ result }),
        path,
        attempts: 0,
        at: 0,
        sending: false,
      });
    }
  }
  private send(key: string, job: ReportJob) {
    const { options } = this;
    job.sending = true;
    job.attempts++;
    const scope = options.room ? `rooms/${options.room.code}` : "me";
    void Promise.resolve()
      .then(() =>
        options.fetch(
          options.apiUrl(`/api/games/${options.gameId}/${scope}/${job.path}`),
          {
            method: "POST",
            keepalive: true,
            headers: {
              "Content-Type": "application/json",
              ...(options.room
                ? { Authorization: `Bearer ${options.room.token}` }
                : {}),
            },
            body: job.body,
          },
        ),
      )
      .then(reportOutcome, () => ({ done: false, retryMs: 0 }))
      .then(({ done, retryMs }) => {
        if (this.disposed) return;
        if (done || job.attempts >= 3 || this.closing) this.finish(key);
        else {
          job.sending = false;
          job.at =
            options.now() + Math.max(retryMs, 1000 * 2 ** (job.attempts - 1));
        }
        this.closing?.check?.();
      });
  }
  observe = (receipts: readonly HistoryReceipt[], confirmedTick: number) => {
    const { options } = this;
    if (this.disposed || (!options.room && !options.signedIn())) return;
    const me = options.playerId();
    if (!me) return;
    this.enqueue(receipts, confirmedTick, me);
    for (const [key, job] of this.pending) {
      // Leaving gets one keepalive attempt, not a new retry cycle that outlives the screen.
      if (this.closing && !job.sending && job.attempts > 0) {
        this.finish(key);
        continue;
      }
      if (job.sending || options.now() < job.at) continue;
      this.send(key, job);
    }
  };
  private owed({ receipts, confirmedTick }: HistorySnapshot) {
    return receipts.some(
      ({ tick, result }) =>
        tick > confirmedTick &&
        this.eligible(result) &&
        !this.completed.has(this.keyOf(result)) &&
        !this.pending.has(this.keyOf(result)),
    );
  }
  /** Keep the runtime alive briefly on Back; re-read corrected outcomes instead of retaining a prediction. */
  close = (read: () => HistorySnapshot, stop: () => void) => {
    const { options, schedule } = this;
    if (this.closed || this.closing) return;
    if (this.disposed) {
      this.closed = true;
      stop();
      return;
    }
    const drain: ConfirmationDrain = { stop };
    this.closing = drain;
    const deadline = options.now() + 3000;
    let polls = 0;
    const poll = () => {
      if (this.disposed || this.closing !== drain) return;
      drain.cancel?.();
      drain.cancel = undefined;
      try {
        const { receipts, confirmedTick } = read();
        this.observe(receipts, confirmedTick);
        const owed = this.owed({ receipts, confirmedTick });
        // The signed-in fetch adapter may first await its identity token. Keep the page alive until the
        // first transport attempts settle, so navigation cannot cut them off before HTTP even starts.
        const sending = [...this.pending.values()].some((job) => job.sending);
        if ((!owed && !sending) || options.now() >= deadline || polls++ >= 60) {
          this.dispose();
          return;
        }
        drain.cancel = schedule(poll, Math.min(50, deadline - options.now()));
      } catch {
        this.dispose();
      }
    };
    drain.check = poll;
    poll();
  };
}
/** Shared best-effort transport. Only confirmed participants report; solo needs a verified account. */
export function createResultsHistory(options: ResultsHistoryOptions) {
  const { observe, close, dispose } = new HistoryReporter(options);
  return { observe, close, dispose };
}
