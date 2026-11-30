import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, JOIN, type RuntimeDependencies } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  TICK_MS,
  TUNING,
  fuseFrogsView,
  type FuseFrogsRoom,
  type FuseFrogsView,
} from "../src/game/index.js";
import { presentFrogs, type Viewer } from "../src/app/presenter.js";
import { dueReports, sendReport, type DueReport } from "../src/app/reports.js";
import { FuseFrogsRuntime } from "../src/app/runtime.js";
import { createPauseClock } from "../src/app/pause.js";
import { BEST_KEY, createBest, readBest } from "../src/app/best.js";
import { createFrogSounds, type SoundBus } from "../src/app/sound.js";
import {
  NOT_OPEN,
  keys,
  roomFailure,
  safeStore,
  sessionFor,
  type Store,
} from "fuse-ui/room-session";
import {
  addBot,
  clearBoard,
  fold,
  runTo,
  solo,
  started,
  tickOf,
} from "./fixtures/fuseFrogs.js";

const viewer = (patch: Partial<Viewer> = {}): Viewer => ({
  me: "a",
  host: true,
  solo: false,
  display: false,
  shared: false,
  ...patch,
});
const soloViewer = viewer({ me: "solo", solo: true });
const frame = (room: FuseFrogsRoom): FuseFrogsView => fuseFrogsView(room);
/** Folds empty ticks until every run is out of time and the match is over. */
function finish(room: FuseFrogsRoom, creator = "a"): void {
  // A bot keeps clearing and so keeps buying time: fold until every run is out (each is capped, so this ends).
  for (let guard = 0; room.stage === "running" && guard < 100; guard++) {
    const last = Math.max(
      ...Object.values(room.runs).map((run) => run.deadlineMs),
    );
    runTo(room, Math.max(room.tick + 1, tickOf(last) + 1), creator);
  }
  assert.equal(room.stage, "over");
}

// ---- presenter ----

test("a solo run: the own board from the view, the clock from the stamping clock, taps open at once", () => {
  const room = solo();
  const view = frame(room);
  const model = presentFrogs(view, soloViewer, undefined, view.nowMs);
  assert.equal(model.screen, "play");
  assert.equal(model.layout, "solo");
  assert.equal(model.live, true);
  assert.equal(model.countdown, 0, "solo has no 3-2-1");
  assert.equal(model.canTap, true);
  assert.equal(model.own?.label, "YOU");
  assert.equal(model.own?.run.count, TUNING.firstBoard.frogs);
  assert.equal(model.others.length, 0);
  // The time left is the deadline less the clock taps are stamped with, not the presentation tick.
  const own = model.own!;
  const later = presentFrogs(view, soloViewer, undefined, view.nowMs + 1234);
  assert.equal(own.remainingMs - later.own!.remainingMs, 1234);
});

test("the own board follows this device's prediction, so a flip and a clear show before the fold has them", () => {
  const room = solo();
  const view = frame(room);
  const me = view.players[0]!;
  const predicted = {
    ...me,
    board: me.board + 1,
    swarms: 1,
    bits: 0b0110,
    lastClearMs: view.nowMs,
    lastBonusMs: 1500,
    deadlineMs: me.deadlineMs + 1500,
  };
  const model = presentFrogs(view, soloViewer, predicted, view.nowMs);
  assert.equal(model.own?.run.board, me.board + 1);
  assert.equal(model.own?.swarms, 1);
  assert.deepEqual(model.own?.bonus, { key: view.nowMs, ms: 1500 });
  const gone = presentFrogs(view, soloViewer, predicted, view.nowMs + 5000);
  assert.equal(
    gone.own?.bonus,
    undefined,
    "the +1.5s flyout goes after a moment",
  );
});

