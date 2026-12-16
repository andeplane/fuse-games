import { createChopperVisuals } from "./chopper-visuals.js";
import { createSceneEffects } from "./scene-effects.js";
import type { WorldView } from "../engine/view.js";
import { EXIT_X, VIEW_H, VIEW_W } from "../engine/view-kit.js";
import { createBackdrop, drawCave } from "./backdrop.js";
import { roundRect, type MakeSurface, type Paint } from "./sprites.js";
import { createSceneObjects, drawPlatforms } from "./scene-objects.js";
import { drawShots, drawRocks } from "./scene-hazards.js";
import { crushWall, danger } from "./crush-wall.js";

export { effectKey } from "./scene-effects.js";
export { hexA } from "./palette.js";

/**
 * Draws one frame of a round onto a 960×540 logical canvas. Everything here is cosmetic: particles, trails,
 * wrecks and shake live in this closure and are rebuilt from the frames; nothing feeds back into the simulation.
 * Effects are spawned once per effect id, so a rollback that replays one does not draw it twice.
 */
export interface SceneInput {
  gutterX?: number;
  gutterY?: number;
  world: WorldView;
  /** This device's chopper id, if it flies one. */
  me: string;
  /** What to write over each chopper, by id. */
  labels: ReadonlyMap<string, string>;
  avatars?: ReadonlyMap<string, string>;
  /** Wall time in milliseconds, for animation. */
  now: number;
  reducedMotion?: boolean;
}

export function createScene(
  g: Paint,
  make: MakeSurface,
  random: () => number = () => Math.random(),
) {
  const backdrop = createBackdrop(make);

  const { drawSaws, drawPickups, drawDrones } = createSceneObjects(make);
  const effects = createSceneEffects(random);

  const drawCrush = crushWall(effects, random);
  const choppers = createChopperVisuals(g, make, random, effects.add);
  let seed = -1,
    last = 0,
    trailClock = 0,
    emberClock = 0;

  function draw(input: SceneInput): void {
    const { world, now } = input,
      time = now / 1000,
      dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (world.seed !== seed) {
      seed = world.seed;
      choppers.resetTrails();
      effects.reset(world);
    }
    effects.spawn(world, input.me);
    effects.tick(dt);
    const camX = world.camX;
    const gutterX = input.gutterX ?? 0,
      gutterY = input.gutterY ?? 0;
    // The extension stays covered even when the scene's visual shake displaces it.
    if (gutterX || gutterY) {
      g.fillStyle = "#070a20";
      g.fillRect(
        -gutterX,
        -gutterY,
        VIEW_W + 2 * gutterX,
        VIEW_H + 2 * gutterY,
      );
    }
    g.save();
    const board = gutterX || gutterY ? g.getTransform() : undefined;
    effects.applyShake(g, input.reducedMotion);
    backdrop.draw(g, camX, time, gutterX, gutterY);
    drawCave(g, world.seed, camX, gutterX, gutterY);
    // An expanded phone view reveals scenery, while hazards and aircraft use the same camera field on all devices.
    if (board) {
      g.save();
      const shaken = g.getTransform();
      g.setTransform(board);
      g.beginPath();
      g.rect(0, 0, VIEW_W, VIEW_H);
      g.clip();
      g.setTransform(shaken);
    }
    drawExit(g, camX, time);
    drawPlatforms(g, world, time);
    drawSaws(g, world, time);
    drawPickups(g, world, time);
    trailClock += dt;
    const sample = trailClock >= 1 / 24;
    if (sample) trailClock = 0;
    for (const chopper of world.choppers)
      choppers.draw(world, chopper, input, time, sample);
    drawDrones(g, world, time);
    drawShots(g, world);
    drawRocks(g, world, time);
    effects.draw(g, camX);
    emberClock += dt;
    drawCrush(g, world, time, emberClock > 0.03);
    if (board) g.restore();
    if (emberClock > 0.03) emberClock = 0;
    g.restore();
    danger(g, world, input.me, time);
  }

  return {
    draw,
    setPilotAtlas: choppers.setPilotAtlas,
  };
}

function drawExit(g: Paint, camX: number, time: number): void {
  const x = EXIT_X - camX;
  if (x > VIEW_W + 220 || x < -200) return;
  // The finish curtain.
  g.save();
  g.globalCompositeOperation = "lighter";
  const beam = g.createLinearGradient(x - 26, 0, x + 26, 0);
  beam.addColorStop(0, "rgba(40,200,255,0)");
  beam.addColorStop(
    0.5,
    `rgba(90,220,255,${0.45 + 0.15 * Math.sin(time * 6)})`,
  );
  beam.addColorStop(1, "rgba(40,200,255,0)");
  g.fillStyle = beam;
  g.fillRect(x - 26, 0, 52, VIEW_H);
  g.strokeStyle = "rgba(200,245,255,0.7)";
  g.lineWidth = 1;
  for (let y = (time * 90) % 24; y < VIEW_H; y += 24) {
    g.beginPath();
    g.moveTo(x - 10, y);
    g.lineTo(x + 10, y);
    g.stroke();
  }
  g.restore();
  // Beyond the gate: open daylight blue.
  const out = g.createLinearGradient(x, 0, x + 260, 0);
  out.addColorStop(0, "rgba(60,160,255,0.15)");
  out.addColorStop(1, "rgba(120,210,255,0.3)");
  g.fillStyle = out;
  g.fillRect(x, 0, 400, VIEW_H);
  // The sign, as in the concept: EXIT with running chevrons, on a steel mast.
  const sx = x + 22,
    sy = 360;
  g.fillStyle = "#16204d";
  g.fillRect(sx + 60, sy + 70, 10, VIEW_H - sy);
  g.save();
  g.shadowColor = "#34c8ff";
  g.shadowBlur = 18;
  g.fillStyle = "rgba(6,20,52,0.9)";
  g.strokeStyle = "#5fd8ff";
  g.lineWidth = 3;
  roundRect(g, sx, sy, 130, 72, 8);
  g.fill();
  g.stroke();
  g.fillStyle = "#9ff0ff";
  g.font = "bold italic 30px 'Arial Black', Impact, sans-serif";
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText("EXIT", sx + 12, sy + 37);
  g.restore();
  for (let k = 0; k < 3; k++) {
    const alpha =
      0.3 + 0.7 * Math.max(0, Math.sin((time * 3 - k * 0.35) * Math.PI));
    g.strokeStyle = `rgba(120,230,255,${alpha})`;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(sx + 92 + k * 11, sy + 24);
    g.lineTo(sx + 102 + k * 11, sy + 36);
    g.lineTo(sx + 92 + k * 11, sy + 48);
    g.stroke();
  }
}

export { VIEW_W, VIEW_H };
