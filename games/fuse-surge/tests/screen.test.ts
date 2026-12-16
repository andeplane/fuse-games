import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/engine/tuning.js";
import {
  ACTION,
  BOT,
  JOIN,
  LEAVE,
  PRESENCE,
  SETTINGS,
  SPECTATOR,
} from "fuse-netcode";
import { STEPS_PER_TICK } from "../src/engine/index.js";
import {
  BOT_CHOICES,
  HIT_CHOICES,
  PACE_CHOICES,
  RECOVER_CHOICES,
  ROUND_SETTLE_STEPS,
  TARGET_CHOICES,
  TIME_CHOICES,
  createRoundWatch,
  listNames,
  present,
  type Viewer,
} from "../src/app/presenter.js";
import { DEFAULT_SETTINGS, parseSettings, view } from "../src/online/game.js";
import { finish, fold, run, seated, started } from "./fixtures/room.js";

const host: Viewer = { me: "a", host: true, solo: false, display: false },
  guest: Viewer = { me: "b", host: false, solo: false, display: false },
  tv: Viewer = { me: "", host: false, solo: false, display: true },
  stranger: Viewer = { me: "z", host: false, solo: false, display: false };

test("the lobby offers the match's choices, and says who can start", () => {
  for (const choices of [
    HIT_CHOICES,
    TIME_CHOICES,
    PACE_CHOICES,
    TARGET_CHOICES,
    RECOVER_CHOICES,
    BOT_CHOICES,
  ])
    assert.ok(choices.length >= 2);
  // Every choice the lobby offers is a setting the room takes, and the defaults are among them.
  for (const [key, choices] of [
    ["hits", HIT_CHOICES],
    ["seconds", TIME_CHOICES],
    ["pace", PACE_CHOICES],
    ["target", TARGET_CHOICES],
    ["recover", RECOVER_CHOICES],
    ["bot", BOT_CHOICES],
  ] as const) {
    for (const choice of choices)
      assert.ok(
        parseSettings({ ...DEFAULT_SETTINGS, [key]: choice.value }),
        key,
      );
    assert.ok(
      choices.some((choice) => choice.value === DEFAULT_SETTINGS[key]),
      key,
    );
  }
  const empty = present(view(fold0()), stranger);
  assert.equal(empty.lobby.note, "Pick a name to take a seat");
  assert.equal(empty.askName, true);
  const one = seated();
  fold(one, { a: [[LEAVE, "b"]] });
  const alone = present(view(one), host);
  assert.equal(alone.screen, "lobby");
  assert.equal(alone.lobby.canStart, false);
  assert.match(alone.lobby.note, /needs two riders/);
  assert.equal(
    present(view(one), { ...host, solo: true }).lobby.note,
    "Add an AI opponent to start.",
  );
  assert.equal(alone.lobby.canAddBot, true);
  const room = seated();
  const mine = present(view(room), host);
  assert.equal(mine.lobby.canStart, true);
  assert.equal(mine.lobby.showStart, true);
  assert.equal(mine.lobby.editable, true);
  assert.equal(mine.lobby.note, "");
  assert.deepEqual(
    mine.lobby.members.map((member) => [member.name, member.you]),
    [
      ["Ada", true],
      ["Bo", false],
    ],
  );
  const theirs = present(view(room), guest);
  assert.equal(theirs.lobby.showStart, false);
  assert.equal(theirs.lobby.editable, false);
  assert.equal(theirs.lobby.note, "Waiting for the host to start");
  assert.deepEqual(theirs.lobby.removable, []);
  // A bot can be removed by the host, and a shared room says how it works.
  fold(room, { a: [[BOT, "add", "bot:1", "Volt", 2, "robot"]] });
  fold(room, { a: [[SETTINGS, { ...DEFAULT_SETTINGS, display: true }]] });
  const shared = present(view(room), host);
  assert.deepEqual(shared.lobby.removable, ["bot:1"]);
  assert.equal(shared.lobby.hasBot, true);
  assert.match(shared.lobby.note, /Shared screen/);
  assert.equal(present(view(room), tv).askName, false);
  assert.equal(present(view(room), { ...stranger, solo: true }).askName, false);
  assert.equal(listNames(["A"]), "A");
  assert.equal(listNames(["A", "B"]), "A & B");
  assert.equal(listNames(["A", "B", "C"]), "A, B & C");
});

