import assert from "node:assert/strict";
import test from "node:test";
import { LEGACY_GAME_ID } from "fuse-network-protocol";
import { MemoryRoomDatabase } from "../src/memory-database.js";
import {
  ROOM_TTL_MS,
  RoomStore,
  isPartyRoom,
  parseRoomRecord,
  peerId,
} from "../src/room-store.js";

const code = "CUP123",
  attempt = "a".repeat(32);
const token = (n: number) => n.toString(16).padStart(64, "0");
const id = (n: number) => peerId(token(n));
const players = [id(1), id(2)];
function fixture() {
  let now = 1_000,
    next = 0;
  const db = new MemoryRoomDatabase();
  const store = () =>
    new RoomStore(db, {
      now: () => now,
      id: () => `id-${next++}`,
      gameIds: [LEGACY_GAME_ID, "dice"],
      gameMaxGuests: { dice: 1 },
    });
  return { a: store(), b: store(), advance: (ms: number) => (now += ms) };
}

test("only assigned tokens can enter or resume a party room, including a TV alongside five players", async () => {
  const { a, b } = fixture();
  const roster = [1, 2, 3, 4, 5, 6].map(id);
  await a.provisionPartyRoom(code, attempt, LEGACY_GAME_ID, token(1), roster);
  roster.push(id(7));
  await assert.rejects(b.admit(code, token(7), "guest"), { status: 404 });
  for (let i = 2; i <= 6; i++) await b.admit(code, token(i), "guest");
  const { room, member } = await a.admit(code, token(1), "host");
  assert.ok(member.host);
  assert.equal(Object.keys(room.members).length, 6);
  assert.deepEqual(parseRoomRecord(structuredClone(room)), room);
  await assert.rejects(
    b.admit(code, token(7), "guest", LEGACY_GAME_ID, member.connectionId),
    { status: 404 },
  );
  assert.deepEqual(await a.get(code), room);
  const resumed = await b.admit(
    code,
    token(1),
    "new",
    LEGACY_GAME_ID,
    member.connectionId,
  );
  assert.ok(resumed.resumed);
  assert.ok(resumed.member.host);
});

test("concurrent assignment retries preserve live seats and leases, while conflicting reservations fail", async () => {
  const { a, b, advance } = fixture();
  const provision = (store: RoomStore, ids: string[]) =>
    store.provisionPartyRoom(code, attempt, LEGACY_GAME_ID, token(1), ids);
  await Promise.all([
    provision(a, players),
    provision(b, [...players].reverse()),
  ]);
  const { room } = await a.admit(code, token(1), "host");
  advance(1_000);
  await provision(b, players);
  for (const conflict of [
    () => b.create(code, token(1)),
    () => provision(b, [id(1), id(3)]),
    () => provision(b, [...players, id(3)]),
    () =>
      b.provisionPartyRoom(code, attempt, LEGACY_GAME_ID, token(2), players),
    () => b.provisionPartyRoom(code, attempt, "dice", token(1), players),
    () =>
      b.provisionPartyRoom(
        code,
        "b".repeat(32),
        LEGACY_GAME_ID,
        token(1),
        players,
      ),
  ])
    await assert.rejects(conflict(), { status: 409 });
  assert.deepEqual(await b.get(code), room);
  await a.end(code, token(1));
  await assert.rejects(provision(b, players), { status: 410 });
  await b.create(code, token(1));
  await assert.rejects(provision(a, players), { status: 409 });
  assert.equal(
    isPartyRoom((await a.admit(code, token(3), "guest")).room),
    false,
  );
  advance(ROOM_TTL_MS);
  await provision(a, players);
  advance(ROOM_TTL_MS);
  await assert.rejects(provision(b, players), { status: 410 });
});

test("invalid private assignments fail before reservation and corrupt stored metadata fails closed", async () => {
  const { a } = fixture();
  const provision = (ids: string[]) =>
    a.provisionPartyRoom(code, attempt, "dice", token(1), ids);
  const invalid = [
    [id(1)],
    [id(1), id(1)],
    [id(2), id(3)],
    [id(1), "bad"],
    [...players, id(3)],
  ];
  for (const ids of invalid)
    await assert.rejects(provision(ids), { status: 400 });
  await assert.rejects(
    a.provisionPartyRoom(code, "bad", "dice", token(1), players),
    { status: 400 },
  );
  await assert.rejects(
    a.provisionPartyRoom(code, attempt, "unknown", token(1), players),
    { status: 400 },
  );
  await provision(players);
  const { room } = await a.admit(code, token(2), "guest", "dice");
  assert.ok(isPartyRoom(room));
  for (const corrupt of [
    { version: 2 },
    { hostHash: "0".repeat(64) },
    { incarnation: "" },
    { gameId: undefined },
    ...[undefined, [], [id(1), id(3)], ...invalid].map((partyPeerIds) => ({
      partyPeerIds,
    })),
  ])
    assert.equal(
      parseRoomRecord({ ...room, ...corrupt }, a.guestLimit),
      undefined,
    );
});
