import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTION,
  BOT,
  JOIN,
  SnapshotAssembler,
  World,
  decodeSnapshot,
  encodeSnapshot,
  type Frame,
  type WorldEvent,
} from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  TAP,
  TICK_MS,
  TUNING,
  applyTap,
  boardAt,
  createRoom,
  fuseFrogsGame,
  seedOf,
  type FuseFrogsEntry,
  type FuseFrogsEvent,
  type FuseFrogsRoom,
  type FuseFrogsSettings,
  type FuseFrogsView,
  type Run,
} from "../src/game/index.js";
import { FuseFrogsRuntime } from "../src/app/runtime.js";
import { minority } from "./fixtures/fuseFrogs.js";
import {
  FuseFrogsMesh,
  fakeDependencies,
  type TestFuseFrogsRuntime,
} from "./fixtures/mesh.js";

type FuseFrogsWorld = World<
  FuseFrogsRoom,
  FuseFrogsEntry,
  FuseFrogsView,
  FuseFrogsEvent,
  FuseFrogsSettings
>;

/** A seeded generator, so a lossy mesh is the same mesh on every run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

/** The room's countdown ends here: 50 ms (the start tick's start) plus 3 s. */
const OPEN_MS = 50 + TUNING.roomCountdownMs;

/**
 * A replica of one room: the creator `a` (not seated) seats `b` at slot 0, and a bot at slot 1 when `bot`, at tick 1
 * and starts match `m1` at tick 2. Only b's stream is remote.
 */
function replica(self = "a", bot = true, matchId = "m1"): FuseFrogsWorld {
  const world = new World(
    fuseFrogsGame,
    createRoom("m0", DEFAULT_SETTINGS),
    "a",
    self,
  );
  const a = world.stream("a", 1);
  world.stream("b", 1);
  a.append(1, [JOIN, "b", "Bo", 0, "cat", 1]);
  if (bot) a.append(1, [BOT, "add", "bot:1", "Bot 2", 1]);
  a.append(2, [ACTION, "start", matchId]);
  a.through = 2000;
  return world;
}
/** Delivers b's `entries` in packets of at most six (the wire's limit), each promising the stream up to the next one. */
function deliver(
  world: FuseFrogsWorld,
  entries: readonly FuseFrogsEntry[],
  through: number,
): WorldEvent<FuseFrogsEvent>[] {
  const events: WorldEvent<FuseFrogsEvent>[] = [];
  for (let at = 0; at < entries.length || at === 0; at += 6) {
    const packet = entries.slice(at, at + 6),
      next = entries[at + 6],
      upTo = next ? next[1] - 1 : through;
    const result = world.receive(
      "b",
      packet,
      packet.at(-1)?.[0] ?? 0,
      upTo,
      through,
    );
    assert.equal(result.status, "accepted");
    events.push(...result.events);
  }
  return events;
}
const kinds = (events: readonly WorldEvent<FuseFrogsEvent>[]) =>
  events.map(({ event }) => event);

/**
 * b's entries clearing `boards` boards of match `matchId`, the first at `firstTick` and one every `every` ticks, each
 * board's taps one per tick from its own tick; seq from `seq`.
 */
function clears(
  boards: number,
  firstTick: number,
  every = 10,
  matchId = "m1",
  seq = 1,
): FuseFrogsEntry[] {
  const seed = seedOf(matchId),
    entries: FuseFrogsEntry[] = [];
  for (let index = 0; index < boards; index++) {
    const frogs = minority(boardAt(seed, index));
    frogs.forEach((frog, step) => {
      const tick = firstTick + index * every + step;
      entries.push([seq++, tick, TAP, index, frog, (tick - 1) * TICK_MS + 7]);
    });
  }
  return entries;
}

