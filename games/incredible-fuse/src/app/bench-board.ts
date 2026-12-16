import { paintEffects } from "./bench-effects.js";
import {
  PARTS,
  WIDTH,
  HEIGHT,
  getPuzzle,
  partSize,
  conveyorSpeed,
  isBlowing,
  type Body,
  type Machine,
  type Part,
} from "../game/machine.js";
import { socketPosition } from "../game/machine-links.js";
import {
  corners,
  drawLink,
  paintLinks,
  paintQuota,
  paintTarget,
  type BoardOverlay,
  type BoardFrame,
} from "./bench-guides.js";
export type { BoardOverlay, BoardPoint } from "./bench-guides.js";
import { drawPart, type PartDrawing } from "./bench-art.js";
import { beginBoard, type WorkbenchView } from "./bench-canvas.js";
export type { WorkbenchView };

export { WIDTH, HEIGHT };
type Context = CanvasRenderingContext2D;

/** Caller owns the saved board context around the mounted sprite. */
function paintMountedPart(
  c: Context,
  drawing: PartDrawing,
  rotation?: Part["rotation"],
) {
  if (rotation === 1) {
    c.translate(drawing.x, drawing.y);
    c.rotate(Math.PI / 2);
    drawPart(c, {
      ...drawing,
      x: 0,
      y: 0,
      width: drawing.height,
      height: drawing.width,
    });
    return;
  }
  drawPart(c, drawing);
}

/** Select the visible actuator pose from the same powered circuit and shaft as physics. */
export function spritePose(machine: Machine, part: Part, body?: Body) {
  const blowing = isBlowing(machine, part);
  if (part.kind === "belt") {
    const speed = conveyorSpeed(machine, part);
    return {
      blowing,
      active: speed !== 0,
      face: speed === 0 ? part.flip : speed < 0,
      motion: (machine.tick * Math.abs(speed)) / 4,
    };
  }
  const active =
    part.kind === "fan" || part.kind === "bellows"
      ? blowing
      : machine.active.includes(part.id);
  const face =
    body?.vx && (part.kind === "cat" || part.kind === "mouse")
      ? body.vx < 0
      : part.flip;
  return { blowing, active, face, motion: active || body ? machine.tick : 0 };
}

type Puzzle = ReturnType<typeof getPuzzle>;

function paintMachinePart(
  { c, machine, overlay }: BoardFrame,
  part: Part,
  body: Body | undefined,
  target: Pick<Puzzle, "targets" | "objective">,
) {
  const { x, y } = part.kind === "popper" ? part : (body ?? part);
  const { width: w, height: h } = partSize(part);
  const { active, blowing, face, motion } = spritePose(machine, part, body);

  const direction = part.flip ? -1 : 1;
  const drawing: PartDrawing = {
    kind: part.kind,
    x,
    y,
    width: w,
    height: h,
    flip: face,
    tick: motion,
    active,
  };
  paintEffects(c, machine, drawing, blowing, direction);
  c.save();
  c.shadowColor = "#061019bb";
  c.shadowOffsetY = 2;
  c.shadowBlur = 2;
  if (part.kind === "domino" && active) {
    c.translate(x, y + h / 2);
    c.rotate((part.flip ? -1 : 1) * 1.19);
    c.translate(-x, -y - h / 2);
  }
  paintMountedPart(c, drawing, part.rotation);
  c.restore();
  if (part.kind === "popper" && body) {
    const rubber = PARTS.tennis;
    drawPart(c, {
      kind: "tennis",
      x: body.x,
      y: body.y,
      width: rubber.width,
      height: rubber.height,
      flip: false,
      tick: 0,
      active: false,
    });
  }
  paintTarget(c, machine, part, target, drawing);
  if (part.id === overlay.selected) {
    corners(c, x, y, w + 8, h + 8, "#fff09c");
    if (overlay.link && overlay.cursor)
      drawLink(
        c,
        socketPosition(part, overlay.link, body),
        overlay.cursor,
        overlay.link,
      );
  }
}

function paintCursor({ c, parts, overlay }: BoardFrame) {
  if (overlay.cursor) {
    const { x, y } = overlay.cursor;
    const ghost = overlay.ghost;
    if (ghost) {
      const piece =
        overlay.selected === undefined
          ? undefined
          : parts.get(overlay.selected);
      const { width: w, height: h } = piece
        ? partSize(piece)
        : PARTS[ghost.kind];
      c.save();
      c.globalAlpha = 0.53;
      paintMountedPart(
        c,
        {
          kind: ghost.kind,
          x,
          y,
          width: w,
          height: h,
          flip: ghost.flip,
          tick: 0,
          active: false,
        },
        piece?.rotation,
      );
      c.restore();
      corners(c, x, y, w + 8, h + 8, "#85eee5");
    } else {
      c.strokeStyle = "#e7f4de";
      c.lineWidth = 1.3;
      c.beginPath();
      c.moveTo(x - 7, y);
      c.lineTo(x - 2, y);
      c.moveTo(x + 2, y);
      c.lineTo(x + 7, y);
      c.moveTo(x, y - 7);
      c.lineTo(x, y - 2);
      c.moveTo(x, y + 2);
      c.lineTo(x, y + 7);
      c.stroke();
    }
  }
}

/** Repaint a complete authoritative view, including when time goes backwards on a rewind or rollback. */
export function paintMachine(
  canvas: HTMLCanvasElement,
  machine: Machine,
  overlay: BoardOverlay = {},
  view?: WorkbenchView,
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  beginBoard(canvas, c, view);
  const parts = new Map(machine.parts.map((part) => [part.id, part]));
  const bodies = new Map(machine.bodies.map((body) => [body.id, body]));
  const frame = { c, machine, parts, bodies, overlay };
  paintLinks(frame);
  const puzzle = getPuzzle(machine.puzzle);
  const targets = puzzle.targets;
  const objective = puzzle.objective;
  paintQuota(frame, objective);
  const target = { targets, objective };
  for (const part of machine.parts) {
    const body = bodies.get(part.id);
    paintMachinePart(frame, part, body, target);
  }
  paintCursor(frame);
  c.restore();
}
