import type { WorldView } from "../../engine/view.js";
import type { RiderPoses } from "../time/reconcile.js";
import type { ThemeDefinition } from "../themes.js";
import type { PhaserArena, createPhaserArena } from "./arena.js";

/** Injectable loading and deadlines for deterministic lifecycle checks. */
export interface PresentationDependencies {
  loadArena(): Promise<{ createPhaserArena: typeof createPhaserArena }>;
  schedule(delay: number, callback: () => void): () => void;
}
/**
 * How long the arena may take before any of its artwork has arrived. This covers downloading the lazy module and
 * booting Phaser, neither of which reports progress, so a fixed deadline is all there is to go on.
 */
export const STARTUP_DEADLINE_MS = 10000;
/**
 * How long the loader may sit at the same point once it has started reporting. A slow connection keeps advancing and
 * keeps its deadline pushed back; only a load that has actually stopped is failed. Telling a rider on a train that
 * graphics are unavailable, while their artwork is still arriving, is a worse answer than making them wait.
 */
export const LOADING_STALL_MS = 10000;

const browserDependencies: PresentationDependencies = {
  loadArena: () => import("./arena.js"),
  schedule: (delay, callback) => {
    const timer = setTimeout(callback, delay);
    return () => clearTimeout(timer);
  },
};

/**
 * What happened to the graphics, for product analytics. `ready` fires each time an attempt starts drawing (so again
 * after a successful RETRY GRAPHICS); `failed` fires once per attempt that ends in the retry card:
 * `startup` = download, boot or its deadline; `context` = a lost GPU context that did not come back; `render` = a
 * frame that threw.
 */
export type GraphicsReport =
  | { kind: "ready"; renderer: string }
  | { kind: "failed"; stage: "startup" | "context" | "render" };

function graphicsPanel() {
  const status = document.createElement("div");
  status.className = "graphics-status";
  status.hidden = true;
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "RETRY GRAPHICS";
  // A bar rather than a number: the wait is mostly artwork, and a rider wants to see it moving, not read a percentage.
  const progress = document.createElement("div");
  progress.className = "graphics-progress";
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", "Loading graphics");
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", "100");
  const progressFill = document.createElement("div");
  progressFill.className = "graphics-progress-fill";
  progress.append(progressFill);
  status.append(message, progress, retry);

  const showStatus = (text: string, canRetry = false) => {
    message.textContent = text;
    retry.hidden = !canRetry;
    progress.hidden = true;
    status.hidden = !text;
    if (text && !status.isConnected) document.body.append(status);
  };
  /**
   * The loading line. `loaded` is undefined until the loader speaks: the module download and Phaser's boot report
   * nothing, so the bar runs indeterminate rather than claiming a figure it does not have.
   */
  const showLoading = (loaded?: number) => {
    const percent = loaded === undefined ? undefined : Math.round(loaded * 100);
    message.textContent =
      percent === undefined
        ? "Loading graphics"
        : `Loading graphics ${percent}%`;
    retry.hidden = true;
    progress.hidden = false;
    progress.classList.toggle("is-indeterminate", percent === undefined);
    progressFill.style.width = percent === undefined ? "" : `${percent}%`;
    if (percent === undefined) progress.removeAttribute("aria-valuenow");
    else progress.setAttribute("aria-valuenow", String(percent));
    status.hidden = false;
    if (!status.isConnected) document.body.append(status);
  };
  return { status, retry, showStatus, showLoading };
}