test("a clear in the fold adds time once and the flyout shows its bonus", () => {
  const room = solo();
  const before = room.runs.solo!.deadlineMs;
  clearBoard(room, "solo", "solo");
  const run = room.runs.solo!;
  assert.equal(run.swarms, 1);
  const model = presentFrogs(
    frame(room),
    soloViewer,
    undefined,
    room.tick * TICK_MS,
  );
  assert.equal(model.own?.swarms, 1);
  assert.equal(model.own?.bonus?.ms, TUNING.bands[0]!.bonusMs);
  assert.ok(run.deadlineMs > before);
});

test("the clock warns in its last seconds, and a run out of time is done and takes no taps", () => {
  const room = solo();
  const deadline = room.runs.solo!.deadlineMs;
  runTo(room, tickOf(deadline - TUNING.warnMs) + 1, "solo");
  const warn = presentFrogs(
    frame(room),
    soloViewer,
    undefined,
    room.tick * TICK_MS,
  );
  assert.equal(warn.own?.warn, true);
  assert.ok(warn.own!.remainingMs <= TUNING.warnMs);
  finish(room, "solo");
  const over = presentFrogs(
    frame(room),
    soloViewer,
    undefined,
    room.tick * TICK_MS,
  );
  assert.equal(over.own?.done, true);
  assert.equal(over.own?.remainingMs, 0);
  assert.equal(over.canTap, false);
  assert.equal(over.live, false);
  assert.ok(over.result);
});

test("a room counts 3-2-1 before anyone's first board, and the clock shows the full start meanwhile", () => {
  const room = started();
  const view = frame(room);
  assert.equal(view.countdown, true);
  const model = presentFrogs(view, viewer(), undefined, view.nowMs);
  assert.equal(model.layout, "room");
  assert.equal(model.countdown, 3);
  assert.equal(model.canTap, false, "no taps before the boards open");
  assert.equal(model.own?.remainingMs, TUNING.startMs);
  assert.deepEqual(
    model.others.map((other) => [other.id, other.label]),
    [["b", "Bo"]],
  );
  assert.equal(model.own?.label, "Ada · YOU");
  const one = presentFrogs(view, viewer(), undefined, view.startMs - 400);
  assert.equal(one.countdown, 1);
  const open = presentFrogs(view, viewer(), undefined, view.startMs);
  assert.equal(open.countdown, 0);
  assert.equal(open.canTap, true);
});

test("the Shared TV shows every board and plays none; a phone in that room is its own board", () => {
  const room = started({ display: true });
  const view = frame(room);
  const tv = presentFrogs(
    view,
    viewer({ me: "tv", display: true, host: false, shared: true }),
    undefined,
    view.nowMs,
  );
  assert.equal(tv.layout, "display");
  assert.equal(tv.own, undefined);
  assert.equal(tv.canTap, false);
  assert.deepEqual(
    tv.boards.map((entry) => entry.id),
    ["a", "b"],
  );
  assert.equal(
    tv.boards.some((entry) => entry.you),
    false,
    "the TV never labels a board as its own",
  );
  const phone = presentFrogs(
    view,
    viewer({ me: "b", host: false, shared: true }),
    undefined,
    view.nowMs,
  );
  assert.equal(phone.layout, "controller");
  assert.equal(phone.own?.id, "b");
});

test("a seat taken after the start watches this run and is not asked for a name", () => {
  const room = started();
  fold(room, { a: [[JOIN, "c", "Cy", 2, "owl", 1]] });
  const model = presentFrogs(
    frame(room),
    viewer({ me: "c", host: false }),
    undefined,
    room.tick * TICK_MS,
  );
  assert.equal(model.layout, "watch");
  assert.equal(model.own, undefined);
  assert.equal(model.askName, false);
  assert.equal(
    model.boards.some((entry) => entry.id === "c"),
    false,
  );
});

test("the lobby: one player may start, the host adds AI up to five, guests wait", () => {
  const room = started();
  fold(room, { a: [[ACTION, "lobby", "m2"]] });
  const host = presentFrogs(frame(room), viewer(), undefined, 0);
  assert.equal(host.screen, "lobby");
  assert.equal(host.lobby.canStart, true);
  assert.equal(host.lobby.canAddBot, true);
  assert.equal(host.lobby.members[0]!.name, "Ada · YOU");
  const guest = presentFrogs(
    frame(room),
    viewer({ me: "b", host: false }),
    undefined,
    0,
  );
  assert.equal(guest.lobby.showStart, false);
  assert.equal(guest.lobby.note, "Waiting for the host to start");
});

