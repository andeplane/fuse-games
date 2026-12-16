import { button, el } from "./dom.js";
export interface AttractDriver {
  advance(): void;
  render(now: number): void;
  tick(): number;
  dispose(): void;
  pause?(paused: boolean): void;
}
export type AttractFactory = (
  host: HTMLElement,
  signal: AbortSignal,
) => Promise<AttractDriver> | AttractDriver;
/** Release a renderer even when navigation interrupts its asset loading. */
export async function awaitAttractReady(
  ready: Promise<unknown>,
  destroy: () => void,
  signal?: AbortSignal,
): Promise<void> {
  let aborted: (() => void) | undefined;
  try {
    await Promise.race([
      ready,
      new Promise<never>((_, reject) => {
        aborted = () => reject(new Error("Background loading cancelled"));
        if (signal?.aborted) aborted();
        else signal?.addEventListener("abort", aborted, { once: true });
      }),
    ]);
  } catch (error) {
    destroy();
    throw error;
  } finally {
    if (aborted) signal?.removeEventListener("abort", aborted);
  }
}
export interface AttractEnvironment {
  requestFrame(draw: (now: number) => void): number;
  cancelFrame(id: number): void;
  hidden(): boolean;
  reducedMotion(): boolean;
  onMotionChange(changed: () => void): () => void;
  onVisibilityChange(changed: () => void): () => void;
}
export function demoCanvas(host: HTMLElement, width = 960, height = 600) {
  const canvas = el("canvas", "", "", host.ownerDocument);
  canvas.width = width;
  canvas.height = height;
  host.append(canvas);
  return canvas;
}
/** A drawn frame followed by a longer wait than this is slow enough to ration (three display frames at 60 Hz). */
const SLOW_FRAME_MS = 50;
/** The longest a rationed background waits: one stall must not stop it for the rest of the visit. */
const SLOWEST_FRAME_MS = 2000;

// A game has one front door per document. When its room replaces it in the
// same turn, move the running driver, including a pending load or manual pause.
const menuScenes = new WeakMap<
  Document,
  { owner: HTMLElement; moveTo(room: HTMLElement): () => void }
>();

/** Carries simulation time across frames but discards paused intervals and visibility transitions. */
class AttractClock {
  private previous = 0;
  private carry = 0;
  private drawn = 0;
  dirty = true;
  // What the last drawn frame cost: the wait for the frame after it. A scene that takes most of a second to draw
  // (WebGL without a GPU) would otherwise own the main thread, and the menu in front of it could not be pressed.
  private cost = 0;
  private timing = false;
  constructor(public paused: boolean) {}
  setPaused(
    paused: boolean,
    driver: AttractDriver | undefined,
    environment: AttractEnvironment,
  ) {
    this.paused = paused;
    driver?.pause?.(this.paused || environment.hidden());
    this.dirty = true;
    this.carry = 0;
  }
  reset() {
    this.previous = 0;
    this.carry = 0;
    this.timing = false;
  }
  private advance(now: number, driver: AttractDriver) {
    const elapsed = this.previous ? Math.min(100, now - this.previous) : 0;
    if (!this.paused) {
      this.carry += elapsed;
      while (this.carry >= 50) {
        driver.advance();
        this.carry -= 50;
      }
    }
  }
  private render(now: number, driver: AttractDriver, owner: () => HTMLElement) {
    // Thirty frames a second while they are cheap. A slow frame waits three times what the last one cost (two
    // seconds at most), so the background leaves the page most of the main thread.
    const every = Math.max(
      1000 / 30,
      this.cost > SLOW_FRAME_MS ? Math.min(this.cost * 3, SLOWEST_FRAME_MS) : 0,
    );
    if (this.dirty || (!this.paused && now - this.drawn >= every)) {
      driver.render(now);
      this.drawn = now;
      this.timing = true;
      this.dirty = false;
      owner().dataset.attractTick = String(driver.tick());
      owner().dataset.attractState = this.paused ? "paused" : "running";
    }
  }
  tick(
    now: number,
    driver: AttractDriver,
    environment: AttractEnvironment,
    owner: () => HTMLElement,
  ) {
    if (this.timing) {
      this.cost = now - this.drawn;
      this.timing = false;
    }
    if (!environment.hidden()) {
      this.advance(now, driver);
      this.render(now, driver, owner);
    }
    this.previous = now;
  }
}
function watchMotion(
  toggle: HTMLButtonElement,
  clock: AttractClock,
  source: {
    environment: AttractEnvironment;
    readonly driver: AttractDriver | undefined;
  },
) {
  const { environment } = source;
  const label = () => {
    toggle.textContent = clock.paused ? "Play background" : "Pause background";
    toggle.setAttribute("aria-pressed", String(clock.paused));
  };
  label();
  const setMotion = () => {
    clock.setPaused(environment.reducedMotion(), source.driver, environment);
    label();
  };
  const visibility = () => {
    clock.reset();
    source.driver?.pause?.(clock.paused || environment.hidden());
  };
  const stopMotion = environment.onMotionChange(setMotion),
    stopVisibility = environment.onVisibilityChange(visibility);
  toggle.onclick = () => {
    clock.setPaused(!clock.paused, source.driver, environment);
    label();
  };
  return { stopMotion, stopVisibility };
}