test("the same log folds to the same room and hash on every replica, however the packets batch it", () => {
  const entries = clears(6, OPEN_MS / TICK_MS + 5),
    last = entries.at(-1)![1];
  const whole = replica(),
    trickled = replica("b");
  deliver(whole, entries, 300);
  whole.advance(300);
  for (const [index, entry] of entries.entries()) {
    trickled.receive("b", [entry], index + 1, entry[1], entry[1]);
    trickled.advance(entry[1] + 2);
  }
  trickled.receive("b", [], entries.length, 300, 300);
  trickled.advance(300);
  assert.ok(last < 300);
  assert.equal(whole.state.runs.b!.swarms, 6);
  assert.equal(
    fuseFrogsGame.hash(whole.state),
    fuseFrogsGame.hash(trickled.state),
  );
  assert.equal(whole.hashAt(296), trickled.hashAt(296));
  assert.deepEqual(whole.view()[0], trickled.view()[0]);
  // Another match id deals another sequence: the same taps clear nothing past what they happen to fit.
  const other = replica("a", true, "another");
  deliver(other, entries, 300);
  other.advance(300);
  assert.notEqual(
    fuseFrogsGame.hash(other.state),
    fuseFrogsGame.hash(whole.state),
  );
});

test("a late clear stamped just before the deadline undoes a replica's speculative end of the run", () => {
  const deadline = OPEN_MS + TUNING.startMs,
    last = deadline / TICK_MS;
  const frogs = minority(boardAt(seedOf("m1"), 0));
  const late: FuseFrogsEntry[] = frogs.map((frog, index) => [
    index + 1,
    last,
    TAP,
    0,
    frog,
    deadline - 1,
  ]);
  const onTime = replica("a", false);
  onTime.receive("b", late, late.length, last + 20, last + 20);
  onTime.advance(last + 20);
  assert.equal(onTime.state.runs.b!.swarms, 1);
  assert.equal(onTime.state.stage, "running");

  const speculating = replica("a", false);
  // b's taps are in flight: b has promised its stream only through the tick before them.
  speculating.receive("b", [], 0, last - 1, last - 1);
  const ended = kinds(speculating.advance(last + 20).events);
  assert.deepEqual(
    ended.map((event) => event.type),
    ["done", "match"],
  );
  assert.equal(speculating.state.stage, "over");

  const corrected = speculating.receive(
    "b",
    late,
    late.length,
    last + 20,
    last + 20,
  );
  assert.equal(corrected.status, "accepted");
  assert.ok(corrected.rollbackTicks >= 20);
  // Events are deduplicated by position, and the speculated "done" held this one: the screen reads the clear from the view.
  speculating.advance(last + 20);
  assert.equal(speculating.state.runs.b!.swarms, 1);
  assert.equal(speculating.state.stage, "running");
  assert.equal(
    fuseFrogsGame.hash(speculating.state),
    fuseFrogsGame.hash(onTime.state),
  );
  assert.deepEqual(
    speculating.view()[0],
    onTime.view()[0],
    "the view shows the run going on",
  );
  const again = speculating.receive(
    "b",
    late,
    late.length,
    last + 20,
    last + 20,
  );
  assert.equal(again.rollbackTicks, 0);
  assert.deepEqual(again.events, []);
});

test("dropped, duplicated and reordered taps converge on the on-time room", () => {
  const entries = clears(4, OPEN_MS / TICK_MS + 2, 6),
    through = 200;
  const onTime = replica();
  deliver(onTime, entries, through);
  onTime.advance(through);

  const lossy = replica();
  const [first, second, third, ...rest] = entries;
  // Seq 1 is dropped and seq 3 arrives before seq 2; the gap holds them until seq 1 is repaired.
  lossy.receive("b", [third!], 3, third![1], third![1]);
  lossy.advance(third![1] + 5);
  lossy.receive("b", [second!, second!], 3, third![1], third![1]);
  lossy.advance(third![1] + 10);
  lossy.receive("b", [first!, third!], 3, third![1], third![1]);
  lossy.advance(third![1] + 20);
  lossy.receive("b", [...rest].reverse(), entries.length, through, through);
  deliver(lossy, entries, through);
  lossy.advance(through);
  assert.equal(
    fuseFrogsGame.hash(lossy.state),
    fuseFrogsGame.hash(onTime.state),
  );
  assert.equal(lossy.state.runs.b!.swarms, 4);
});

