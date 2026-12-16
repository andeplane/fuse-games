import assert from "node:assert/strict";
import type { Page } from "playwright";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";

/**
 * Use the public Web Audio backend in an isolated, output-muted Chrome tab.
 * The game's own ?mute choice stays intact. The backend exposes counters for
 * verifying scheduling and release without recording or listening to the sound.
 */
export async function checkAudioGraph(page: Page, url: string) {
  const finish = await startGameCoverage(page, { gameId: "fuse-front" });
  await page.goto(url);
  const graph = await page.evaluateHandle(async (root) => {
    const {
      WebAudioBackend,
    }: typeof import("../src/app/audio/web-backend.js") = await import(
      root + "web-backend.ts"
    );
    const { SOUNDS }: typeof import("../src/app/audio/sounds.js") =
      await import(root + "sounds.ts");
    const backend = new WebAudioBackend();
    window.addEventListener("pointerdown", () => backend.unlock(), {
      once: true,
    });
    return { backend, sounds: SOUNDS };
  }, new URL("src/app/audio/", page.url()).href);
  const cold = await graph.evaluate(({ backend, sounds }) => {
    backend.play(sounds.click, 1, 0);
    return backend.stats;
  });
  assert.deepEqual(cold, { contexts: 0, voices: 0, live: 0 });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(({ backend }) => backend.ready(), graph);
  const invalid = await graph.evaluate(({ backend, sounds }) => {
    backend.unlock();
    backend.play(sounds.click, NaN, 0);
    backend.play(sounds.click, 1, Infinity);
    return backend.stats;
  });
  assert.deepEqual(invalid, { contexts: 1, voices: 0, live: 0 });
  const { active, expected } = await graph.evaluate(({ backend, sounds }) => {
    const { repair, gold } = sounds;
    backend.play(repair, 0.25, -0.5);
    backend.duck(0.12);
    backend.duck(0.03);
    backend.schedule(gold.voices[0]!, backend.time()! + 0.02);
    backend.fade(false);
    backend.fade(true);
    return { active: backend.stats, expected: repair.voices.length + 1 };
  });
  assert.deepEqual(active, { contexts: 1, voices: expected, live: expected });
  await page.waitForFunction(({ backend }) => backend.stats.live === 0, graph);
  await graph.evaluate(({ backend }) => backend.hide(true));
  await page.waitForFunction(({ backend }) => !backend.ready(), graph);
  await graph.evaluate(({ backend }) => backend.hide(false));
  await page.waitForFunction(({ backend }) => backend.ready(), graph);
  assert.deepEqual(await graph.evaluate(({ backend }) => backend.stats), {
    contexts: 1,
    voices: expected,
    live: 0,
  });
  await graph.dispose();
  await finish();
}