/** An empty room in its lobby. */
function fold0() {
  const room = seated();
  fold(room, { a: [[LEAVE, "b"]] });
  fold(room, { a: [[LEAVE, "a"]] });
  return room;
}

test("in a match each rider gets its line; on a shared screen a phone becomes a controller", () => {
  const room = started({ ...DEFAULT_SETTINGS, target: 2 });
  let mine = present(view(room), host);
  assert.equal(mine.screen, "play");
  assert.equal(mine.riding, true);
  assert.equal(mine.localSlot, 0);
  assert.equal(
    mine.controlsVisible,
    true,
    "the guide shows for the first countdown",
  );
  assert.equal(mine.status, "ROUND 1 · GET READY");
  assert.deepEqual(mine.names, ["Ada", "Bo"]);
  assert.deepEqual(
    mine.riders.map((rider) => [
      rider.name,
      rider.you,
      rider.away,
      rider.wins,
      rider.out,
    ]),
    [
      ["Ada", true, false, 0, false],
      ["Bo", false, false, 0, false],
    ],
  );
  run(room, T.READY_STEPS / STEPS_PER_TICK);
  mine = present(view(room), host);
  assert.equal(mine.controlsVisible, false);
  assert.equal(mine.status, "3 HITS LEFT · 120 S");
  room.world!.riders[0]!.hits = 2;
  assert.match(present(view(room), host).status, /^1 HIT LEFT/);
  // A watcher, a seat for the next match and a stranger each get a line under the deck; the TV gets none.
  const watching = present(view(room), stranger);
  assert.equal(watching.screen, "play");
  assert.equal(watching.riding, false);
  assert.equal(watching.status, "ROUND 1");
  assert.equal(watching.note, "Pick a name to ride in the next match");
  fold(room, { a: [[SPECTATOR, "join", "z", "Zed", 1]] });
  assert.equal(present(view(room), stranger).note, "Watching");
  fold(room, { a: [[JOIN, "y", "Yo", 2, "robot", 1]] });
  assert.equal(
    present(view(room), { ...stranger, me: "y" }).note,
    "You ride in the next match",
  );
  assert.equal(present(view(room), tv).note, "");
  // b's device drops: its rider is away.
  fold(room, { a: [[PRESENCE, "b", false, 1]] });
  assert.equal(present(view(room), host).riders[1]!.away, true);
  // b is knocked off: the round is a's.
  finishRound(room, 0);
  const won = present(view(room), host),
    lost = present(view(room), guest);
  assert.equal(won.status, "ROUND WON!");
  assert.equal(lost.status, "ROUND LOST");
  assert.equal(won.riders[0]!.wins, 1);
  assert.equal(lost.riders[1]!.out, true);
  // A shared screen: riders hold controllers, the TV shows the deck.
  const shared = started({ ...DEFAULT_SETTINGS, display: true });
  assert.equal(present(view(shared), host).screen, "controller");
  assert.equal(present(view(shared), tv).screen, "play");
  assert.equal(present(view(shared), stranger).screen, "play");
});

/** Knocks everyone but `winner` off the deck this round. */
function finishRound(room: ReturnType<typeof started>, winner: number): void {
  const world = room.world!;
  const round = world.round;
  for (
    let i = 0;
    i < 2000 && world.phase !== "break" && world.round === round;
    i++
  ) {
    if (world.phase === "play")
      for (const [slot, rider] of world.riders.entries())
        if (slot !== winner && !rider.out)
          Object.assign(rider, {
            hits: world.rules.hits,
            out: true,
            duck: false,
            reel: 0,
            grace: 0,
          });
    run(room, 1);
  }
}

