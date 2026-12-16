import assert from "node:assert/strict";
import test from "node:test";
import { AUDIO_KEY } from "fuse-ui/game-audio";
import { createMemoryStorage } from "fuse-ui/safe-storage";
import { resultReport } from "../src/app/result-report.js";
import { createSounds } from "../src/app/sound.js";
import { fuseheadsView } from "../src/game/game.js";
import { started } from "./fixtures/fuseheads.js";

function audio(forced = false) {
  const played: string[] = [];
  const paused: string[] = [];
  const store = createMemoryStorage();
  const sounds = createSounds(store, forced, () => ({
    src: "",
    volume: 0,
    currentTime: 1,
    pause() {
      paused.push(this.src);
    },
    async play() {
      played.push(this.src.split("/").at(-1)!);
    },
  }));
  const world = started().world!;
  const advance = (match = "match") => {
    world.tick++;
    sounds.observe(match, world);
  };
  return { played, paused, sounds, store, world, advance };
}

test("sound follows forward ticks only and gives damage and explosives priority", () => {
  const { played, world, advance, sounds } = audio();
  const hero = world.players[0]!;
  hero.grounded = true;
  advance();
  world.bumps.push({ column: 3, row: 2, until: 42 });
  world.tnt--;
  hero.lives--;
  hero.score++;
  advance();
  assert.deepEqual(played, ["tnt.wav", "hurt.wav"]);
  world.tnt--;
  sounds.observe("match", world);
  sounds.observe("match", { ...world, tick: world.tick - 1 });
  assert.equal(played.length, 2);
  advance("next");
  assert.equal(played.length, 2, "a new match establishes its own baseline");
  world.bumps[0]!.until++;
  hero.vy = -1;
  hero.grounded = false;
  advance("next");
  assert.deepEqual(played.slice(2), ["bonk.wav", "jump.wav"]);
});

test("collecting a gem plays one cue even when it raises the score", () => {
  const { played, world, advance } = audio();
  const hero = world.players[0]!;
  world.pickups.push({ column: 2, row: 1, type: 1, y: 16, vy: 0, age: 0 });
  advance();
  hero.score++;
  world.pickups.pop();
  advance();
  assert.deepEqual(played, ["gem.wav"]);
  hero.score++;
  advance();
  assert.deepEqual(played, ["gem.wav", "kick.wav"]);
});

test("mute stops active samples, persists preferences, and cannot override forced silence", () => {
  const { world, advance, sounds, played, paused, store } = audio();
  advance();
  world.tnt--;
  advance();
  sounds.master.setEnabled(false);
  assert.deepEqual(played, ["tnt.wav"]);
  assert.equal(paused.length, 1);
  assert.equal(sounds.master.enabled(), false);
  assert.equal(JSON.parse(store.getItem(AUDIO_KEY)!).muted, true);
  world.tnt--;
  advance();
  assert.equal(played.length, 1);
  sounds.master.setEnabled(true);
  world.tnt--;
  advance();
  assert.deepEqual(played, ["tnt.wav", "tnt.wav"]);
  const locked = audio(true);
  locked.sounds.master.setEnabled(true);
  locked.advance();
  locked.world.tnt--;
  locked.advance();
  assert.equal(locked.sounds.master.enabled(), false);
  assert.equal(locked.store.getItem(AUDIO_KEY), null);
  assert.deepEqual(locked.played, []);
});

test("partners share first place but see individual scores and their own marker", () => {
  const room = started();
  const world = room.world!;
  world.outcome = "cleared";
  world.players[1]!.score = 123;
  const result = resultReport(fuseheadsView(room), "b");
  assert.equal(result.headline, "Underworld cleared!");
  assert.equal(result.context, "Level " + room.round);
  assert.deepEqual(
    result.standings?.rows.map((p) => [p.name, p.you, p.placement, p.values]),
    [
      ["Ada", false, 1, ["0"]],
      ["Bo", true, 1, ["123"]],
    ],
  );
  world.outcome = "lost";
  assert.equal(resultReport(fuseheadsView(room), "a").headline, "Game over");
});