class AttractScene {
  private readonly cancellation = new AbortController();
  private readonly clock: AttractClock;
  private frame = 0;
  private disposed = false;
  driver: AttractDriver | undefined;
  private readonly listeners: ReturnType<typeof watchMotion>;
  constructor(
    private root: HTMLElement,
    readonly environment: AttractEnvironment,
    private readonly view: {
      doc: Document;
      host: HTMLElement;
      toggle: HTMLButtonElement;
    },
  ) {
    this.clock = new AttractClock(environment.reducedMotion());
    this.listeners = watchMotion(view.toggle, this.clock, this);
  }
  private readonly dispose = () => {
    const { doc, toggle } = this.view;
    const { stopMotion, stopVisibility } = this.listeners;
    if (this.disposed) return;
    this.disposed = true;
    if (menuScenes.get(doc)?.owner === this.root) menuScenes.delete(doc);
    this.cancellation.abort();
    this.environment.cancelFrame(this.frame);
    this.driver?.dispose();
    stopMotion();
    stopVisibility();
    toggle.onclick = null;
  };
  private readonly moveTo = (room: HTMLElement) => {
    const { doc, host, toggle } = this.view;
    menuScenes.delete(doc);
    room.dataset.attractState = this.root.dataset.attractState;
    if (this.root.dataset.attractTick !== undefined)
      room.dataset.attractTick = this.root.dataset.attractTick;
    delete this.root.dataset.attractState;
    delete this.root.dataset.attractTick;
    this.root = room;
    room.prepend(host);
    room.append(toggle);
    this.clock.dirty = true;
    return this.dispose;
  };
  private readonly fail = (error?: unknown) => {
    const { host, toggle } = this.view;
    this.root.dataset.attractState = "failed";
    this.root.dataset.attractError =
      error instanceof Error
        ? (error.stack ?? error.message)
        : "Background renderer failed";
    host.hidden = true;
    toggle.hidden = true;
    this.dispose();
  };
  private readonly owner = () => this.root;
  private readonly draw = (now: number) => {
    if (!this.root.isConnected || this.root.closest("[hidden]"))
      return this.dispose();
    if (this.disposed) return;
    if (!this.driver) {
      this.frame = this.environment.requestFrame(this.draw);
      return;
    }
    try {
      this.clock.tick(now, this.driver, this.environment, this.owner);
      this.frame = this.environment.requestFrame(this.draw);
    } catch (error) {
      this.fail(error);
    }
  };
  start(create: AttractFactory) {
    const { doc, host } = this.view;
    const initialRoot = this.root;
    this.root.dataset.attractState = "loading";
    if (this.root.classList.contains("fui-main-menu"))
      menuScenes.set(doc, {
        owner: this.root,
        moveTo: this.moveTo,
      });
    this.frame = this.environment.requestFrame(this.draw);
    Promise.resolve()
      .then(() =>
        this.disposed ? undefined : create(host, this.cancellation.signal),
      )
      .then((ready) => {
        if (!ready) return;
        this.driver = ready;
        if (this.disposed) {
          ready.dispose();
          return;
        }
        if (!this.root.isConnected) {
          this.dispose();
          return;
        }
        ready.pause?.(this.clock.paused || this.environment.hidden());
      })
      .catch(this.fail);
    return () => {
      // A late dispose from the old menu no longer owns the scene.
      if (this.root === initialRoot) this.dispose();
    };
  }
}

/** Shared silent lifecycle: fixed ticks, capped drawing, reduced motion and teardown on leaving. */
export function mountAttract(
  initialRoot: HTMLElement,
  create: AttractFactory,
  supplied?: AttractEnvironment,
) {
  const root = initialRoot;
  const doc = root.ownerDocument,
    win = doc.defaultView;
  const previousMenu = menuScenes.get(doc);
  if (
    root.classList.contains("fui-room-layout") &&
    previousMenu &&
    (!previousMenu.owner.isConnected || previousMenu.owner.closest("[hidden]"))
  )
    return previousMenu.moveTo(root);
  const host = el("div", "", "fui-attract", doc);
  host.setAttribute("aria-hidden", "true");
  const toggle = button("Pause background", "fui-attract-toggle", doc);
  root.prepend(host);
  root.append(toggle);
  if (
    !supplied &&
    (!win ||
      typeof win.matchMedia !== "function" ||
      typeof win.requestAnimationFrame !== "function")
  ) {
    toggle.hidden = true;
    return () => {};
  }
  const environment = supplied ?? browserEnvironment(doc);
  return new AttractScene(root, environment, { doc, host, toggle }).start(
    create,
  );
}
function browserEnvironment(doc: Document): AttractEnvironment {
  const win = doc.defaultView!;
  const motion = win.matchMedia("(prefers-reduced-motion: reduce)");
  return {
    requestFrame: (draw) => win.requestAnimationFrame(draw),
    cancelFrame: (id) => win.cancelAnimationFrame(id),
    hidden: () => doc.hidden,
    reducedMotion: () => motion.matches,
    onMotionChange(changed) {
      motion.addEventListener("change", changed);
      return () => motion.removeEventListener("change", changed);
    },
    onVisibilityChange(changed) {
      doc.addEventListener("visibilitychange", changed);
      return () => doc.removeEventListener("visibilitychange", changed);
    },
  };
}