test("a room snapshot carries the room whole, and a tampered one is refused", () => {
  const source = replica();
  const entries = clears(3, OPEN_MS / TICK_MS + 2);
  deliver(source, entries, 120);
  source.advance(120);
  const chunks = encodeSnapshot(source, 4);
  assert.equal(chunks[0]!.rules, "fuse-frogs-1");
  const assembler = new SnapshotAssembler(fuseFrogsGame, 4);
  let complete: { tick: number; bytes: Uint8Array } | undefined;
  for (const chunk of chunks) complete = assembler.accept(chunk);
  assert.ok(complete);
  const decoded = decodeSnapshot(fuseFrogsGame, complete.bytes, 4)!;
  assert.ok(decoded);
  assert.equal(
    fuseFrogsGame.hash(decoded.state),
    fuseFrogsGame.hash(source.servable().state),
  );
  const joiner = replica();
  joiner.install(decoded.state);
  assert.deepEqual(
    fuseFrogsGame.view(joiner.state),
    fuseFrogsGame.view(decoded.state),
  );
  const flipped = complete.bytes.slice();
  const at = flipped.length - 3;
  flipped[at] = flipped[at]! ^ 0xff;
  assert.equal(decodeSnapshot(fuseFrogsGame, flipped, 4), undefined);
});

/** Every replica holds the same state once the room settles: the same hash at a retained tick all have passed. */
function assertConverged(runtimes: TestFuseFrogsRuntime[]): void {
  const newest = Math.min(
    ...runtimes.map((runtime) => runtime.roomState()!.tick),
  );
  const at = Math.floor((newest - 4) / 4) * 4;
  const hashes = runtimes.map((runtime) => runtime.hashAt(at));
  assert.ok(hashes[0], `every replica retains tick ${at}`);
  for (const hash of hashes) assert.equal(hash, hashes[0]);
}

/** The newest frame a runtime shows. */
const newest = (runtime: FuseFrogsRuntime) => runtime.frameTiming()?.newer;

test("three phones and a bot race over dropped, duplicated and reordered packets and agree on every board", () => {
  const random = seeded(11);
  const mesh = new FuseFrogsMesh("a", DEFAULT_SETTINGS);
  const ids = ["a", "b", "c"];
  const runtimes = ids.map((id) => mesh.join(id));
  mesh.run(200);
  runtimes.forEach((runtime, index) =>
    runtime.command({ type: "join", name: ids[index]!.toUpperCase() }),
  );
  mesh.run(3000);
  assert.equal(runtimes[0]!.command({ type: "bot", action: "add" }), true);
  mesh.run(300);
  assert.equal(runtimes[0]!.command({ type: "action", action: "start" }), true);
  mesh.run(300);
  for (const runtime of runtimes) {
    assert.equal(runtime.roomState()!.stage, "running");
    assert.ok(newest(runtime)!.countdown, "a room counts down");
  }

  mesh.fast = () => {
    const roll = random();
    if (roll < 0.2) return { drop: true };
    return {
      delayMs: 20 + Math.floor(random() * 120),
      ...(roll > 0.85 ? { duplicateMs: 40 + Math.floor(random() * 200) } : {}),
    };
  };
  // Each phone taps a minority frog of the board it sees (its prediction) every 120–250 ms of its own clock.
  let tapped = 0;
  const nextTap = new Map<string, number>();
  mesh.run(40_000, () => {
    for (const [index, runtime] of runtimes.entries()) {
      const id = ids[index]!,
        view = newest(runtime);
      if (!view || mesh.now < (nextTap.get(id) ?? 0)) continue;
      nextTap.set(id, mesh.now + 120 + Math.floor(random() * 130));
      const run = runtime.ownRun(view);
      if (!run || run.done || view.phase !== "running" || view.countdown)
        continue;
      if (runtime.tap(run.board, minority(run)[0]!)) tapped++;
    }
  });
  mesh.fast = () => ({ delayMs: 20 });
  mesh.run(60_000);
  assertConverged(runtimes);
  assert.ok(tapped > 100, `the phones tapped (${tapped})`);
  const room = runtimes[0]!.roomState()!;
  assert.equal(room.stage, "over", "every run ran out");
  for (const id of ids)
    assert.ok(room.runs[id]!.swarms >= 10, `${id} cleared boards`);
  assert.ok(room.runs["bot:1"]!.swarms > 0, "the bot raced too");
  assert.ok(
    runtimes.some((runtime) => runtime.metrics().rollbacks > 0),
    "late packets rolled a replica back",
  );
  for (const runtime of runtimes) {
    assert.deepEqual(runtime.roomState()!.runs, room.runs);
    assert.equal(runtime.roomState()!.winner, room.winner);
  }
});

