import type { OffroadTerrainSample } from "../../game/offroad/terrain.js";
import type { Point } from "../../game/sim/track.js";
import type { Track } from "../../game/sim/track.js";
import type { CoursePalette } from "./course-palette.js";

/** Each terraced stadium is lit from the upper left. The plateau, approach and far face
 * deliberately have different values so a crest remains readable without its rail. */
export function floodlitFacet(
  sample: OffroadTerrainSample,
  palette: CoursePalette,
): string {
  const grade = Math.round(3 - (sample.slopeX + 1.6 * sample.slopeY) / 6);
  return (sample.kind === 2 ? palette.water : palette.dirt)[
    Math.min(6, Math.max(0, grade))
  ]!;
}

/** A maintenance deck visible between the bends. Repeating panels, cooling slots and
 * seam fasteners share one tiny material swatch; the driving surface stays quieter. */
export function deckMaterial(
  ctx: CanvasRenderingContext2D,
  palette: CoursePalette,
): CanvasPattern | string {
  const tile = ctx.canvas.ownerDocument.createElement("canvas");
  tile.width = 32;
  tile.height = 20;
  const ink = tile.getContext("2d");
  if (!ink) return palette.deck;
  ink.fillStyle = palette.deck;
  ink.fillRect(0, 0, 32, 20);
  ink.fillStyle = palette.panel;
  ink.fillRect(1, 1, 30, 17);
  ink.fillStyle = palette.trim;
  ink.fillRect(2, 1, 26, 1);
  ink.fillStyle = palette.seam;
  for (let i = 0; i < 4; i++) ink.fillRect(5 + i * 3, 13, 2, 3);
  ink.fillStyle = palette.accent;
  ink.fillRect(27, 4, 1, 1);
  ink.fillRect(27, 15, 1, 1);
  return ctx.createPattern(tile, "repeat") ?? palette.deck;
}

export interface StadiumEdge {
  a: Point;
  b: Point;
  stripe: boolean;
}

/** A rail has a cast shadow, a steel fascia, separate luminous tubes, and short couplers.
 * All strokes follow the existing boundary. In particular, they never bridge a jump. */
export function drawFuseRails(
  ctx: CanvasRenderingContext2D,
  edges: readonly StadiumEdge[],
  palette: CoursePalette,
): void {
  ctx.lineCap = "round";
  function strip(
    offset: number,
    width: number,
    color: (edge: StadiumEdge) => string,
    shorten = 0,
  ) {
    ctx.lineWidth = width;
    for (const edge of edges) {
      const { a, b } = edge;
      ctx.strokeStyle = color(edge);
      ctx.beginPath();
      ctx.moveTo(
        a.x + (b.x - a.x) * shorten,
        a.y + (b.y - a.y) * shorten + offset,
      );
      ctx.lineTo(
        b.x + (a.x - b.x) * shorten,
        b.y + (a.y - b.y) * shorten + offset,
      );
      ctx.stroke();
    }
  }
  strip(0.9, 2.5, () => palette.seam);
  strip(-0.45, 2.1, () => palette.trim);
  strip(-1.25, 1.1, (e) => (e.stripe ? palette.accent : palette.kerb), 0.045);
  strip(-1.55, 0.32, (e) => (e.stripe ? "#b5fff0" : "#fff0c4"), 0.075);
}

/** Material texture is baked once into the course canvas. Its generator never touches race RNG. */
export function finishFuseMaterials(ctx: CanvasRenderingContext2D): void {
  const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  let seed = 0x8511;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grit = (seed >>> 27) - 16;
    const strength = pixels.data[i + 2]! > 83 ? 0.32 : 0.14;
    for (let ch = 0; ch < 3; ch++)
      pixels.data[i + ch] = pixels.data[i + ch]! + grit * strength;
  }
  ctx.putImageData(pixels, 0, 0);
}

/** Skids trace the actual reference line. The clip keeps wheel marks inside the course even
 * where the racing line rounds a tight corner. Grid boxes remain visible under the trucks. */
