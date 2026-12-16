import type {
  DcClientDeps,
  DcState,
  FinishedItem,
  QueueItem,
  TimerHandle,
  TransferState,
} from "./dcClient";
import { formatBytes } from "./format";
import { pick, randomInt } from "./rng";
import type { Delivery } from "./search";
export const TICK_MS = 500;
/** Where a doomed download resumes from: nearly done, as the Incomplete\ folder always was. */
export const RESUME_AT = 0.985;
interface TransferHost {
  getState(): DcState;
  set(next: Partial<DcState>): void;
  schedule(owner: string, ms: number, callback: () => void): void;
  cancel(owner: string): void;
  delivered(item: FinishedItem): void;
}
/** A simulated transfer owns its retries and its progress timer. Queue updates go through the same store as hub events. */
export class DcTransfers {
  private itemId = 0;
  private ticking: TimerHandle | undefined;
  constructor(
    private readonly deps: DcClientDeps,
    private readonly host: TransferHost,
  ) {}
  stop() {
    if (this.ticking !== undefined) this.deps.clearTimeout(this.ticking);
    this.ticking = undefined;
  }
  /** Adds a file to the Download Queue and starts it. */
  download(source: {
    file: string;
    path: string;
    size: number;
    nick: string;
    hub: string;
    hubAddress: string;
    delivery: Delivery;
  }): QueueItem {
    const duplicate = this.host
      .getState()
      .queue.find(
        (item) =>
          item.file === source.file &&
          item.path === source.path &&
          item.state !== "done",
      );
    if (duplicate) return duplicate;
    const item: QueueItem = {
      ...source,
      id: `q${(this.itemId += 1)}`,
      added: this.deps.now(),
      state: "connecting",
      downloaded: 0,
      speed: 0,
      status: "Connecting...",
      ip: `${randomInt(this.deps.random, 62, 217)}.${randomInt(this.deps.random, 1, 254)}.${randomInt(this.deps.random, 1, 254)}.${randomInt(this.deps.random, 1, 254)}`,
    };
    this.host.set({
      queue: [...this.host.getState().queue, item],
      statusText: `Added ${source.file} to the download queue`,
    });
    this.start(item.id);
    return item;
  }

  private patchItem(id: string, patch: Partial<QueueItem>): void {
    this.host.set({
      queue: this.host
        .getState()
        .queue.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  }

  private item(id: string): QueueItem | undefined {
    return this.host.getState().queue.find((item) => item.id === id);
  }

  /**
   * Plays one attempt. Harmless files (the repository, the soundtrack) arrive in a few seconds; everything
   * else fails the way 2003 did: no slots, a timeout, or a crawl to 99% and a disconnect.
   */
  private start(id: string): void {
    const key = `transfer:${id}`;
    this.host.cancel(key);
    this.patchItem(id, {
      state: "connecting",
      status: "Connecting...",
      speed: 0,
    });
    const item = this.item(id);
    if (!item) return;
    if (item.delivery.kind !== "joke") {
      this.host.schedule(key, 1_000, () => {
        const speed = randomInt(this.deps.random, 40, 400) * 1024;
        this.patchItem(id, {
          state: "running",
          startedAt: this.deps.now(),
          speed,
        });
        this.ensureTicking();
      });
      return;
    }
    const roll = this.deps.random();
    if (roll < 0.35) {
      this.host.schedule(key, 1_500, () =>
        this.fail(id, { error: "No slots available", state: "waiting" }),
      );
    } else if (roll < 0.6) {
      this.host.schedule(key, 5_000, () =>
        this.fail(id, { error: "Connection timeout" }),
      );
    } else {
      this.host.schedule(key, 1_200, () => {
        const current = this.item(id);
        if (!current) return;
        // A resumed transfer (the Incomplete\ folder already holds 98.5%) that crawls to 99% in 15-25 s
        // at a believable 2003 speed, then never gets the last percent.
        const seconds = randomInt(this.deps.random, 15, 25);
        const downloaded = Math.max(
          current.downloaded,
          Math.floor(current.size * RESUME_AT),
        );
        this.patchItem(id, {
          state: "running",
          startedAt: this.deps.now(),
          downloaded,
          speed: Math.max(
            1,
            Math.round(
              (Math.floor(current.size * 0.99) - downloaded) / seconds,
            ),
          ),
        });
        this.ensureTicking();
      });
    }
  }

  private fail(
    id: string,
    { error, state = "failed" }: { error: string; state?: TransferState },
  ) {
    this.patchItem(id, { state, status: error, error, speed: 0 });
  }

  private ensureTicking(): void {
    if (this.ticking !== undefined) return;
    this.ticking = this.deps.setTimeout(() => {
      this.ticking = undefined;
      this.tick();
    }, TICK_MS);
  }

  private advance(item: QueueItem) {
    const step = Math.round((item.speed * TICK_MS) / 1000);
    // A joke download stops dead at 99%: the other end always disconnects there.
    const ceiling =
      item.delivery.kind === "joke" ? Math.floor(item.size * 0.99) : item.size;
    const downloaded = Math.min(ceiling, item.downloaded + step);
    const gained = downloaded - item.downloaded;
    this.host.set({
      downloadedTotal: this.host.getState().downloadedTotal + gained,
    });
    if (downloaded >= ceiling) {
      if (item.delivery.kind === "joke") {
        this.patchItem(item.id, { downloaded });
        this.fail(item.id, {
          error: pick(this.deps.random, [
            "Disconnected",
            "File not available",
            "Connection closed by remote user",
          ]),
        });
      } else this.complete(item.id, downloaded);
      return false;
    }
    const percent = ((downloaded / item.size) * 100).toFixed(1);
    const seconds = Math.round(
      (this.deps.now() - (item.startedAt ?? this.deps.now())) / 1000,
    );
    this.patchItem(item.id, {
      downloaded,
      status: `Downloaded ${formatBytes(downloaded)} (${percent}%) in ${seconds}s`,
    });
    return true;
  }
  private tick(): void {
    let running = false;
    for (const item of this.host.getState().queue) {
      if (item.state !== "running") continue;
      if (this.advance(item)) running = true;
    }
    if (running) this.ensureTicking();
  }

  private complete(id: string, downloaded: number): void {
    const item = this.item(id);
    if (!item) return;
    const finished: FinishedItem = {
      id: item.id,
      time: this.deps.now(),
      file: item.file,
      path: item.path,
      nick: item.nick,
      hub: item.hub,
      size: item.size,
      speed: item.speed,
      delivery: item.delivery,
    };
    this.host.set({
      queue: this.host.getState().queue.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              downloaded,
              state: "done",
              speed: 0,
              status: "Download finished, idle...",
            }
          : entry,
      ),
      finished: [...this.host.getState().finished, finished],
      statusText: `${item.file} finished downloading`,
    });
    this.host.delivered(finished);
  }

  /** Retry a failed or waiting item (Search for alternates was too 2004). */
  retry(id: string): void {
    const item = this.item(id);
    if (!item || item.state === "done" || item.state === "running") return;
    this.start(id);
  }
}
