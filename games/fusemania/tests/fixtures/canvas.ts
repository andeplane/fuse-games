import type { WorldView } from "../../src/engine/view.js";
import type { Pen, SceneCanvas, SpriteCanvas } from "../../src/render/pen.js";
import {
  createScene,
  type DrawOptions,
  type SceneOptions,
} from "../../src/render/scene.js";
import { spriteName } from "../../src/render/sprites.js";

// ---- a canvas that records what is drawn on it ----

export interface Call {
  op: string;
  /** For an image: the sprite's name. For text: the text. */
  what: string;
  /** Where it landed on the canvas: an image's or a rectangle's centre, a text's anchor, a path point. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** How much the transform (and, for an image, the drawn size) scales it. */
  scale: number;
  alpha: number;
  fill: string;
  stroke: string;
  lineWidth: number;
  lighter: boolean;
}

type Point = Parameters<Pen["moveTo"]>;
type Rectangle = Parameters<Pen["fillRect"]>;
type DrawCall = Partial<
  Pick<Call, "what" | "x" | "y" | "width" | "height" | "scale">
>;

class FakePen implements Pen {
  fillStyle: string | CanvasGradient | CanvasPattern = "#000000";
  strokeStyle: string | CanvasGradient | CanvasPattern = "#000000";
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  lineJoin: CanvasLineJoin = "miter";
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = "source-over";
  font = "10px sans-serif";
  textAlign: CanvasTextAlign = "start";
  textBaseline: CanvasTextBaseline = "alphabetic";
  shadowBlur = 0;
  shadowColor = "rgba(0, 0, 0, 0)";
  private matrix: Parameters<Pen["setTransform"]> = [1, 0, 0, 1, 0, 0];
  private stack: (typeof this.matrix)[] = [];
  constructor(readonly calls: Call[]) {}

  private note(
    op: string,
    {
      what = "",
      x = 0,
      y = 0,
      width = 0,
      height = 0,
      scale = 1,
    }: DrawCall = {},
  ) {
    const [a, b, c, d, e, f] = this.matrix;
    // Only the state the call uses: a path point has no colour, a fill no line width.
    const paints = !["beginPath", "moveTo", "lineTo", "arc"].includes(op);
    const strokes = op.startsWith("stroke");
    const fills = op.startsWith("fill");
    this.calls.push({
      op,
      what,
      x: a * x + c * y + e,
      y: b * x + d * y + f,
      width,
      height,
      scale: scale * Math.hypot(a, b),
      alpha: paints ? this.globalAlpha : 1,
      fill: fills ? String(this.fillStyle) : "",
      stroke: strokes ? String(this.strokeStyle) : "",
      lineWidth: strokes ? this.lineWidth : 0,
      lighter: paints && this.globalCompositeOperation === "lighter",
    });
  }
  save(): void {
    this.stack.push([...this.matrix]);
  }
  restore(): void {
    this.matrix = this.stack.pop() ?? this.matrix;
  }
  setTransform(...matrix: Parameters<Pen["setTransform"]>): void {
    this.matrix = matrix;
  }
  translate(...[x, y]: Point): void {
    const [a, b, c, d, e, f] = this.matrix;
    this.matrix = [a, b, c, d, a * x + c * y + e, b * x + d * y + f];
  }
  rotate(angle: number): void {
    const [a, b, c, d, e, f] = this.matrix,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    this.matrix = [
      a * cos + c * sin,
      b * cos + d * sin,
      c * cos - a * sin,
      d * cos - b * sin,
      e,
      f,
    ];
  }
  beginPath(): void {
    this.note("beginPath");
  }
  closePath(): void {}
  moveTo(...[x, y]: Point): void {
    this.note("moveTo", { x, y });
  }
  lineTo(...[x, y]: Point): void {
    this.note("lineTo", { x, y });
  }
  arc(...[x, y, radius]: Parameters<Pen["arc"]>): void {
    this.note("arc", { x, y, width: radius * 2, height: radius * 2 });
  }
  fill(): void {
    this.note("fill");
  }
  stroke(): void {
    this.note("stroke");
  }
  private rectangle(op: string, [x, y, width, height]: Rectangle) {
    this.note(op, { x: x + width / 2, y: y + height / 2, width, height });
  }
  fillRect(...rect: Rectangle): void {
    this.rectangle("fillRect", rect);
  }
  strokeRect(...rect: Rectangle): void {
    this.rectangle("strokeRect", rect);
  }
  clearRect(...rect: Rectangle): void {
    this.rectangle("clearRect", rect);
  }
  fillText(...[what, x, y]: Parameters<Pen["fillText"]>): void {
    this.note("fillText", { what, x, y });
  }
  strokeText(...[what, x, y]: Parameters<Pen["strokeText"]>): void {
    this.note("strokeText", { what, x, y });
  }
  drawImage(
    image: SpriteCanvas | CanvasImageSource,
    ...[x, y, width, height]: [
      x: number,
      y: number,
      width?: number,
      height?: number,
    ]
  ): void {
    const sprite = image instanceof FakeCanvas ? image : undefined;
    const w = width ?? sprite?.width ?? 0,
      h = height ?? sprite?.height ?? 0;
    this.note("drawImage", {
      what: (sprite && spriteName(sprite)) ?? "?",
      x: x + w / 2,
      y: y + h / 2,
      width: w,
      height: h,
      scale: sprite && sprite.width > 0 ? w / sprite.width : 1,
    });
  }
}

export class FakeCanvas implements SceneCanvas {
  width = 0;
  height = 0;
  readonly calls: Call[] = [];
  private readonly pen = new FakePen(this.calls);
  constructor(
    public clientWidth = 0,
    public clientHeight = 0,
    private readonly context = true,
  ) {}
  getContext(): Pen | null {
    return this.context ? this.pen : null;
  }
}

export function rig(
  width = 1366,
  height = 768,
  ratio = 1,
  options: Partial<SceneOptions> = {},
) {
  const canvas = new FakeCanvas(width, height);
  let made = 0;
  const scene = createScene(canvas, {
    createCanvas(w, h) {
      made++;
      const sprite = new FakeCanvas();
      sprite.width = w;
      sprite.height = h;
      return sprite;
    },
    pixelRatio: () => ratio,
    ...options,
  });
  return {
    scene,
    canvas,
    made: () => made,
    /** Draws one frame and returns what it drew. */
    frame(view: WorldView, shot: DrawOptions): Call[] {
      canvas.calls.length = 0;
      scene.draw(view, shot);
      return canvas.calls.slice();
    },
  };
}
export const images = (calls: readonly Call[], name: string): Call[] =>
  calls.filter(
    (call) =>
      call.op === "drawImage" &&
      (call.what === name || call.what.startsWith(`${name}:`)),
  );
export const texts = (calls: readonly Call[]): string[] =>
  calls.filter((call) => call.op === "fillText").map((call) => call.what);
export const textAt = (
  calls: readonly Call[],
  text: string,
): Call | undefined =>
  calls.find((call) => call.op === "fillText" && call.what === text);
