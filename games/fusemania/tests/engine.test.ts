import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPACITY,
  FULL_RATING,
  POINTS,
  compileSteps,
  createTiming,
  parseSimfile,
  writeSsc,
} from "../src/engine/index.js";
import * as basics from "../src/basics.js";
import { GRID_SSC, beatMs } from "./fixtures/songs.js";
import { library, HARD } from "./fixtures/engine.js";

test("the basics repeat the engine's numbers", () => {
  assert.equal(basics.CAPACITY, CAPACITY);
  assert.equal(basics.FULL_RATING, FULL_RATING);
});

test("a simfile reads as .ssc and as .sm, and writes back the same notes", () => {
  const sim = parseSimfile(GRID_SSC);
  assert.equal(sim.title, "Grid");
  assert.equal(sim.charts.length, 2);
  assert.deepEqual(parseSimfile(writeSsc(sim)), sim);
  const sm = `#TITLE:Old;\n#ARTIST:A;\n#MUSIC:old.ogg;\n#OFFSET:-0.5;\n#BPMS:0.000=120.000,8=240;\n#STOPS:4=0.5;
// a comment
#NOTES:
     dance-single:
     someone:
     Hard:
     8:
     0.1,0.2,0.3,0.4,0.5:
1000
0100
0010
0001
,
2000
0000
3000
000M
;`;
  const old = parseSimfile(sm);
  assert.equal(old.charts[0]!.difficulty, "Hard");
  assert.equal(old.charts[0]!.meter, 8);
  assert.deepEqual(
    old.charts[0]!.notes.map((note) => [
      note.beat,
      note.column,
      note.kind,
      note.endBeat,
    ]),
    [
      [0, 0, "tap", undefined],
      [1, 1, "tap", undefined],
      [2, 2, "tap", undefined],
      [3, 3, "tap", undefined],
      [4, 0, "hold", 6],
      [7, 3, "mine", undefined],
    ],
  );
  assert.throws(() => parseSimfile("#TITLE:x;"), /tempo/);
  assert.throws(() => parseSimfile("#BPMS:0=120;"), /steps/);
});

test("the tempo map: an offset, a tempo change and a stop", () => {
  const timing = createTiming({
    offset: -0.5,
    bpms: [
      [0, 120],
      [8, 240],
    ],
    stops: [[4, 0.5]],
  });
  assert.equal(timing.timeAt(0), 0.5);
  // A note on the stop's beat is hit before the pause.
  assert.equal(timing.timeAt(4), 2.5);
  assert.equal(timing.timeAt(5), 3.5);
  assert.equal(timing.timeAt(8), 5);
  assert.equal(timing.timeAt(9), 5.25);
  assert.equal(timing.beatAt(2.75), 4);
  assert.equal(timing.beatAt(3.5), 5);
  assert.equal(timing.beatAt(5.25), 9);
  assert.equal(timing.bpmAt(3), 120);
  assert.equal(timing.bpmAt(8), 240);
});

test("a chart compiles to milliseconds, lanes and a full score", () => {
  const steps = library.steps("grid", HARD)!;
  assert.equal(steps.notes[0]!.ms, beatMs(4));
  assert.equal(steps.holds, 2);
  assert.equal(steps.mines[0]!.length, 1);
  assert.equal(steps.full, steps.steps * POINTS[0] + 2 * 5);
  assert.equal(library.song("grid")!.charts[1]!.name, "Hard");
  // A chart index past the hardest is the hardest; another width is refused.
  assert.equal(library.steps("grid", 7), steps);
  assert.equal(library.steps("nope", 0), undefined);
  const wide = parseSimfile(GRID_SSC).charts[0]!;
  assert.equal(
    compileSteps(
      { ...wide, notes: [{ beat: 0, column: 5, kind: "tap" }] },
      { offset: 0, bpms: [[0, 120]], stops: [] },
    ),
    undefined,
  );
});
