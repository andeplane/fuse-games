/**
 * One player's board: a twilight garden on a canvas with the frogs of the board on screen, and the playfield's input.
 * Drawing is presentation only. Input is one `pointerdown` listener: each press taps at most one frog, hit-tested
 * against the layout that is on screen at that moment, and names the board index that layout belongs to.
 */
import { hitFrog, layoutBoard, type BoardLayout } from "./layout.js";

export interface BoardViewDeps {
  reducedMotion: () => boolean;
  now: () => number;
  devicePixelRatio?: () => number;
}

export interface BoardState {
  board: number;
  count: number;
  bits: number;
  shape: number;
  layoutSeed: number;
  interactive: boolean;
  /** A compact non-interactive thumbnail (opponents, the TV). */
  small?: boolean;
}

export interface BoardView {
  element: HTMLDivElement;
  render(state: BoardState): void;
  onTap(cb: (board: number, frog: number) => void): void;
  resize(): void;
  destroy(): void;
}

const PULSE_MS = 200;
const FADE_MS = 120;

interface FrogColours {
  body: string;
  shade: string;
  mark: string;
}
/** Amber wears a round dot on its back, cyan a stripe, so the two read apart without hue. */
const AMBER: FrogColours = {
  body: "#ffb22e",
  shade: "#b86400",
  mark: "#4a2100",
};
const CYAN: FrogColours = {
  body: "#3ce9ff",
  shade: "#0a86a8",
  mark: "#04314a",
};

interface Decor {
  kind: "light" | "reed";
  x: number;
  y: number;
  size: number;
  lean: number;
}

/** Small deterministic generator for decoration placement (never gameplay). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lights and reeds along the edges of the box, dropped wherever they would come near a frog. */
export function decorFor(
  layout: BoardLayout,
  width: number,
  height: number,
  small: boolean,
): Decor[] {
  const next = random(Math.round(width) * 31 + Math.round(height));
  const decor: Decor[] = [];
  const edge = Math.min(width, height);
  const reeds = small ? 4 : 9;
  for (let i = 0; i < reeds; i += 1) {
    const left = i % 2 === 0;
    const x = left ? next() * width * 0.16 : width - next() * width * 0.16;
    decor.push({
      kind: "reed",
      x,
      y: height,
      size: edge * (0.12 + next() * 0.14),
      lean: (next() - 0.5) * 0.5,
    });
  }
  const lights = small ? 4 : 14;
  for (let i = 0; i < lights; i += 1) {
    const side = Math.floor(next() * 4);
    const along = next();
    const inset = next() * edge * 0.08 + 4;
    const x = side === 0 ? inset : side === 1 ? width - inset : along * width;
    const y = side === 2 ? inset : side === 3 ? height - inset : along * height;
    decor.push({ kind: "light", x, y, size: 1.2 + next() * 2.2, lean: next() });
  }
  return decor.filter((item) =>
    layout.frogs.every((frog) => {
      const clearance =
        frog.r * 1.6 + 10 + (item.kind === "reed" ? item.size * 0.3 : 0);
      const tipY = item.kind === "reed" ? item.y - item.size : item.y;
      const nearest = Math.min(
        Math.hypot(frog.x - item.x, frog.y - item.y),
        Math.hypot(frog.x - item.x, frog.y - tipY),
      );
      return nearest > clearance;
    }),
  );
}