test("room results rank by swarms; the host gets PLAY AGAIN and Back to lobby, a guest waits", async () => {
  const { resultBar, resultReport } =
    await import("../src/app/result-report.js");
  const room = started();
  runTo(room, tickOf(room.startMs) + 1);
  clearBoard(room, "b");
  clearBoard(room, "b");
  clearBoard(room, "a");
  finish(room);
  const host = presentFrogs(
    frame(room),
    viewer(),
    undefined,
    room.tick * TICK_MS,
  );
  const result = host.result!;
  assert.deepEqual(
    result.rows.map((row) => [row.id, row.place, row.swarms]),
    [
      ["b", 1, 2],
      ["a", 2, 1],
    ],
  );
  assert.equal(result.title, "BO WINS");
  assert.deepEqual(
    resultBar(result).actions.map((action) => action.label),
    ["Back to lobby", "PLAY AGAIN"],
  );
  const report = resultReport(result, { color: () => "#fff" });
  assert.deepEqual(report.standings?.columns, ["SWARMS", "TAPS"]);
  assert.equal(report.summary, "2 swarms cleared");
  const guest = presentFrogs(
    frame(room),
    viewer({ me: "b", host: false }),
    undefined,
    0,
  ).result!;
  assert.equal(guest.title, "YOU WIN!");
  assert.deepEqual(resultBar(guest).actions, []);
  assert.match(resultBar(guest).status ?? "", /Waiting for the host/);
});

test("solo results: swarms as the headline, the best before this run and NEW BEST", async () => {
  const { resultBar, resultReport } =
    await import("../src/app/result-report.js");
  const room = solo();
  clearBoard(room, "solo", "solo");
  clearBoard(room, "solo", "solo");
  finish(room, "solo");
  const view = frame(room);
  const beat = presentFrogs(view, soloViewer, undefined, view.nowMs, 1).result!;
  assert.equal(beat.title, "2 SWARMS");
  assert.equal(beat.newBest, true);
  assert.equal(beat.best, 1);
  const report = resultReport(beat, { color: () => "#fff" });
  assert.equal(report.headline, "2 SWARMS");
  assert.equal(report.summary, "NEW BEST!");
  assert.deepEqual(report.standings?.rows[0]?.values.slice(0, 2), ["2", "2"]);
  assert.deepEqual(resultBar(beat).actions, [
    { id: "rematch", label: "PLAY AGAIN", primary: true },
  ]);
  const short = presentFrogs(
    view,
    soloViewer,
    undefined,
    view.nowMs,
    5,
  ).result!;
  assert.equal(short.newBest, false);
  assert.equal(
    resultReport(short, { color: () => "#fff" }).summary,
    "Best 5 swarms",
  );
  const first = presentFrogs(view, soloViewer, undefined, view.nowMs).result!;
  assert.equal(first.newBest, true, "the first run with a swarm is a best");
});

// ---- best, pause, sounds ----

test("the solo best: kept when beaten, the best before the run answered for as long as its results are up", () => {
  const store = memoryStore();
  const best = createBest(store);
  assert.equal(best.settle("m1", 3), undefined);
  assert.equal(readBest(store), 3);
  assert.equal(
    best.settle("m1", 3),
    undefined,
    "the same run keeps its before",
  );
  assert.equal(best.settle("m2", 2), 3);
  assert.equal(readBest(store), 3, "a lower run keeps the best");
  assert.equal(best.settle("m3", 7), 3);
  assert.equal(store.data.get(BEST_KEY), "7");
  assert.equal(best.settle("m4", 0), 7);
  store.setItem(BEST_KEY, "junk");
  assert.equal(readBest(store), undefined);
});

