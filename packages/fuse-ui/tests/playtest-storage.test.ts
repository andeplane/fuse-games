import assert from "node:assert/strict";
import test from "node:test";
import { IDBFactory } from "fake-indexeddb";
import {
  indexedDbPlaytestOutbox,
  type StoredRecording,
} from "../src/playtest-outbox.js";

const recording: StoredRecording = {
  key: "recording:one",
  kind: "recording",
  id: "one",
  ownerUid: "owner",
  gameId: "dice",
  startedAt: 1,
  savedMs: 0,
  finished: false,
};

test("clearing recording storage in another tab releases the old handle and recreates an empty outbox", async () => {
  const factory = new IDBFactory();
  const outbox = indexedDbPlaytestOutbox(factory);
  await outbox.put(recording);
  await new Promise<void>((resolve, reject) => {
    const request = factory.deleteDatabase("fuse-playtest-v1");
    request.onblocked = () =>
      reject(new Error("The old handle prevented deletion"));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
  assert.deepEqual(await outbox.list(), []);
  await outbox.put(recording);
  assert.deepEqual(await outbox.list(), [recording]);
});

test("a blocked open rejects concurrent operations and permits a clean retry", async () => {
  const factory = new IDBFactory();
  let blocked = true;
  const opening = { onblocked: undefined as (() => void) | undefined };
  const outbox = indexedDbPlaytestOutbox({
    open: (name: string, version: number) =>
      blocked ? opening : factory.open(name, version),
  } as unknown as IDBFactory);
  const attempts = [outbox.list(), outbox.put(recording)];
  opening.onblocked!();
  for (const result of await Promise.allSettled(attempts)) {
    assert.equal(result.status, "rejected");
    assert.match(String(result.reason), /Close older game tabs/);
  }
  blocked = false;
  assert.deepEqual(await outbox.list(), []);
});

test("a newer recording schema refuses an old writer until the incompatible store is removed", async () => {
  const factory = new IDBFactory();
  const name = "fuse-playtest-v1";
  await new Promise<void>((resolve, reject) => {
    const request = factory.open(name, 2);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
  const outbox = indexedDbPlaytestOutbox(factory);
  await assert.rejects(outbox.put(recording), { name: "VersionError" });
  await new Promise<void>((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  await outbox.put(recording);
  assert.deepEqual(await outbox.list(), [recording]);
});

test("aborting a pending read or deletion rejects it without removing stored data", async (t) => {
  const factory = new IDBFactory();
  const outbox = indexedDbPlaytestOutbox(factory);
  const open = factory.open.bind(factory);
  const instrument = t.mock.method(
    factory,
    "open",
    (name: string, version?: number) => {
      const request = open(name, version);
      request.addEventListener("success", () => {
        const db = request.result;
        const transaction = db.transaction.bind(db);
        t.mock.method(
          db,
          "transaction",
          (...args: Parameters<typeof transaction>) => {
            const tx = transaction(...args);
            if (abort) queueMicrotask(() => tx.abort());
            return tx;
          },
        );
      });
      return request;
    },
  );
  let abort = false;
  await outbox.put(recording);
  abort = true;
  await assert.rejects(outbox.list(), /Could not read recording storage/);
  await assert.rejects(
    outbox.remove(recording.key),
    /Could not update recording storage/,
  );
  abort = false;
  assert.deepEqual(await outbox.list(), [recording]);
  assert.equal(instrument.mock.callCount(), 1);
});