type Picture = {
  snapshot: WorldView;
  now: number;
  theme: ThemeDefinition;
  scope: string;
  selfId?: string;
  replay?: boolean;
  riderPoses?: RiderPoses;
};
class Presentation {
  private engine: PhaserArena | undefined;
  private state: "idle" | "starting" | "running" | "failed" | "disposed" =
    "idle";
  private generation = 0;
  private metricsAt = 0;
  private cancelStartup: (() => void) | undefined;
  private cancelRestore: (() => void) | undefined;
  private latest?: Picture;
  private readonly panel = graphicsPanel();
  constructor(
    private canvas: HTMLCanvasElement,
    private readonly dependencies: PresentationDependencies,
    private readonly notifyReport: (event: GraphicsReport) => void,
    replaced: (canvas: HTMLCanvasElement) => void,
  ) {
    this.panel.retry.onclick = () => {
      if (this.state !== "failed") return;
      // A canvas's context type is immutable. A new node also discards the failed GPU context.
      const replacement = this.canvas.cloneNode(false) as HTMLCanvasElement;
      delete replacement.dataset.renderer;
      delete replacement.dataset.rendererStatus;
      replacement.style.opacity = "1";
      this.canvas.replaceWith(replacement);
      this.canvas = replacement;
      replaced(this.canvas);
      this.metricsAt = 0;
      this.panel.showStatus("");
      this.state = "idle";
      this.initialize();
    };
  }
  private clearTimers() {
    this.cancelStartup?.();
    this.cancelStartup = undefined;
    this.cancelRestore?.();
    this.cancelRestore = undefined;
  }
  private notify(event: GraphicsReport) {
    const report = this.notifyReport;
    try {
      report(event);
    } catch {
      /* reporting never breaks the view */
    }
  }
  private fail(stage: "startup" | "context" | "render") {
    if (this.state === "disposed" || this.state === "failed") return;
    this.state = "failed";
    this.generation++; // Late imports, readiness and context events cannot revive this attempt.
    this.clearTimers();
    const previous = this.engine;
    this.engine = undefined;
    previous?.destroy();
    this.canvas.dataset.rendererStatus = "failed";
    delete this.canvas.dataset.rendererMetrics;
    this.canvas.style.opacity = ".35";
    this.panel.showStatus(
      "Graphics unavailable. The game continues while your view is paused.",
      true,
    );
    this.notify({ kind: "failed", stage });
  }
  private paint() {
    if (!this.engine || !this.latest || this.state !== "running") return;
    try {
      this.engine.render(
        this.latest.snapshot,
        this.latest.now,
        this.latest.theme,
        this.latest.scope,
        this.latest.selfId,
        this.latest.replay,
        this.latest.riderPoses,
      );
      if (this.latest.now - this.metricsAt > 500) {
        this.canvas.dataset.rendererMetrics = JSON.stringify(
          this.engine.metrics(),
        );
        this.metricsAt = this.latest.now;
      }
    } catch {
      this.fail("render");
    }
  }
  private initialize() {
    if (this.state !== "idle") return;
    this.state = "starting";
    const attempt = ++this.generation;
    const current = () => attempt === this.generation;
    this.canvas.dataset.rendererStatus = "starting";
    let reported = -1;
    this.cancelStartup = this.dependencies.schedule(STARTUP_DEADLINE_MS, () =>
      this.fail("startup"),
    );
    this.panel.showLoading();
    // Until the loader speaks, the deadline covers downloading the lazy module and booting Phaser, which report
    // nothing. From its first word the deadline becomes a stall: each step forward buys another `LOADING_STALL_MS`,
    // so a slow load finishes and only a stopped one fails.
    const advanced = (loaded: number) => {
      if (!current() || this.state !== "starting" || loaded <= reported) return;
      reported = loaded;
      this.panel.showLoading(loaded);
      this.cancelStartup?.();
      this.cancelStartup = this.dependencies.schedule(LOADING_STALL_MS, () =>
        this.fail("startup"),
      );
    };
    void this.load(current, advanced).catch(() => {
      if (current()) this.fail("startup");
    });
  }
  private async load(
    current: () => boolean,
    advanced: (loaded: number) => void,
  ) {
    const module = await this.dependencies.loadArena();
    if (!current()) return;
    const arena = module.createPhaserArena(this.canvas, {
      rotateToFit: this.canvas.classList.contains("online-arena"),
      renderer:
        new URLSearchParams(location.search).get("renderer") === "phaser-canvas"
          ? "canvas"
          : "auto",
      quality: matchMedia("(max-width: 700px)").matches ? "low" : "high",
      onProgress: advanced,
      onStatus: (value) => {
        if (current()) this.graphicsStatus(value);
      },
    });
    this.engine = arena;
    await arena.ready;
    if (!current()) return;
    this.cancelStartup?.();
    this.cancelStartup = undefined;
    this.panel.showStatus("");
    this.state = "running";
    const renderer = arena.metrics().renderer;
    this.canvas.dataset.renderer = `phaser-${renderer}`;
    this.notify({ kind: "ready", renderer });
    this.paint(); // Also paints a paused landing demo after startup or retry.
  }
  private graphicsStatus(value: "ready" | "context-lost" | "restored") {
    this.canvas.dataset.rendererStatus = value;
    this.cancelRestore?.();
    this.cancelRestore = undefined;
    this.canvas.style.opacity = value === "context-lost" ? ".35" : "1";
    if (value === "context-lost") {
      this.panel.showStatus("Graphics paused — restoring GPU context");
      this.cancelRestore = this.dependencies.schedule(2000, () =>
        this.fail("context"),
      );
    } else {
      this.panel.showStatus("");
      if (value === "restored") this.paint();
    }
  }
  render(picture: Picture) {
    if (this.state === "disposed") return;
    this.latest = picture;
    this.initialize();
    this.paint();
  }
  destroy() {
    if (this.state === "disposed") return;
    this.state = "disposed";
    this.generation++;
    this.clearTimers();
    this.panel.retry.onclick = null;
    this.panel.status.remove();
    this.engine?.destroy();
    this.engine = undefined;
    this.latest = undefined;
  }
}
/** One lazy Phaser scene. Graphics failure pauses the view; retry leaves the game connection intact. */
export function mountArenaPresentation(
  initialCanvas: HTMLCanvasElement,
  replaced: (canvas: HTMLCanvasElement) => void,
  report: (event: GraphicsReport) => void = () => {},
  dependencies: PresentationDependencies = browserDependencies,
): {
  render(
    snapshot: WorldView,
    now: number,
    theme: ThemeDefinition,
    scope: string,
    selfId?: string,
    /** A replayed moment is not the round opening for the viewer, so it never points them out. */
    replay?: boolean,
    riderPoses?: RiderPoses,
  ): void;
  destroy(): void;
} {
  const presentation = new Presentation(
    initialCanvas,
    dependencies,
    report,
    replaced,
  );
  return {
    render(snapshot, now, theme, scope, selfId, replay, riderPoses) {
      presentation.render({
        snapshot,
        now,
        theme,
        scope,
        selfId,
        replay,
        riderPoses,
      });
    },
    destroy: () => presentation.destroy(),
  };
}