test("the pause clock stands still while paused and goes on from where it stood", () => {
  let source = 1000;
  const clock = createPauseClock(() => source);
  source = 1500;
  assert.equal(clock.now(), 1500);
  clock.pause();
  source = 9000;
  assert.equal(clock.now(), 1500);
  assert.equal(clock.paused, true);
  clock.pause();
  clock.resume();
  assert.equal(clock.now(), 1500);
  source = 9100;
  assert.equal(clock.now(), 1600);
});

test("a paused solo run keeps exactly the time it had, and a tap while hidden logs nothing", () => {
  let source = 0,
    hidden = false;
  const loops: (() => void)[] = [];
  const clock = createPauseClock(() => source);
  const dependencies: RuntimeDependencies = {
    now: clock.now,
    hidden: () => hidden,
    token: () => `m${source}`,
    generation: () => 1,
    schedule: (callback) => {
      loops.push(callback);
      return () => {};
    },
    onVisibilityChange: () => () => {},
  };
  const frames: FuseFrogsView[] = [];
  const runtime = new FuseFrogsRuntime(
    "SOLO",
    DEFAULT_SETTINGS,
    {
      state: (view) => frames.push(view),
      event: () => {},
      status: () => {},
      ready: () => {},
    },
    { dependencies, humanName: "Ada" },
  );
  runtime.start();
  const run = (ms: number) => {
    for (let step = 0; step < ms / 10; step++) {
      source += 10;
      for (const loop of loops) loop();
    }
  };
  run(1000);
  const view = frames.at(-1)!;
  assert.equal(view.phase, "running");
  const left = () =>
    presentFrogs(
      frames.at(-1)!,
      soloViewer,
      runtime.ownRun(frames.at(-1)!),
      runtime.gameMs(),
    ).own!.remainingMs;
  const before = left();
  clock.pause();
  run(7000);
  assert.equal(left(), before, "nothing ran while paused");
  clock.resume();
  assert.equal(left(), before, "RESUME restores the time exactly");
  run(500);
  assert.ok(before - left() >= 450 && before - left() <= 550);
  runtime.stop();
});

test("sounds go to the shared effects bus: a soft tick per flip, a brighter note per clear", () => {
  const tones: number[] = [],
    jingles: number[][] = [];
  const bus: SoundBus = {
    tone: (options) => void tones.push(options.frequency),
    jingle: (notes) => void jingles.push([...notes]),
  };
  const sounds = createFrogSounds(bus);
  sounds.flip();
  sounds.clear(1);
  sounds.clear(5);
  assert.equal(tones.length, 1);
  assert.equal(jingles.length, 2);
  assert.ok(jingles[1]![0]! > jingles[0]![0]!, "later swarms ring higher");
});

// ---- reports ----

test("a device reports the run once it is confirmed: the round receipt and the match, each once", () => {
  const room = started();
  runTo(room, tickOf(room.startMs) + 1);
  clearBoard(room, "a");
  finish(room);
  assert.deepEqual(
    dueReports(room, "a", room.endTick - 1, new Set()),
    [],
    "not yet confirmed",
  );
  const due = dueReports(room, "a", room.tick, new Set());
  assert.deepEqual(
    due.map((report) => [report.key, report.path]),
    [
      ["m1:1", "round-results"],
      ["m1:match", "results"],
    ],
  );
  assert.equal(due[1]!.result.winnerId, "a");
  assert.deepEqual(
    dueReports(room, "a", room.tick, new Set(due.map((report) => report.key))),
    [],
  );
  assert.deepEqual(
    dueReports(room, "tv", room.tick, new Set()),
    [],
    "the TV raced nothing",
  );
  const bots = started(DEFAULT_SETTINGS, [addBot("bot:1", 2)]);
  finish(bots);
  assert.deepEqual(dueReports(bots, "bot:1", bots.tick, new Set()), []);
});