export function markFuseTrack(
  ctx: CanvasRenderingContext2D,
  footprint: Path2D,
  track: Track,
  sx: number,
  sy: number,
  palette: CoursePalette,
): void {
  ctx.save();
  ctx.clip(footprint);
  // Small aggregate clusters, sediment ripples and ice fissures break up the flat stretches.
  // They are translucent so the underlying takeoff slopes and water crossings stay legible.
  let seed = 0x4f913;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  ctx.lineWidth = 0.28;
  for (let i = 0; i < 2300; i++) {
    const x = random() * 320,
      y = random() * 200,
      size = random();
    ctx.strokeStyle = i % 3 ? palette.dirt[0]! + "46" : palette.dirt[6]! + "82";
    ctx.beginPath();
    ctx.moveTo(x, y);
    switch (palette.surface) {
      case "sand":
        ctx.quadraticCurveTo(x + 1.1, y - 0.65, x + 2.2 + size, y - 0.35);
        break;
      case "ice":
        ctx.lineTo(x + 1.1, y - 0.5);
        ctx.lineTo(x + 2.3 + size, y - 0.35);
        break;
      case "stone":
        ctx.lineTo(x + 0.5, y - size * 0.65);
        ctx.lineTo(x + 1.2, y);
        break;
      case "clay":
        ctx.lineTo(x + 0.35 + 0.8 * size, y - 0.15);
    }
    ctx.stroke();
  }
  const waypoints = track.waypoints.map((p) => ({ x: p.x * sx, y: p.y * sy }));
  const tireBand = (offset: number, width: number, color: string) => {
    ctx.save();
    ctx.translate(0, offset);
    ctx.beginPath();
    for (let i = 0; i < waypoints.length; i++) {
      const previous =
        waypoints[(i + waypoints.length - 1) % waypoints.length]!;
      const curr = waypoints[i]!,
        next = waypoints[(i + 1) % waypoints.length]!;
      if (i === 0)
        ctx.moveTo((previous.x + curr.x) / 2, (previous.y + curr.y) / 2);
      ctx.quadraticCurveTo(
        curr.x,
        curr.y,
        (curr.x + next.x) / 2,
        (curr.y + next.y) / 2,
      );
    }
    ctx.closePath();
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  };
  tireBand(0.65, 4.2, "#19213720");
  tireBand(1.7, 0.55, "#141b302c");
  tireBand(-0.75, 0.65, "#141b302c");
  for (const [i, spawn] of track.spawns.entries()) {
    ctx.save();
    ctx.translate(spawn.x * sx, spawn.y * sy);
    ctx.rotate(spawn.heading);
    ctx.strokeStyle = "#e4e4c489";
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-4, -3.1);
    ctx.lineTo(3.9, -3.1);
    ctx.lineTo(3.9, 3.1);
    ctx.lineTo(-4, 3.1);
    ctx.stroke();
    // The last slot is Fuse's fifth-seat extension.
    ctx.fillStyle = "#f8ecb0";
    ctx.fillRect(-4, 3.4, 1 + i * 0.3, 0.38);
    ctx.restore();
  }
  ctx.restore();
}

const GROUND_WIDTH = 320,
  GROUND_HEIGHT = 200;
