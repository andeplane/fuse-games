import test from "node:test";
import assert from "node:assert/strict";
import { JOIN, packMessage, unpackMessage } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  TICK_MS,
  createRoom,
  TUNING,
  fuseFrogsGame,
  fuseFrogsView,
  type FuseFrogsRoom,
} from "../src/game/index.js";
import {
  addBot,
  clearBoard,
  fold,
  runTo,
  solo,
  started,
} from "./fixtures/fuseFrogs.js";

const { encode, decode } = fuseFrogsGame.checkpoint;
const roundTrip = (room: FuseFrogsRoom) =>
  decode(unpackMessage(packMessage(encode(room))) as unknown[], room.tick);

/** The room's fields as plain mutable data, to corrupt one at a time. */
const fieldsOf = (room: FuseFrogsRoom): unknown[][] =>
  structuredClone(encode(room)) as unknown[][];
/** The encoded run row of the first run. */
const RUN = {
  board: 3,
  bits: 4,
  deadline: 5,
  taps: 6,
  lastClear: 7,
  bonus: 8,
  done: 9,
  next: 10,
};

/** A room mid-run: two humans and a bot, boards cleared, and a seat taken late. */
function midRun(): FuseFrogsRoom {
  const room = started(undefined, [addBot("bot:1", 2)]);
  runTo(room, room.startMs / TICK_MS + 20);
  clearBoard(room, "a");
  clearBoard(room, "a");
  clearBoard(room, "b");
  fold(room, { a: [[JOIN, "c", "Cy", 3, "owl", 1]] });
  runTo(room, room.tick + 30);
  return room;
}

test("the checkpoint round-trips the room whole in every stage", () => {
  const lobby = createRoom("m0", DEFAULT_SETTINGS);
  fold(lobby, { a: [[JOIN, "a", "Ada", 0, "fox", 1], addBot("bot:1", 1)] });
  const rooms: [string, FuseFrogsRoom][] = [
    ["lobby", lobby],
    ["countdown", started(undefined, [addBot("bot:1", 2)])],
    ["solo", solo()],
    ["mid-run", midRun()],
  ];
  const over = midRun();
  runTo(over, 20_000);
  assert.equal(over.stage, "over");
  rooms.push(["over", over]);
  for (const [name, room] of rooms) {
    const decoded = roundTrip(room);
    assert.ok(decoded, `${name} decodes`);
    assert.equal(fuseFrogsGame.hash(decoded), fuseFrogsGame.hash(room), name);
    assert.deepEqual(fuseFrogsView(decoded), fuseFrogsView(room), name);
    // And it folds on exactly as the original.
    if (room.stage === "running") {
      runTo(decoded, room.tick + 200);
      runTo(room, room.tick + 200);
      assert.equal(fuseFrogsGame.hash(decoded), fuseFrogsGame.hash(room), name);
    }
  }
});

test("a corrupt or inconsistent checkpoint is refused whole", () => {
  const room = midRun();
  assert.ok(roundTrip(room));
  const corrupt = (
    name: string,
    change: (fields: unknown[][], run: unknown[]) => void,
    tick = room.tick,
  ) => {
    const fields = fieldsOf(room),
      run = fields[3]![0] as unknown[];
    change(fields, run);
    assert.equal(decode(fields, tick), undefined, name);
  };
  const a = room.runs.a!;
  corrupt("bits past the board", (_, run) => {
    run[RUN.bits] = 2 ** a.count;
  });
  corrupt("a solved board", (_, run) => {
    run[RUN.bits] = 0;
  });
  corrupt("a board the swarms do not match", (_, run) => {
    run[RUN.board] = (run[RUN.board] as number) + 7;
  });
  corrupt("a deadline past the cap", (_, run) => {
    run[RUN.deadline] = room.tick * TICK_MS + TUNING.capMs + 1;
  });
  corrupt("a deadline below the starting clock", (_, run) => {
    run[RUN.deadline] = room.startMs + TUNING.startMs - 1;
  });
  corrupt("done before the deadline", (_, run) => {
    run[RUN.done] = true;
  });
  corrupt("fewer taps than swarms", (_, run) => {
    run[RUN.taps] = 0;
  });
  corrupt("a clear in the future", (_, run) => {
    run[RUN.lastClear] = room.tick * TICK_MS + 1;
  });
  corrupt("a bonus no band gives", (_, run) => {
    run[RUN.bonus] = 5000;
  });
  corrupt("a fractional deadline", (_, run) => {
    run[RUN.deadline] = a.deadlineMs + 0.5;
  });
  corrupt("a bot without its next tap", (fields) => {
    const bot = (fields[3] as unknown[][]).find((row) => row[0] === "bot:1")!;
    bot[RUN.next] = null;
  });
  corrupt("a bot's next tap far ahead", (fields) => {
    const bot = (fields[3] as unknown[][]).find((row) => row[0] === "bot:1")!;
    bot[RUN.next] = room.tick + 1000;
  });
  corrupt("a run id that is Object.prototype's", (_, run) => {
    run[0] = "constructor";
  });
  corrupt("two runs in one slot", (fields) => {
    (fields[3] as unknown[][])[1]![2] = 0;
  });
  corrupt("the same run twice", (fields) => {
    (fields[3] as unknown[][]).push((fields[3] as unknown[][])[0]!);
  });
  corrupt("a start that is not the start tick's", (fields) => {
    fields[0]![4] = (fields[0]![4] as number) + 1;
  });
  corrupt("a solo flag the start disagrees with", (fields) => {
    fields[0]![2] = true;
  });
  corrupt("an unknown stage", (fields) => {
    fields[0]![1] = "between";
  });
  corrupt("a winner while running", (fields) => {
    fields[0]![5] = "a";
  });
  corrupt("an end tick while running", (fields) => {
    fields[0]![6] = room.tick;
  });
  corrupt("finishers while running", (fields) => {
    fields[4] = [["a"], ["a"]];
  });
  corrupt("settings with a stray key", (fields) => {
    (fields as unknown[])[2] = { display: false, turnTicks: 300 };
  });
  corrupt("an extra field", (fields) => {
    fields.push([]);
  });
  corrupt("a start after the tick", () => {}, room.startTick - 1);

  // Over: the winner must be the best run, and the present list known runs in order.
  const over = midRun();
  runTo(over, 20_000);
  const end = (change: (fields: unknown[][]) => void, name: string) => {
    const fields = fieldsOf(over);
    change(fields);
    assert.equal(decode(fields, over.tick), undefined, name);
  };
  assert.ok(roundTrip(over));
  end((fields) => {
    fields[0]![5] = "b";
  }, "a winner who is not the best run");
  end((fields) => {
    fields[0]![5] = "";
  }, "no winner when over");
  end((fields) => {
    fields[4] = [["b", "a"], []];
  }, "an unsorted present list");
  end((fields) => {
    fields[4] = [["a"], ["b"]];
  }, "a finisher who was not present");
  end((fields) => {
    fields[4] = [["zed"], []];
  }, "a present player with no run");
  end((fields) => {
    const row = (fields[3] as unknown[][])[0]!;
    row[RUN.done] = false;
  }, "a run not done though its deadline passed before the end");
});

test("a lobby carries no runs", () => {
  const fields = fieldsOf(solo());
  fields[0]![1] = "lobby";
  assert.equal(decode(fields, 10), undefined);
});