test("solo: no countdown, and a tap shows at once in ownRun and folds to exactly what it showed", () => {
  let now = 0,
    loop = () => {};
  const frames: Frame<FuseFrogsView>[] = [];
  const runtime = new FuseFrogsRuntime(
    "SOLO",
    DEFAULT_SETTINGS,
    {
      state: (frame) => frames.push(frame),
      event: () => {},
      status: () => {},
      ready: () => {},
    },
    {
      dependencies: fakeDependencies(
        () => now,
        (callback) => {
          loop = callback;
          return () => {};
        },
        () => "token",
      ),
    },
  );
  runtime.start();
  const run = (ms: number) => {
    for (let end = now + ms; now < end;) {
      now += 10;
      loop();
    }
  };
  run(100);
  let view = newest(runtime)!;
  assert.equal(view.phase, "running");
  assert.equal(view.countdown, false);
  assert.equal(view.players.length, 1);
  assert.equal(runtime.self, "solo");
  const before = runtime.ownRun(view)!;
  assert.deepEqual(before, runtime.ownRun(view), "no taps, no change");

  // Two taps between loop passes: the first clears board 0, the second flips a frog of board 1.
  const frog = minority(before)[0]!;
  const stamp = runtime.gameMs();
  assert.ok(runtime.tap(before.board, frog));
  let predicted = runtime.ownRun(view)!;
  assert.equal(predicted.board, 1, "the next board shows at once");
  assert.equal(predicted.swarms, 1);
  assert.ok(runtime.tap(1, 0));
  predicted = runtime.ownRun(view)!;
  assert.equal(predicted.bits, boardAt(view.seed, 1).bits ^ 1);
  // A tap naming the old board is logged but changes nothing.
  assert.ok(runtime.tap(0, frog));
  assert.deepEqual(runtime.ownRun(view), predicted);

  run(200);
  view = newest(runtime)!;
  const folded = view.players[0]!;
  const ownFolded: Run = runtime.ownRun(view)!;
  assert.deepEqual(ownFolded, predicted, "the fold changed nothing shown");
  assert.equal(folded.swarms, 1);
  assert.equal(folded.taps, 2);
  // The clear was stamped with the clock the tick came from: inside that tick, at the moment of the tap.
  assert.ok(Math.abs(folded.lastClearMs - Math.floor(stamp)) < TICK_MS);
  assert.ok(runtime.gameMs() > folded.lastClearMs);
  assert.equal(
    folded.deadlineMs,
    view.startMs + TUNING.startMs + 1500,
    "the bonus landed once",
  );
  // The prediction is the pure rule over the folded run.
  assert.deepEqual(
    applyTap(before, { board: 0, frog, atMs: folded.lastClearMs }, view.seed)
      .run.deadlineMs,
    folded.deadlineMs,
  );
  assert.ok(frames.length > 0);
  runtime.stop();
});
