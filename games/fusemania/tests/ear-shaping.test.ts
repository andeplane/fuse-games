import test from "node:test";
import assert from "node:assert/strict";
import { createAudioRig } from "fuse-ui/game-audio-fake";
import { SHAPE_EASE, createGameAudio } from "fuse-ui/game-audio";
import {
  DRUNK,
  FADE,
  ITEM_HINTS,
  ITEM_KINDS,
  ITEM_MS,
  ITEM_NAMES,
  PINGPONG,
  hitsOne,
  isAttack,
  type Effect,
} from "../src/engine/index.js";
import {
  FADE_EASE_MS,
  FADE_FLOOR,
  PINGPONG_REACH,
  songShape,
} from "../src/app/song-fx.js";

test("fade and ping-pong are attacks with a name, a hint and a length", () => {
  for (const kind of [FADE, PINGPONG]) {
    assert.ok(kind < ITEM_KINDS);
    assert.ok(isAttack(kind) && hitsOne(kind));
    assert.ok(ITEM_NAMES[kind] && ITEM_HINTS[kind]);
    assert.ok(ITEM_MS[kind]! > 0);
  }
  assert.equal(ITEM_NAMES.length, ITEM_KINDS);
  assert.equal(ITEM_HINTS.length, ITEM_KINDS);
  assert.equal(ITEM_MS.length, ITEM_KINDS);
  assert.equal(hitsOne(DRUNK), false);
});

test("the song is left alone unless the rider is under a fade or ping-pong", () => {
  assert.deepEqual(songShape([], 5000, 3.2), { level: 1, pan: 0 });
  const other: Effect = [DRUNK, 1000, 9000, 1];
  assert.deepEqual(songShape([other], 5000, 3.2), { level: 1, pan: 0 });
  const fade: Effect = [FADE, 10_000, 18_000, 1];
  assert.deepEqual(songShape([fade], 9999, 0), { level: 1, pan: 0 });
  assert.deepEqual(songShape([fade], 18_000, 0), { level: 1, pan: 0 });
});

test("a fade goes down smoothly to a trace and comes back before it ends", () => {
  const fade: Effect = [FADE, 10_000, 18_000, 1];
  let last = 1;
  for (let ms = 10_000; ms <= 10_000 + FADE_EASE_MS; ms += 50) {
    const { level, pan } = songShape([fade], ms, ms / 500);
    assert.equal(pan, 0);
    assert.ok(level <= last && last - level < 0.08, `no step at ${ms}`);
    last = level;
  }
  assert.ok(Math.abs(songShape([fade], 14_000, 0).level - FADE_FLOOR) < 1e-9);
  assert.ok(songShape([fade], 17_900, 0).level > 0.95);
  // Symmetric: as far from the end as from the start sounds the same.
  assert.ok(
    Math.abs(
      songShape([fade], 10_400, 0).level - songShape([fade], 17_600, 0).level,
    ) < 1e-9,
  );
});

test("ping-pong throws the song from ear to ear on the beat and never makes it louder", () => {
  const swing: Effect = [PINGPONG, 10_000, 19_000, 1];
  const at = (beat: number) => songShape([swing], 14_000, beat);
  assert.ok(Math.abs(at(0).pan - PINGPONG_REACH) < 1e-9, "one ear on a beat");
  assert.ok(Math.abs(at(1).pan + PINGPONG_REACH) < 1e-9, "the other next");
  assert.ok(Math.abs(at(0.5).pan) < 1e-9, "through the middle between");
  assert.ok(Math.abs(at(2).pan - at(0).pan) < 1e-9);
  for (let beat = 0; beat < 4; beat += 0.05) {
    const { level, pan } = at(beat);
    assert.ok(Math.abs(pan) <= PINGPONG_REACH + 1e-9 && PINGPONG_REACH < 1);
    assert.ok(level <= 1 && level >= 0.7);
    // Turned down the further out it is.
    assert.ok(Math.abs(level - (1 - 0.3 * Math.abs(pan))) < 1e-9);
  }
  // It eases in: no jump to one ear at the first frame.
  assert.ok(Math.abs(songShape([swing], 10_010, 0).pan) < 0.05);
  // Under both at once the song is quiet and still moving.
  const both = songShape([swing, [FADE, 10_000, 19_000, 2]], 14_000, 0);
  assert.ok(both.level < FADE_FLOOR + 1e-9 && both.pan > 0.8);
});

test("shaping a song changes only its loudness per ear, never when it plays", async () => {
  const r = createAudioRig();
  const audio = createGameAudio(r.deps);
  audio.unlock();
  r.addSong("/a.mp3", 90);
  const song = (await audio.loadSong("/a.mp3"))!;
  r.context.currentTime = 10;
  song.play(10.5, 3);
  const source = r.buffers.at(-1)!;
  const bus = source.output;
  const gains = r.gains.length;
  // The song as it is needs nothing in its way.
  song.shape(1, 0);
  assert.equal(r.gains.length, gains);
  assert.equal(source.output, bus);

  song.shape(0.25, -0.5);
  const gain = r.gains.at(-1)!,
    panner = r.panners.at(-1)!;
  assert.equal(r.gains.length, gains + 1);
  assert.equal(source.output, gain, "the running song goes through it");
  assert.equal(gain.gain.value, 0.25);
  assert.equal(panner.pan.value, -0.5);
  assert.deepEqual(source.started, { at: 10.5, offset: 3 }, "not restarted");
  assert.equal(source.stopped, false);
  assert.ok(SHAPE_EASE > 0 && SHAPE_EASE < 0.1);

  // Out of range and not-a-number are held to what a speaker can take.
  song.shape(7, -3);
  assert.equal(gain.gain.value, 1);
  assert.equal(panner.pan.value, -1);
  song.shape(Number.NaN, Number.NaN);
  assert.equal(gain.gain.value, 1);
  assert.equal(panner.pan.value, 0);

  // A later play of the same song keeps its way out, and so its shape.
  song.shape(0.5, 0);
  song.play(20, 0);
  assert.equal(r.buffers.at(-1)!.output, gain);
  assert.equal(r.gains.length, gains + 1, "one way out per song");

  // Stopped mid-effect, or run out: the next play starts as the song itself.
  song.shape(0.04, 0.8);
  song.stop();
  assert.equal(gain.gain.value, 1);
  assert.equal(panner.pan.value, 0);
  song.play(30, 0);
  song.shape(0.04, 0.8);
  r.buffers.at(-1)!.end();
  assert.equal(gain.gain.value, 1);
  assert.equal(panner.pan.value, 0);
  song.play(40, 0);
  song.shape(0.3, 0);
  assert.equal(gain.gain.value, 0.3, "and can be shaped again");
});

test("a browser without a stereo panner still fades", async () => {
  const r = createAudioRig();
  delete r.context.createStereoPanner;
  const audio = createGameAudio(r.deps);
  audio.unlock();
  r.addSong("/a.mp3", 30);
  const song = (await audio.loadSong("/a.mp3"))!;
  song.play(0, 0);
  song.shape(0.1, 0.9);
  assert.equal(r.gains.at(-1)!.gain.value, 0.1);
  assert.equal(r.panners.length, 0);
  assert.equal(r.buffers.at(-1)!.output, r.gains.at(-1));
});