/** A frog seen from above, facing up, in a circle of radius 1: legs, body, head, eyes and the colour's mark. */
function drawFrog(
  ctx: CanvasRenderingContext2D,
  colours: FrogColours,
  stripe: boolean,
  glow: number,
): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = colours.shade;
  ctx.fillStyle = colours.shade;
  ctx.lineWidth = 0.13;
  for (const side of [-1, 1]) {
    // Back leg: hip, knee out wide, foot tucked back.
    ctx.beginPath();
    ctx.moveTo(side * 0.28, 0.32);
    ctx.lineTo(side * 0.7, 0.2);
    ctx.lineTo(side * 0.56, 0.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(side * 0.58, 0.66, 0.1, 0, Math.PI * 2);
    ctx.fill();
    // Front leg.
    ctx.beginPath();
    ctx.moveTo(side * 0.24, -0.2);
    ctx.lineTo(side * 0.55, -0.3);
    ctx.lineTo(side * 0.6, -0.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(side * 0.6, -0.64, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = colours.body;
  ctx.shadowBlur = glow;
  ctx.fillStyle = colours.body;
  ctx.beginPath();
  ctx.ellipse(0, 0.08, 0.42, 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -0.36, 0.35, 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = colours.mark;
  if (stripe) {
    ctx.beginPath();
    ctx.roundRect(-0.075, -0.52, 0.15, 1.08, 0.075);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0.14, 0.19, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#f4fbff";
    ctx.beginPath();
    ctx.arc(side * 0.24, -0.5, 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#06102a";
    ctx.beginPath();
    ctx.arc(side * 0.25, -0.53, 0.065, 0, Math.PI * 2);
    ctx.fill();
  }
}

function sameState(a: BoardState | undefined, b: BoardState): boolean {
  return (
    a !== undefined &&
    a.board === b.board &&
    a.count === b.count &&
    a.bits === b.bits &&
    a.shape === b.shape &&
    a.layoutSeed === b.layoutSeed &&
    a.interactive === b.interactive &&
    Boolean(a.small) === Boolean(b.small)
  );
}

function drawDecor(ctx: CanvasRenderingContext2D, decor: Decor[]) {
  for (const item of decor) {
    if (item.kind === "reed") {
      ctx.strokeStyle = "rgba(60, 150, 120, 0.35)";
      ctx.lineWidth = Math.max(1.5, item.size * 0.04);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(item.x, item.y);
      ctx.quadraticCurveTo(
        item.x,
        item.y - item.size * 0.6,
        item.x + item.lean * item.size * 0.5,
        item.y - item.size,
      );
      ctx.stroke();
    } else {
      ctx.fillStyle = `rgba(255, 236, 150, ${0.18 + item.lean * 0.3})`;
      ctx.beginPath();
      ctx.arc(item.x, item.y, item.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawWater(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = ctx.createRadialGradient(
    width / 2,
    height * 0.45,
    0,
    width / 2,
    height * 0.45,
    Math.hypot(width, height) / 2,
  );
  sky.addColorStop(0, "#0d1d47");
  sky.addColorStop(1, "#050c22");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
}

function layoutCache() {
  let layout: BoardLayout | undefined;
  let layoutKey = "";
  let decor: Decor[] = [];

  function currentLayout(
    shown: BoardState | undefined,
    width: number,
    height: number,
  ) {
    if (!shown || width <= 0 || height <= 0) return undefined;
    const key = `${shown.count}|${shown.shape}|${shown.layoutSeed}|${width}|${height}|${shown.small ? 1 : 0}`;
    if (key !== layoutKey || !layout) {
      layoutKey = key;
      layout = layoutBoard({
        count: shown.count,
        shape: shown.shape,
        layoutSeed: shown.layoutSeed,
        width,
        height,
        compact: Boolean(shown.small),
      });
      decor = decorFor(layout, width, height, Boolean(shown.small));
    }
    return layout;
  }
  return {
    currentLayout,
    get decor() {
      return decor;
    },
  };
}

interface BoardEvents {
  framePoint: (e: PointerEvent) => { x: number; y: number };
  currentLayout: () => BoardLayout | undefined;
  readonly shown: BoardState | undefined;
  pulses: Map<number, number>;
  schedule: () => void;
  taps: ((board: number, frog: number) => void)[];
}
function bindEvents(
  canvas: HTMLCanvasElement,
  deps: BoardViewDeps,
  events: BoardEvents,
) {
  const { framePoint, currentLayout, pulses, taps, schedule } = events;
  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const state = events.shown;
    const current = currentLayout();
    if (!state || !current || !state.interactive || state.small) return;
    const { x, y } = framePoint(event);
    const frog = hitFrog(current, x, y);
    if (frog < 0) return;
    if (!deps.reducedMotion()) {
      pulses.set(frog, deps.now());
      schedule();
    }
    for (const cb of taps) cb(state.board, frog);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const current = currentLayout();
    let over = false;
    if (current && events.shown?.interactive && !events.shown.small) {
      const { x, y } = framePoint(event);
      over = hitFrog(current, x, y) >= 0;
    }
    canvas.style.cursor = over ? "pointer" : "";
  };
  const onPointerLeave = () => {
    canvas.style.cursor = "";
  };
  const prevent = (event: Event) => event.preventDefault();
  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length > 1) event.preventDefault();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("gesturestart", prevent);
  canvas.addEventListener("contextmenu", prevent);
  canvas.addEventListener("touchstart", onTouchStart, { passive: false });

  return () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("gesturestart", prevent);
    canvas.removeEventListener("contextmenu", prevent);
    canvas.removeEventListener("touchstart", onTouchStart);
  };
}

class BoardPainter {
  constructor(
    private readonly deps: BoardViewDeps,
    private readonly element: HTMLDivElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D | null,
  ) {}
  shown: BoardState | undefined;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private readonly cache = layoutCache();
  /** Frog index -> press time, for the current board only. */
  readonly pulses = new Map<number, number>();
  private fadeFrom = -Infinity;
  private frame = 0;
  readonly taps: ((board: number, frog: number) => void)[] = [];

  private ratio = () =>
    Math.min(
      3,
      Math.max(
        1,
        this.deps.devicePixelRatio?.() ?? globalThis.devicePixelRatio ?? 1,
      ),
    );

  readonly currentLayout = () =>
    this.cache.currentLayout(this.shown, this.width, this.height);
  measure(): boolean {
    const nextWidth = Math.round(this.element.clientWidth);
    const nextHeight = Math.round(this.element.clientHeight);
    const nextDpr = this.ratio();
    if (
      nextWidth === this.width &&
      nextHeight === this.height &&
      nextDpr === this.dpr
    )
      return false;
    this.width = nextWidth;
    this.height = nextHeight;
    this.dpr = nextDpr;
    this.canvas.width = Math.max(1, Math.round(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * this.dpr));
    return true;
  }

  private animating(now: number): boolean {
    if (this.deps.reducedMotion()) return false;
    if (now - this.fadeFrom < FADE_MS) return true;
    for (const at of this.pulses.values()) if (now - at < PULSE_MS) return true;
    return false;
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx || this.width <= 0 || this.height <= 0) return;
    const now = this.deps.now();
    const reduced = this.deps.reducedMotion();
    drawWater(ctx, this.width, this.height, this.dpr);
    const current = this.currentLayout();
    if (!this.shown || !current) return;
    drawDecor(ctx, this.cache.decor);
    const fade = reduced
      ? 1
      : Math.min(1, Math.max(0, (now - this.fadeFrom) / FADE_MS));
    ctx.globalAlpha = 0.35 + 0.65 * fade;
    const turn = random(this.shown.layoutSeed ^ 0x51f15e);
    current.frogs.forEach((frog, i) => {
      const cyan = ((this.shown!.bits >>> i) & 1) === 1;
      const pressed = this.pulses.get(i);
      const t =
        pressed === undefined || reduced ? 1 : (now - pressed) / PULSE_MS;
      const pulse = t < 1 ? 1 + 0.06 * Math.sin(Math.PI * t) : 1;
      const r = frog.r * pulse;
      ctx.save();
      ctx.translate(frog.x, frog.y);
      ctx.rotate((turn() - 0.5) * 0.7);
      ctx.scale(r, r);
      // shadowBlur is in device pixels and ignores the transform: a tight glow, about a quarter of the radius.
      drawFrog(
        ctx,
        cyan ? CYAN : AMBER,
        cyan,
        this.shown!.small ? 0 : frog.r * 0.28 * this.dpr,
      );
      ctx.restore();
    });
    ctx.globalAlpha = 1;
  }

  private tick = () => {
    this.frame = 0;
    this.draw();
    if (this.animating(this.deps.now())) this.schedule();
  };

  readonly schedule = () => {
    if (this.frame === 0 && typeof requestAnimationFrame === "function")
      this.frame = requestAnimationFrame(this.tick);
  };

  redraw(): void {
    this.draw();
    if (this.animating(this.deps.now())) this.schedule();
  }

  framePoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? this.width / rect.width : 1;
    const sy = rect.height > 0 ? this.height / rect.height : 1;
    return {
      x: (event.clientX - rect.left) * sx,
      y: (event.clientY - rect.top) * sy,
    };
  }

  render(state: BoardState) {
    if (sameState(this.shown, state)) return;
    const first = this.shown === undefined;
    if (
      first ||
      this.shown!.board !== state.board ||
      this.shown!.layoutSeed !== state.layoutSeed
    ) {
      this.pulses.clear();
      this.fadeFrom =
        first || this.deps.reducedMotion() ? -Infinity : this.deps.now();
    }
    this.shown = { ...state };
    if (!state.interactive || state.small) this.canvas.style.cursor = "";
    if (this.width === 0 || this.height === 0) this.measure();
    this.redraw();
  }
  stop() {
    if (this.frame !== 0 && typeof cancelAnimationFrame === "function")
      cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
}

export function createBoardView(deps: BoardViewDeps): BoardView {
  const element = document.createElement("div");
  element.className = "ffr-board";
  const canvas = document.createElement("canvas");
  canvas.className = "ffr-board-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    "Frogs glowing amber (dot) or cyan (stripe); tap one to flip its colour",
  );
  element.append(canvas);
  const ctx = canvas.getContext("2d");

  const painter = new BoardPainter(deps, element, canvas, ctx);
  const unbind = bindEvents(canvas, deps, {
    framePoint: (event) => painter.framePoint(event),
    currentLayout: painter.currentLayout,
    get shown() {
      return painter.shown;
    },
    pulses: painter.pulses,
    taps: painter.taps,
    schedule: painter.schedule,
  });
  const observer =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          if (painter.measure()) painter.redraw();
        })
      : undefined;
  observer?.observe(element);

  return {
    element,

    render: (state) => painter.render(state),
    onTap(cb) {
      painter.taps.push(cb);
    },
    resize() {
      painter.measure();
      painter.redraw();
    },
    destroy() {
      observer?.disconnect();
      painter.stop();
      unbind();
      painter.taps.length = 0;
      element.remove();
    },
  };
}