test("a rider knocked off reads so, a drawn round is drawn, and the result names the winner or the draw", () => {
  const room = started({ ...DEFAULT_SETTINGS, target: 1, hits: 1 });
  fold(room, { a: [[JOIN, "c", "Cy", 2, "robot", 1]] });
  run(room, T.READY_STEPS / STEPS_PER_TICK);
  // Nobody moves: the first surge takes both riders together.
  for (let i = 0; i < 2000 && room.world!.phase === "play"; i++) {
    run(room, 1);
    if (room.world!.riders[0]!.out && room.world!.phase === "play")
      assert.equal(present(view(room), host).status, "KNOCKED OFF");
  }
  assert.equal(room.world!.phase, "break");
  assert.equal(present(view(room), host).status, "ROUND DRAWN");
  run(room, T.BREAK_STEPS / STEPS_PER_TICK);
  assert.equal(room.stage, "over");
  const drawn = present(view(room), host);
  assert.equal(drawn.status, "A DRAW!");
  assert.equal(drawn.result!.title, "A DRAW: YOU SHARE IT!");
  assert.equal(drawn.result!.host, true);
  assert.equal(drawn.result!.waiting, "");
  assert.match(drawn.result!.lines[0]!, /^Ada: 1 round · 0 dodged · 1 hit$/);
  const onlooker = present(view(room), { ...stranger, me: "c" });
  assert.equal(onlooker.result!.title, "A DRAW: ADA & BO");
  assert.equal(
    onlooker.result!.waiting,
    "Waiting for the host to start a rematch",
  );
  assert.equal(onlooker.status, "MATCH OVER");
  assert.equal(onlooker.note, "", "the result speaks for itself");
  // One winner.
  const duel = started({ ...DEFAULT_SETTINGS, target: 2 });
  finish(duel, 1);
  assert.equal(present(view(duel), guest).result!.title, "YOU WIN!");
  assert.equal(present(view(duel), guest).status, "YOU WIN!");
  assert.equal(present(view(duel), host).result!.title, "BO WINS");
  assert.equal(present(view(duel), host).status, "YOU LOSE");
  assert.match(present(view(duel), host).result!.lines[0]!, /^Bo: 2 rounds/);
});

test("each round is reported once, by a device that rode it, after its end has settled", () => {
  const room = started({ ...DEFAULT_SETTINGS, target: 2 });
  const mine = createRoundWatch(),
    watcher = createRoundWatch();
  assert.deepEqual(
    mine(view(seated()), "a"),
    [],
    "no match, nothing to report",
  );
  assert.deepEqual(mine(view(room), "a"), []);
  finishRound(room, 0);
  assert.deepEqual(mine(view(room), "a"), [], "not settled yet");
  run(room, ROUND_SETTLE_STEPS / STEPS_PER_TICK + 1);
  assert.deepEqual(mine(view(room), "a"), [
    { round: 1, reason: "last", won: true, riders: 2, seconds: 120, hits: 3 },
  ]);
  assert.deepEqual(mine(view(room), "a"), [], "once");
  assert.deepEqual(watcher(view(room), "z"), [], "a watcher rode nothing");
  finish(room, 1);
  // The second round ended the match... and a's device slept through the third: it reports the last it sees.
  const last = mine(view(room), "a");
  assert.equal(last.length, 1);
  assert.equal(last[0]!.won, false);
  assert.equal(last[0]!.round, room.world!.round);
  // A new match starts the count again.
  fold(room, { a: [[ACTION, "rematch", "m2"]] });
  assert.deepEqual(mine(view(room), "b"), []);
  finishRound(room, 1);
  run(room, ROUND_SETTLE_STEPS / STEPS_PER_TICK + 1);
  assert.equal(mine(view(room), "b")[0]!.round, 1);
  // A page that loads into a match under way (a reload) reports only the rounds that end from then on.
  const reloaded = createRoundWatch();
  assert.deepEqual(reloaded(view(room), "b"), [], "this round was reported");
  run(room, T.BREAK_STEPS / STEPS_PER_TICK);
  assert.equal(room.world!.round, 2);
  const midRound = createRoundWatch();
  assert.deepEqual(midRound(view(room), "b"), []);
  finishRound(room, 1);
  run(room, ROUND_SETTLE_STEPS / STEPS_PER_TICK + 1);
  assert.equal(reloaded(view(room), "b")[0]!.round, 2);
  assert.equal(midRound(view(room), "b")[0]!.round, 2);
});
