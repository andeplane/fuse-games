import type { LogEntry, StreamEntries } from "./game.js";
import type { StreamLog } from "./stream.js";

/** A member's previous generations stay replayable until every snapshot has moved past them. */
export class WorldStreams<Entry extends LogEntry> {
  readonly current = new Map<string, StreamLog<Entry>>();
  /** Streams a newer generation replaced: their entries still apply to folds of their generation when a rollback replays those ticks. */
  private retired = new Map<string, StreamLog<Entry>[]>();

  adopt(id: string, stream: StreamLog<Entry>): void {
    const existing = this.current.get(id);
    if (existing)
      this.retired.set(id, [
        ...(this.retired.get(id) ?? []).filter(
          (old) => old.generation !== stream.generation,
        ),
        existing,
      ]);
    this.current.set(id, stream);
  }

  /** Each member's entries at `tick` from its current stream and from any retired generation still replayable; the reducer picks by fold generation. */
  entriesAt(tick: number): Map<string, StreamEntries<Entry>> {
    const streams = new Map<string, StreamEntries<Entry>>();
    for (const [id, current] of this.current) {
      const retired = (this.retired.get(id) ?? []).map((old) => ({
        generation: old.generation,
        entries: old.entriesAt(tick),
      }));
      streams.set(id, {
        generation: current.generation,
        entries: current.entriesAt(tick),
        ...(retired.length ? { retired } : {}),
      });
    }
    return streams;
  }
  /** Retired streams, oldest generation first, that a snapshot must carry so a joiner can replay the ticks before their replacement. */
  retiredStreams(): { id: string; stream: StreamLog<Entry> }[] {
    return [...this.retired].flatMap(([id, olds]) =>
      olds.map((stream) => ({ id, stream })),
    );
  }

  prune(oldest: number): void {
    for (const stream of this.current.values()) stream.prune(oldest);
    // A retired stream is history once nothing it holds can be replayed again.
    for (const [id, olds] of this.retired) {
      const kept = olds.filter((old) => old.latestTick() > oldest);
      if (kept.length) this.retired.set(id, kept);
      else this.retired.delete(id);
    }
  }
  clear(): void {
    this.current.clear();
    this.retired.clear();
  }
}
