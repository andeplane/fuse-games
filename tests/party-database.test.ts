import assert from "node:assert/strict";
import test from "node:test";
import { Timestamp } from "@google-cloud/firestore";
import {
  FirestorePartyDatabase,
  MemoryPartyDatabase,
  type PartyDocument,
  type PartyFirestore,
} from "../service/party-database.js";
import {
  createParty,
  PARTY_LIFETIME_MS,
  type StoredParty,
} from "../service/party-state.js";

const code = "ABCDEF";
const lobby = (id = code, now = 123) =>
  createParty(id, { id: "a".repeat(24), name: "Ada" }, now);

function fixture() {
  const state: {
    data?: unknown;
    conflict?: StoredParty;
    publish?: () => void;
    fail?: (error: Error) => void;
  } = {};
  const ref: PartyDocument = {
    onSnapshot(update, failed) {
      state.publish = () => update({ data: () => state.data });
      state.fail = failed;
      return () => {
        delete state.publish;
        delete state.fail;
      };
    },
  };
  const firestore: PartyFirestore<PartyDocument> = {
    collection(path) {
      assert.equal(path, "preview-parties");
      return {
        doc(id) {
          assert.equal(id, code);
          return ref;
        },
      };
    },
    async runTransaction(operation, options) {
      assert.equal(options.maxAttempts, 5);
      const attempt = async () => {
        let write: { payload: string; cleanupAt: Timestamp } | undefined;
        const result = await operation({
          async get(doc) {
            assert.equal(doc, ref);
            return { data: () => state.data };
          },
          set(doc, value) {
            assert.equal(doc, ref);
            write = value;
          },
        });
        return { result, write };
      };
      if (state.conflict) {
        // Another gateway won the create race. Discard our first attempt.
        await attempt();
        state.data = { payload: JSON.stringify(state.conflict) };
        delete state.conflict;
      }
      const { result, write } = await attempt();
      if (write) state.data = write;
      return result;
    },
  };
  return { state, db: new FirestorePartyDatabase(firestore, "preview") };
}

test("a Firestore party persists one private payload with its cleanup deadline", async () => {
  const { state, db } = fixture();
  const party = lobby();
  await db.transact(code, (previous) => {
    assert.equal(previous, undefined);
    return { save: party, result: null };
  });
  assert.deepEqual(state.data, {
    payload: JSON.stringify(party),
    cleanupAt: Timestamp.fromMillis(party.expiresAt),
  });
  const saved = state.data;
  const read = await db.transact(code, (current) => ({ result: current }));
  assert.deepEqual(read, party);
  assert.equal(state.data, saved);
});

test("a Firestore retry returns the winning gateway's party without overwriting it", async () => {
  const { state, db } = fixture();
  const winner = lobby(code, 999);
  state.conflict = winner;
  const result = await db.transact(code, (current) =>
    current ? { result: current } : { save: lobby(), result: null },
  );
  assert.deepEqual(result, winner);
  assert.deepEqual(state.data, { payload: JSON.stringify(winner) });
});

test("Firestore rejects foreign or corrupt parties before changing them or notifying peers", async () => {
  const { state, db } = fixture();
  const updates: (StoredParty | undefined)[] = [];
  const errors: Error[] = [];
  const stop = db.watch(
    code,
    (party) => updates.push(party),
    (e) => errors.push(e),
  );
  state.publish!();
  for (const bad of [
    { payload: "{" },
    { payload: JSON.stringify(lobby("ZYXWVU")) },
  ]) {
    state.data = bad;
    await assert.rejects(
      db.transact(code, () => ({ save: lobby(), result: null })),
      /Invalid stored party/,
    );
    assert.equal(state.data, bad);
    state.publish!();
    assert.equal(errors.at(-1)?.message, "Invalid stored party");
  }
  state.data = { payload: JSON.stringify(lobby()) };
  state.publish!();
  assert.deepEqual(updates, [undefined, lobby()]);
  const disconnected = new Error("Offline");
  state.fail!(disconnected);
  assert.equal(errors.length, 3);
  assert.equal(errors.at(-1), disconnected);
  stop();
  assert.equal(state.publish, undefined);
});

test("party subscribers get isolated snapshots, and cancellation covers the initial notification", async () => {
  const db = new MemoryPartyDatabase(() => 123);
  const save = (party: StoredParty) =>
    db.transact(code, () => ({ save: party, result: null }));
  const source = lobby();
  await save(source);
  source.players[0]!.name = "Changed";
  const revisions: number[] = [];
  const stop = db.watch(code, (party) => {
    assert.ok(party?.players[0]);
    assert.equal(party.players[0].name, "Ada");
    revisions.push(party.revision);
    party.players[0].name = "Changed";
  });
  const cancel = db.watch(code, () => assert.fail("Cancelled listener"));
  cancel();
  await Promise.resolve();
  await save({ ...lobby(), revision: 2 });
  stop();
  assert.deepEqual(await db.transact(code, (p) => ({ result: p })), {
    ...lobby(),
    revision: 2,
  });
  await save({ ...lobby(), revision: 3 });
  assert.deepEqual(revisions, [1, 2]);
});

test("a full memory store admits a new party only after reclaiming expired slots", async () => {
  let now = 124;
  const db = new MemoryPartyDatabase(() => now);
  const add = (party: StoredParty) =>
    db.transact(party.code, () => ({ save: party, result: null }));
  await add(lobby());
  for (let i = 1; i < 1_000; i++)
    await add(lobby(String(i).padStart(6, "0"), now));
  await assert.rejects(add(lobby("ZYXWVU", now)), { status: 503 });
  now = 123 + PARTY_LIFETIME_MS;
  await add(lobby("ZYXWVU", now));
  const read = (id: string) => db.transact(id, (value) => ({ result: value }));
  assert.equal(await read(code), undefined);
  assert.equal((await read("000001"))?.code, "000001");
  assert.deepEqual(await read("ZYXWVU"), lobby("ZYXWVU", now));
});
