import test from "node:test";
import assert from "node:assert/strict";
import type { PartyCommand, PartySnapshot } from "fuse-network-protocol";
import {
  connectParty,
  PartyFailure,
  type PartyTransport,
} from "../site/party/client.js";
import { createParty, snapshot, updateParty } from "../service/party-state.js";

const id = "a".repeat(24);
const lobby = snapshot(createParty("ABC123", { id, name: "Ada" }, 1), id);
function scenario() {
  const delays: number[] = [];
  let retry: (() => void) | undefined;
  const seen: number[] = [],
    errors: string[] = [],
    calls: PartyCommand[] = [];
  const replies: Array<(value: unknown) => void> = [];
  const signals: AbortSignal[] = [];
  const transport: PartyTransport = {
    request(_code, _token, command, signal) {
      calls.push(command);
      signals.push(signal);
      return new Promise((resolve, reject) => {
        replies.push((value) =>
          value instanceof Error ? reject(value) : resolve(value),
        );
        signal.addEventListener("abort", () => reject(new Error("cancelled")), {
          once: true,
        });
      });
    },
    async delay(ms) {
      delays.push(ms);
    },
  };
  let left = false;
  const session = connectParty(
    transport,
    {
      update(s: PartySnapshot) {
        seen.push(s.revision);
      },
      notice(message, action) {
        retry = action;
        if (message) errors.push(message);
      },
      left() {
        left = true;
      },
    },
    "t",
    "ABC123",
    false,
  );
  return {
    seen,
    errors,
    calls,
    signals,
    replies,
    session,
    left: () => left,
    delays,
    retry: () => retry,
  };
}
test("an older long poll never replaces the newer acknowledged roster", async () => {
  const { seen, calls, replies, session } = scenario();
  const join = session.send({ type: "join", name: "Ada", display: false });
  replies[0]!(lobby);
  await join;
  const ready = session.send({
    type: "ready",
    ready: true,
    lobbyGeneration: lobby.lobbyGeneration,
  });
  replies[2]!({ ...lobby, revision: 3 });
  await ready;
  replies[1]!({ ...lobby, revision: 2 });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [1, 3]);
  assert.deepEqual(calls[3], { type: "sync", revision: 3 });
  session.cancel();
});
test("a mismatched room, member, or role leaves the current session unchanged", async () => {
  const { seen, errors, replies, session } = scenario();
  const join = session.send({ type: "join", name: "Ada", display: false });
  replies[0]!(lobby);
  await join;
  for (const update of [
    { code: "A1B2C3" },
    { display: true, selfId: "b".repeat(24) },
    { players: [] },
  ]) {
    const ready = session.send({
      type: "ready",
      ready: true,
      lobbyGeneration: lobby.lobbyGeneration,
    });
    replies.at(-1)!({ ...lobby, revision: 2, ...update });
    await ready;
  }
  assert.deepEqual(seen, [1]);
  assert.equal(errors.length, 3);
  session.cancel();
});
test("an explicit leave cancels the outstanding sync, with no new poll", async () => {
  const { calls, replies, session, left } = scenario();
  const join = session.send({ type: "join", name: "Ada", display: false });
  replies[0]!(lobby);
  await join;
  const leave = session.send({ type: "leave" });
  replies[2]!({ ...lobby, players: [] });
  await leave;
  assert.equal(left(), true);
  assert.equal(calls.length, 3);
});
test("leaving stops all other requests and exits locally even if the reply fails", async () => {
  for (const failure of [
    new Error("Reply lost"),
    new DOMException("Timed out", "TimeoutError"),
    new PartyFailure("Already left", 403),
    new PartyFailure("Expired", 404),
    new PartyFailure("Unavailable", 503),
  ]) {
    const { calls, signals, replies, errors, session, left, retry } =
      scenario();
    const join = session.send({ type: "join", name: "Ada", display: false });
    replies[0]!(lobby);
    await join;
    const ready = session.send({
      type: "ready",
      ready: true,
      lobbyGeneration: lobby.lobbyGeneration,
    });
    const leave = session.send({ type: "leave" });
    assert.equal(signals[1]!.aborted, true);
    assert.equal(signals[2]!.aborted, true);
    assert.equal(signals[3]!.aborted, false);
    await ready;
    await session.send({ type: "leave" });
    replies[3]!(failure);
    await leave;
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(left(), true);
    assert.deepEqual(errors, []);
    assert.equal(retry(), undefined);
    assert.deepEqual(
      calls.map((call) => call.type),
      ["join", "sync", "ready", "leave"],
    );
  }
});
test("navigation cancels a pending leave without redirecting again", async () => {
  const { signals, replies, session, left } = scenario();
  const join = session.send({ type: "join", name: "Ada", display: false });
  replies[0]!(lobby);
  await join;
  const leave = session.send({ type: "leave" });
  session.cancel();
  assert.equal(signals[2]!.aborted, true);
  await leave;
  assert.equal(left(), false);
});
test("polling retries transient failures only up to the recovery limit", async () => {
  const { calls, replies, errors, session } = scenario();
  const join = session.send({ type: "join", name: "Ada", display: false });
  replies[0]!(lobby);
  await join;
  for (let i = 1; i <= 5; i++) {
    replies[i]!(new PartyFailure("Unavailable", 503));
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.equal(calls.length, 6);
  assert.equal(errors.at(-1), "Unavailable");
  session.cancel();
});

test("a successful poll cannot swallow a pending manual score retry", async () => {
  const p = createParty("ABC123", { id, name: "Ada" }, 1);
  const draw = {
    attempt: "c".repeat(32),
    code: "ABC456",
    secret: "d".repeat(64),
  };
  const guest = "b".repeat(24);
  updateParty(p, guest, { type: "join", name: "Bob", display: false }, draw, 2);
  updateParty(
    p,
    guest,
    { type: "ready", ready: true, lobbyGeneration: p.lobbyGeneration },
    draw,
    3,
  );
  updateParty(p, id, { type: "start", revision: p.revision }, draw, 4);
  const state = snapshot(p, id);
  const { calls, replies, session, retry, delays } = scenario();
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  const join = session.send({ type: "join", name: "Ada", display: false });
  replies[0]!(state);
  await join;
  const report = session.send({
    type: "report",
    receipt: {
      attempt: draw.attempt,
      elapsedMs: 60000,
      places: [
        { id, place: 1 },
        { id: guest, place: 2 },
      ],
    },
  });
  for (let i = 2; i < 6; i++) {
    replies[i]!(new PartyFailure("lost", 503));
    await tick();
  }
  await report;
  assert.ok(retry());
  replies[1]!(new PartyFailure("offline", 503));
  await tick();
  replies[6]!(state);
  await tick();
  assert.equal(delays.at(-1), 1500);
  retry()!();
  assert.equal(calls[8]?.type, "report");
  replies[8]!({ ...state, revision: state.revision + 1, pendingReports: 1 });
  await tick();
  assert.equal(retry(), undefined);
  session.cancel();
});