test("a report goes with the room token, retries a lost race and stops at a refusal", async () => {
  const room = started();
  finish(room);
  const [report] = dueReports(room, "a", room.tick, new Set()) as [DueReport];
  const calls: { url: string; init: RequestInit }[] = [];
  const replies = [
    () => new Response("{}", { status: 503 }),
    () => {
      throw new TypeError("offline");
    },
    () => Response.json({ status: "confirmed" }),
  ];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return replies.shift()!();
  }) as typeof fetch;
  const waits: number[] = [];
  const wait = async (ms: number) => {
    waits.push(ms);
  };
  assert.equal(
    await sendReport("https://rooms/x", report, {
      fetch: fetcher,
      roomToken: "t0k",
      wait,
    }),
    "confirmed",
  );
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [1000, 2000]);
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer t0k");
});

// ---- session ----

function memoryStore(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}
const valid = (code: string) => /^[A-Z0-9]{4,10}$/.test(code);

test("the page's query decides landing, solo, creator, joiner or shared screen", () => {
  const store = memoryStore(),
    names = keys("fuse-frogs");
  let n = 0;
  const secret = () => `secret-${++n}`;
  const session = (search: string) =>
    sessionFor(search, store, "fuse-frogs", valid, secret);
  assert.deepEqual(session(""), { kind: "landing" });
  assert.deepEqual(session("?mute"), { kind: "landing" });
  assert.deepEqual(session("?solo=1&mute"), { kind: "solo" });
  assert.deepEqual(session("?room=no!"), { kind: "invalid", code: "NO!" });
  store.setItem(names.host("AB42AA"), "host-token");
  assert.deepEqual(session("?room=ab42aa"), {
    kind: "room",
    code: "AB42AA",
    role: "host",
    token: "host-token",
  });
  const joiner = session("?room=CD12AA");
  assert.deepEqual(joiner, {
    kind: "room",
    code: "CD12AA",
    role: "joiner",
    token: "secret-1",
  });
  assert.deepEqual(
    session("?room=CD12AA"),
    joiner,
    "a refresh is the same member",
  );
  assert.deepEqual(session("?room=AB42AA&display=1"), {
    kind: "room",
    code: "AB42AA",
    role: "display",
    token: "secret-2",
  });
  assert.notDeepEqual(
    session("?room=AB42AA&display=1"),
    session("?room=AB42AA&display=1"),
    "the shared screen takes a fresh token every load",
  );
  assert.equal(keys("fuse-frogs").name, "fuse-frogs-player-name");
});

test("storage that throws falls back to memory for the page's life", () => {
  const refused = safeStore(() => {
    throw new Error("SecurityError");
  });
  assert.equal(refused.getItem("a"), null);
  refused.setItem("a", "1");
  assert.equal(refused.getItem("a"), "1");
  refused.removeItem("a");
  assert.equal(refused.getItem("a"), null);

  const backing = memoryStore();
  const working = safeStore(() => backing as unknown as Storage);
  working.setItem("k", "v");
  assert.equal(backing.data.get("k"), "v");
  assert.equal(working.getItem("k"), "v");
  working.removeItem("k");
  assert.equal(backing.data.has("k"), false);

  let fail = false;
  const flaky = safeStore(
    () =>
      ({
        getItem: (key: string) => {
          if (fail) throw new Error("quota");
          return key === "probe" ? null : "stored";
        },
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: () => {
          throw new Error("quota");
        },
      }) as unknown as Storage,
  );
  flaky.setItem("x", "1");
  assert.equal(flaky.getItem("x"), "stored");
  fail = true;
  assert.equal(flaky.getItem("x"), "1", "a failing read falls back to memory");
  flaky.removeItem("x");
  assert.equal(flaky.getItem("x"), null);
});

test("a service that does not host the game yet says so in the page's words", () => {
  assert.equal(roomFailure("Unknown game"), NOT_OPEN);
  assert.equal(
    roomFailure("Room is for another game"),
    "That code is a room of another game",
  );
  assert.equal(roomFailure("Room not found"), "Room not found");
});