type Rect = readonly [x: number, y: number, width: number, height: number];
function seatingPlan(ctx: CanvasRenderingContext2D, footprint: Path2D) {
  const mask = ctx.canvas.ownerDocument.createElement("canvas");
  mask.width = GROUND_WIDTH;
  mask.height = GROUND_HEIGHT;
  const ink = mask.getContext("2d");
  if (!ink) return undefined;
  ink.fill(footprint);
  ink.lineWidth = 3;
  ink.stroke(footprint);
  const data = ink.getImageData(0, 0, GROUND_WIDTH, GROUND_HEIGHT).data;
  const occupied = new Uint8Array(GROUND_WIDTH * GROUND_HEIGHT);
  for (let i = 0; i < occupied.length; i++) occupied[i] = data[i * 4 + 3]!;
  return (pixel: Rect) => reserve(occupied, pixel);
}
function reserve(occupied: Uint8Array, [x, y, w, h]: Rect): boolean {
  if (x < 0 || y < 0 || x + w > GROUND_WIDTH || y + h > GROUND_HEIGHT)
    return false;
  for (let r = y; r < y + h; r++)
    for (let c = x; c < x + w; c++)
      if (occupied[r * GROUND_WIDTH + c]) return false;
  for (let r = y; r < y + h; r++)
    occupied.fill(1, r * GROUND_WIDTH + x, r * GROUND_WIDTH + x + w);
  return true;
}
function stadiumPainter(ctx: CanvasRenderingContext2D, palette: CoursePalette) {
  const rect = ([x, y, w, h]: Rect, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  function grandstand([x, y]: readonly [number, number]) {
    rect([x + 1, y + 1, 21, 7], palette.seam);
    for (let row = 0; row < 3; row++) {
      rect([x, y + row * 2.1, 21, 1.75], palette.trim);
      rect([x, y + row * 2.1 + 1.4, 21, 0.5], "#111b2a");
      for (let seat = 0; seat < 12; seat++) {
        const colors = [
          palette.accent,
          "#ff567f",
          "#ffc337",
          "#61d6ff",
          palette.kerb,
        ];
        const hash = (seat * 7 + row * 23 + x + y + seat * row) % 17;
        if (hash % 6 === 0) continue;
        rect(
          [x + 0.7 + seat * 1.65, y + 0.2 + row * 2.1, 0.95, 1.3],
          colors[hash % colors.length]!,
        );
        rect(
          [x + 0.85 + seat * 1.65, y + row * 2.1 - 0.1, 0.63, 0.52],
          hash % 3 ? "#ffcb9d" : "#be815c",
        );
      }
    }
    rect([x, y + 6.3, 21, 0.75], "#0b1828");
    rect([x + 0.5, y + 6.3, 20, 0.35], palette.accent);
  }
  return { rect, grandstand };
}
/** Seat banks and trackside equipment occupy *whole* infield plots. Testing their footprint
 * against the projected race mask keeps fixtures off the dirt on every course and direction. */
export function furnishStadium(
  ctx: CanvasRenderingContext2D,
  footprint: Path2D,
  palette: CoursePalette,
): void {
  const plot = seatingPlan(ctx, footprint);
  if (!plot) return;
  const { rect, grandstand } = stadiumPainter(ctx, palette);
  layoutGalleries(plot, grandstand);
  for (let y = 11; y < 188; y += 13)
    for (let x = 9; x < 312; x += 18) {
      if (!plot([x, y, 12, 8])) continue;
      rect([x + 1, y + 3, 10, 4], "#0e1826");
      rect([x + 1, y + 2, 9, 3.8], palette.trim);
      rect([x + 2, y + 1, 7, 1.8], palette.kerb);
      for (let vent = 0; vent < 4; vent++)
        rect([x + 2 + vent * 1.7, y + 2.5, 0.7, 2], "#172437");
      rect([x + 1.5, y + 5.5, 2.5, 0.5], "#efaa63");
      rect([x + 6, y + 5.5, 2.5, 0.5], "#54c8bc");
    }
}

function layoutGalleries(
  plot: (box: Rect) => boolean,
  grandstand: ReturnType<typeof stadiumPainter>["grandstand"],
): void {
  // Stadium galleries form continuous rows around the outside, with access corridors
  // through the ends. Blocks inside hairpins face the cars from a lower terrace.
  for (let y = 2; y < 196; y += 10)
    for (let x = 2; x < 310; x += 24) {
      const outer = y < 22 || y > 174;
      if ((outer || (y + 2 * x) % 5 === 0) && plot([x, y, 23, 9]))
        grandstand([x + 1, y + 1]);
    }
}
