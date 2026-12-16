import { Timestamp } from "@google-cloud/firestore";
import { RoomError } from "fuse-network-be";
import type { StoredParty } from "./party-state.js";
import { parseStoredParty } from "./party-storage.js";
import { status } from "./party-status.js";

const MAX_MEMORY_PARTIES = 1_000;
const TRANSACTION_ATTEMPTS = 5;

/** A transaction may run more than once. No child rooms or other I/O inside it. */
type Change<T> = (party: StoredParty | undefined) => {
  save?: StoredParty;
  result: T;
};
type Listener = (party: StoredParty | undefined) => void;

export interface PartyDatabase {
  transact<T>(code: string, change: Change<T>): Promise<T>;
  /** Immediately publish the current value too, closing the read/subscribe race. */
  watch(
    code: string,
    update: Listener,
    failed: (error: Error) => void,
  ): () => void;
}

export class MemoryPartyDatabase implements PartyDatabase {
  private readonly parties = new Map<string, StoredParty>();
  private readonly watchers = new Map<string, Set<Listener>>();
  constructor(private readonly now: () => number) {}
  private reserveSpace(code: string) {
    if (this.parties.has(code) || this.parties.size < MAX_MEMORY_PARTIES)
      return;
    const now = this.now();
    for (const [id, party] of this.parties)
      if (party.expiresAt <= now) this.parties.delete(id);
    if (this.parties.size >= MAX_MEMORY_PARTIES)
      throw new RoomError(status.unavailable, "Party capacity reached");
  }
  async transact<T>(code: string, change: Change<T>): Promise<T> {
    // Everything through the store is synchronous, including the private copy.
    const next = change(structuredClone(this.parties.get(code)));
    if (next.save) {
      this.reserveSpace(code);
      this.parties.set(code, structuredClone(next.save));
      for (const listener of this.watchers.get(code) ?? [])
        listener(structuredClone(next.save));
    }
    return next.result;
  }
  watch(code: string, update: Listener): () => void {
    const watchers = this.watchers.get(code) ?? new Set<Listener>();
    this.watchers.set(code, watchers);
    watchers.add(update);
    queueMicrotask(() => {
      if (watchers.has(update)) update(structuredClone(this.parties.get(code)));
    });
    return () => {
      watchers.delete(update);
      if (!watchers.size) this.watchers.delete(code);
    };
  }
}

export interface PartyDocument {
  onSnapshot(
    update: (snapshot: { data(): unknown }) => void,
    failed: (error: Error) => void,
  ): () => void;
}

/** Transactions and subscriptions must use the same kind of document reference. */
export interface PartyFirestore<Ref extends PartyDocument> {
  collection(path: string): { doc(code: string): Ref };
  runTransaction<T>(
    operation: (tx: {
      get(ref: Ref): Promise<{ data(): unknown }>;
      set(ref: Ref, data: { payload: string; cleanupAt: Timestamp }): void;
    }) => Promise<T>,
    options: { maxAttempts: number },
  ): Promise<T>;
}

export class FirestorePartyDatabase<
  Ref extends PartyDocument,
> implements PartyDatabase {
  constructor(
    private readonly firestore: PartyFirestore<Ref>,
    private readonly prefix: string,
  ) {}
  private ref(code: string) {
    return this.firestore.collection(`${this.prefix}-parties`).doc(code);
  }
  async transact<T>(code: string, change: Change<T>): Promise<T> {
    const ref = this.ref(code);
    return this.firestore.runTransaction(
      async (tx) => {
        const snapshot = await tx.get(ref);
        const next = change(parseStoredParty(snapshot.data(), code));
        if (next.save)
          tx.set(ref, {
            // A single bounded payload avoids indexing every vote and settings key.
            payload: JSON.stringify(next.save),
            cleanupAt: Timestamp.fromMillis(next.save.expiresAt),
          });
        return next.result;
      },
      { maxAttempts: TRANSACTION_ATTEMPTS },
    );
  }
  watch(code: string, update: Listener, failed: (error: Error) => void) {
    return this.ref(code).onSnapshot((snapshot) => {
      try {
        update(parseStoredParty(snapshot.data(), code));
      } catch {
        failed(new Error("Invalid stored party"));
      }
    }, failed);
  }
}
