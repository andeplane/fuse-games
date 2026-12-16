import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import type { World } from "../games/fuse-craft/src/engine/index.js";
import { loadCraftReplay, verifyCraftReplay } from "./lib/fuse-craft-replay.js";

// Diagnostic replay rendering, not a substitute for ordinary UI playtesting.
const file = process.argv[2];
if (!file) throw new Error("Pass a tournament .replay.json file");
const recording = loadCraftReplay(file);
const frames: World[] = [];
const samples = new Set([
  Math.floor(recording.ticks / 3),
  Math.floor((recording.ticks * 2) / 3),
  recording.ticks,
]);
verifyCraftReplay(recording, (world) => {
  if (samples.has(world.tick)) frames.push(world);
});
const out = process.argv[3] ?? "/tmp/fuse-craft-replay";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  await page.goto(
    process.env.FUSE_CRAFT_URL ??
      "http://127.0.0.1:5174/games/fuse-craft/?mute",
  );
  for (const [index, frame] of frames.entries()) {
    await page.evaluate(async (world) => {
      const root = "/games/fuse-craft/src/render/";
      const renderer = (await import(
        root + "board.ts"
      )) as typeof import("../games/fuse-craft/src/render/board.js");
      const art = (await import(root + "sprites.ts")) as {
        spriteUrls: Readonly<Record<string, string>>;
      };
      document.body.replaceChildren();
      const title = document.createElement("p");
      title.textContent = `AI command replay · ${world.map.id} · ${(world.tick / 20).toFixed(0)}s · ${world.finished ? (world.winnerId ?? "Draw") : "In progress"}`;
      title.style.cssText = "padding:12px;color:white;font:14px monospace";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.id = "nd-board";
      svg.style.cssText = "width:1280px;height:740px;display:block";
      document.body.append(title, svg);
      renderer.renderBoard(svg, world, {
        selected: null,
        debug: false,
        reducedMotion: true,
        now: 0,
        sprites: art.spriteUrls,
      });
      svg.setAttribute("viewBox", "220 175 1060 610");
      // Match the production camera's backdrop sizing after changing viewBox.
      const backdrop = svg.querySelector(".terrain-backdrop")!;
      for (const [key, value] of Object.entries({
        x: 220,
        y: 175,
        width: 1060,
        height: 610,
      }))
        backdrop.setAttribute(key, String(value));
      await Promise.all(
        Array.from(svg.querySelectorAll("image")).map(
          (node) =>
            new Promise<void>((resolve) => {
              const image = new Image();
              image.onload = () => resolve();
              image.onerror = () => resolve();
              image.src = node.getAttribute("href")!;
            }),
        ),
      );
    }, frame);
    await page.screenshot({ path: `${out}/frame-${index + 1}.png` });
  }
  console.log(
    `Replayed ${recording.ticks} ticks with hash ${recording.hash}; captured ${frames.length} production-renderer frames in ${out}`,
  );
} finally {
  await browser.close();
}
