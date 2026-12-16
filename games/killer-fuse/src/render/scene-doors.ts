import type { GateView } from "../engine/view.js";
import { gateDoor } from "./animation.js";
import { type Ctx, type Sprites } from "./textures.js";
import { type SceneFrame } from "./scene-frame.js";

/** A gate's doors spring open over this long when the Warrior is out, in seconds. */
export const DOOR = { open: 0.4 } as const;

interface Doorway {
  x: number;
  top: number;
  half: number;
  tall: number;
  ramp: readonly string[];
  door: ReturnType<typeof gateDoor>;
}

function offer(
  ctx: Ctx,
  now: number,
  { x, top, half, tall, ramp, door }: Doorway,
): void {
  // Offered: light between the pillars and a bright frame round the doorway, breathing faster as the gate
  // is about to take the berry.
  const beat = 0.5 + 0.5 * Math.sin(now * (14 + 10 * door.offer));
  ctx.fillStyle = ramp[3] ?? "#fff";
  ctx.globalAlpha = 0.1 + 0.18 * beat;
  ctx.fillRect(x - half, top, half * 2 + 1, tall);
  ctx.globalAlpha = 0.35 + 0.6 * beat * (0.4 + 0.6 * door.offer);
  ctx.fillRect(x - half, top - 1, half * 2 + 1, 1);
  ctx.fillRect(x - half - 1, top, 1, tall);
  ctx.fillRect(x + half + 1, top, 1, tall);
  ctx.globalAlpha = 1;
}
function drawLeaves(
  ctx: Ctx,
  { x: centre, top, half, tall, ramp }: Doorway,
  closed: number,
  tinted: boolean,
): void {
  const leaf = Math.round(half * Math.min(1, closed));
  for (const side of [-1, 1] as const) {
    const x = side < 0 ? centre - half : centre + half - leaf + 1;
    // Dark steel whoever holds the gate, so the Worker's colour behind it does not read as an open door.
    ctx.fillStyle = "#1b1d44";
    ctx.fillRect(x, top, leaf, tall);
    // The leading edge of each leaf in the gate's colour.
    ctx.fillStyle = tinted ? (ramp[2] ?? "#d8e6ff") : "#d8e6ff";
    ctx.fillRect(side < 0 ? x + leaf - 1 : x, top, 1, tall);
  }
}
function cocoon(
  ctx: Ctx,
  now: number,
  { x, top, half, tall, ramp, door }: Doorway,
): void {
  // Shut: the cocoon's ribs, and the light climbing its seam.
  ctx.fillStyle = ramp[2] ?? "#888";
  for (let row = top + 2; row < top + tall - 1; row += 3) {
    ctx.fillRect(x - half + 1, row, half - 2, 1);
    ctx.fillRect(x + 2, row, half - 2, 1);
  }
  const lit = Math.round(tall * door.lock);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, top + tall - lit, 1, lit);
  // About to open: the whole cocoon flickers white.
  if (door.lock > 0.85 && Math.floor(now * 20) % 2 === 0) {
    ctx.globalAlpha = 0.45;
    ctx.fillRect(x - half, top, half * 2 + 1, tall);
    ctx.globalAlpha = 1;
  }
}
/**
 * A gate's doors. While the gate is offered the berry the doorway only glows, softly pulsing: the Worker may still
 * walk out. When the gate takes it the doors slam shut into a cocoon for the two seconds it holds the Worker, a
 * line of light climbing the seam as the time runs, and they spring open when the Warrior is out.
 */
export function drawDoors(ctx: Ctx, frame: SceneFrame, sprites: Sprites): void {
  const { sizes } = sprites;
  const worker = sprites.def("worker-cyan");
  const box = sprites.box("worker-cyan");
  if (!worker) return;
  // The doorway is a Worker and a pixel each side wide, and as tall as one.
  const half = Math.ceil(
    ((box ? box.right - box.left + 1 : worker.frameWidth) + 2) / 2,
  );
  const tall = sizes.worker + 1;
  frame.view.gates.forEach((gate, index) =>
    drawDoor(ctx, frame, sprites, { gate, index, half, tall }),
  );
}
function drawDoor(
  ctx: Ctx,
  frame: SceneFrame,
  sprites: Sprites,
  {
    gate,
    index,
    half,
    tall,
  }: { gate: GateView; index: number; half: number; tall: number },
): void {
  const user = frame.view.units[gate.user];
  const door = gateDoor(gate.progress, frame.view.rules);
  const ramp = sprites.ramp(user ? user.team : gate.owner < 0 ? 0 : gate.owner);
  const top = gate.y - sprites.sizes.worker - 1;

  const opening = { x: gate.x, top, half, tall, ramp, door };
  if (user && door.closed <= 0) return offer(ctx, frame.now, opening);
  const closed = user
    ? door.closed
    : 1 - (frame.now - (frame.gateOpened[index] ?? -9)) / DOOR.open;
  if (closed <= 0) return;
  const tinted = user !== undefined || gate.owner >= 0;

  drawLeaves(ctx, opening, closed, tinted);
  if (!user || door.closed < 1) return;
  cocoon(ctx, frame.now, opening);
}
