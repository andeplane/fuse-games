import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import type { Frame } from "fuse-netcode";
import { button, localPoint } from "fuse-ui";
import { createModalInputGate } from "fuse-ui/modal-input";
import {
  UNIT,
  type Weapon,
  type WorldView,
  type Vector,
} from "../engine/view.js";
import type { BirdsView } from "../online/game.js";
import type { Play, Session } from "../online/runtime.js";
import { audio } from "./site.js";
import type { RoomOptions, RoomElements } from "./room-layout.js";
import { quantize } from "../engine/view-kit.js";
import {
  constrainCamera,
  followShot,
  turnCamera,
  zoomAt,
  type Camera,
} from "../render/camera.js";
import {
  cancelGesture,
  resetGesture,
  createGestures,
  pointerDown,
  pointerMove,
  pointerUp,
} from "./gestures.js";
import { canPlayTurn } from "./turn-controls.js";
export interface RoomState {
  readonly me: string;
  readonly host: boolean;
  readonly view: WorldView | null;
  readonly currentFrame: Frame<BirdsView> | null;
  readonly runtime: Session;
  readonly battlefieldReady: boolean;
}

type ActiveBird = WorldView["players"][number];

export class BattleControls {
  readonly gestures = createGestures({ x: 768, y: 384, zoom: 1 });
  readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
    .matches;
  private following = true;
  private previousPaint = 0;
  private preferredZoom = 1;
  private handoff: { from: Camera; to: Camera; start: number } | undefined;
  private lastWheel = -Infinity;
  private weapon: Weapon = "pebble";
  private turnKey = "";
  keyboardAim: Vector | undefined;
  private modalInput!: ReturnType<typeof createModalInputGate>;

  constructor(
    private readonly state: RoomState,
    private readonly options: RoomOptions,
    private readonly elements: RoomElements,
  ) {}

  private viewport() {
    const { canvas } = this.elements;
    return {
      width: Math.max(1, canvas.clientWidth),
      height: Math.max(1, canvas.clientHeight),
    };
  }
  readonly cancel = () => {
    this.keyboardAim = undefined;
    cancelGesture(this.gestures);
  };
  private cancelAim() {
    this.keyboardAim = undefined;
    if (this.gestures.mode === "aim") cancelGesture(this.gestures);
  }
  canPlay() {
    return (
      !this.modalInput.blocked() &&
      canPlayTurn(
        this.state.currentFrame,
        this.state.me,
        this.options.display,
        this.state.battlefieldReady,
        this.state.runtime,
      )
    );
  }
  readonly abandonInput = () => {
    this.cancel();
    resetGesture(this.gestures);
  };
  private play(action: Play) {
    if (this.modalInput.blocked()) return;
    if (!this.state.runtime.play(action))
      this.elements.say("Wait for your turn before playing.");
  }
  private select(next: Weapon) {
    const { pebble, scatter } = this.elements;
    this.cancelAim();
    this.weapon = next;
    pebble.setAttribute("aria-pressed", String(next === "pebble"));
    scatter.setAttribute("aria-pressed", String(next === "scatter"));
  }
  private centerBird() {
    if (!this.state.view || this.options.display) return;
    const bird =
      this.state.view.players.find((p) => p.id === this.state.me && p.hp > 0) ??
      this.state.view.players[this.state.view.active]!;
    this.gestures.camera = constrainCamera(
      { x: bird.x / UNIT, y: bird.y / UNIT, zoom: 2.5 },
      this.state.view,
      this.viewport(),
    );
    this.cancel();
  }
  private zoom(factor: number) {
    if (!this.state.view || this.options.display) return;
    this.handoff = undefined;
    this.following = false;
    this.cancel();
    const vp = this.viewport();
    this.gestures.camera = zoomAt(
      this.gestures.camera,
      this.gestures.camera.zoom * factor,
      { x: vp.width / 2, y: vp.height / 2 },
      this.state.view,
      vp,
    );
    this.preferredZoom = this.gestures.camera.zoom;
  }
  private bindCamera() {
    const { zoomIn, zoomOut, recenter, full } = this.elements;
    zoomIn.onclick = () => this.zoom(1.4);
    zoomOut.onclick = () => this.zoom(1 / 1.4);
    recenter.onclick = () => {
      this.handoff = undefined;
      this.following = true;
      this.centerBird();
      this.preferredZoom = this.gestures.camera.zoom;
    };
    full.onclick = () => {
      this.handoff = undefined;
      this.preferredZoom = 1;
      this.following = false;
      this.cancel();
      this.gestures.camera = { x: 768, y: 384, zoom: 1 };
    };
  }
  private bindPointer() {
    const { canvas } = this.elements;
    // Along the canvas's own axes: an upright phone draws the battle turned (fuse-ui this.play-screen).
    const point = (e: PointerEvent) => {
      const { x, y } = localPoint(canvas, e.clientX, e.clientY);
      return { id: e.pointerId, x, y };
    };
    canvas.onpointerdown = (e) => {
      if (!this.state.view || this.options.display) return;
      this.handoff = undefined;
      if (this.keyboardAim) this.cancel();
      audio.unlock();
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const bird = this.state.view.players[this.state.view.active]!;
      pointerDown(
        this.gestures,
        point(e),
        this.canPlay(),
        this.state.view,
        this.viewport(),
        {
          x: bird.x / UNIT,
          y: bird.y / UNIT,
        },
      );
      if (this.gestures.mode !== "aim") this.following = false;
    };
    canvas.onpointermove = (e) => {
      if (this.state.view && !this.options.display)
        pointerMove(this.gestures, point(e), this.state.view, this.viewport());
      if (this.gestures.mode === "pinch")
        this.preferredZoom = this.gestures.camera.zoom;
    };
    canvas.onpointerup = (e) => {
      const shot = pointerUp(this.gestures, e.pointerId);
      if (shot && this.canPlay()) {
        this.following = true;
        this.play({ type: "launch", weapon: this.weapon, ...shot });
      }
    };
    canvas.onpointercancel = (e) => {
      this.cancel();
      pointerUp(this.gestures, e.pointerId);
    };
    canvas.onlostpointercapture = (e) => {
      if (this.gestures.pointers.has(e.pointerId)) {
        this.cancel();
        pointerUp(this.gestures, e.pointerId);
      }
    };
  }
  private bindWheel() {
    const { canvas } = this.elements;
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.options.display || !this.state.view) return;
        this.handoff = undefined;
        this.lastWheel = performance.now();
        this.following = false;
        e.preventDefault();
        this.cancel();
        const { x, y } = localPoint(canvas, e.clientX, e.clientY);
        this.gestures.camera = zoomAt(
          this.gestures.camera,
          this.gestures.camera.zoom * Math.exp(-e.deltaY * 0.002),
          { x, y },
          this.state.view,
          this.viewport(),
        );
        this.preferredZoom = this.gestures.camera.zoom;
      },
      { passive: false },
    );
  }
  connect() {
    const {
      pebble,
      scatter,
      pass,
      turnActions,
      retry,
      start,
      rematch,
      toLobby,
    } = this.elements;
    this.modalInput = createModalInputGate({
      isOpen: () =>
        playtestInputBlocked(document) ||
        Boolean(document.querySelector("dialog[open]")),
      observe(change) {
        const observer = new MutationObserver(change);
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ["open"],
          subtree: true,
        });
        return () => observer.disconnect();
      },
      cancel: this.abandonInput,
    });
    pebble.onclick = () => this.select("pebble");
    scatter.onclick = () => this.select("scatter");
    this.select("pebble");
    this.bindCamera();
    this.bindPointer();
    this.bindWheel();
    if (this.options.practice) {
      pass.hidden = true;
      const newMap = button("NEW MAP");
      newMap.onclick = () => {
        this.cancel();
        this.state.runtime.command({ type: "action", action: "rematch" });
      };
      turnActions.append(newMap);
      retry.hidden = true;
    }
    pass.onclick = () => {
      this.cancel();
      this.play({ type: "pass" });
    };
    start.onclick = () =>
      this.state.runtime.command({ type: "action", action: "start" });
    rematch.onclick = () =>
      this.state.runtime.command({ type: "action", action: "rematch" });
    toLobby.onclick = () =>
      this.state.runtime.command({ type: "action", action: "lobby" });
    return this.modalInput;
  }
  changeRound() {
    this.handoff = undefined;
    if (this.options.solo) {
      this.gestures.camera = { x: 768, y: 384, zoom: 1 };
      this.preferredZoom = 1;
      this.following = true;
    }
  }
  private followSoloTurn(
    view: WorldView,
    previousWorld: WorldView | null | undefined,
    player: ActiveBird,
  ) {
    if (
      this.options.solo &&
      player.id === this.state.me &&
      previousWorld?.id === view.id &&
      previousWorld.round === view.round &&
      previousWorld.turn !== view.turn &&
      !this.gestures.pointers.size &&
      performance.now() - this.lastWheel > 180
    ) {
      const to = {
        x: player.x / UNIT,
        y: player.y / UNIT,
        zoom: this.preferredZoom,
      };
      if (this.reducedMotion)
        this.gestures.camera = constrainCamera(to, view, this.viewport());
      else
        this.handoff = {
          from: this.gestures.camera,
          to,
          start: performance.now(),
        };
    }
  }

  syncTurn(view: WorldView, previousWorld: WorldView | null | undefined) {
    const player = view.players[view.active]!,
      key = `${view.id}:${view.round}:${view.turn}`;
    if (this.turnKey !== key) {
      this.handoff = undefined;
      this.cancelAim();
      this.followSoloTurn(view, previousWorld, player);
      if (player.ammo === 0) this.select("pebble");
      if (
        !this.options.solo &&
        !this.options.display &&
        this.viewport().width < 800 &&
        (!this.turnKey || player.id === this.state.me)
      ) {
        this.centerBird();
        this.following = true;
      }
      this.turnKey = key;
    }
    if (!this.canPlay() || (this.weapon === "scatter" && player.ammo === 0))
      this.cancelAim();
    return player;
  }
  private cancelKeyboardInput(e: KeyboardEvent) {
    // Escape drops an aim in progress; with nothing to drop it opens the menu (the shared top bar).
    if (this.keyboardAim !== undefined || this.gestures.mode !== "idle")
      e.preventDefault();
    this.cancel();
  }

  private adjustKeyboardAim(e: KeyboardEvent, key: string) {
    this.handoff = undefined;
    e.preventDefault();
    audio.unlock();
    const bird = this.state.view!.players[this.state.view!.active]!;
    const current = this.keyboardAim ?? {
      vx: bird.x / UNIT < this.state.view!.width / 2 ? 1536 : -1536,
      vy: -1600,
    };
    const step = e.shiftKey ? 128 : 16;
    const next = quantize(
      current.vx + (key === "l" ? step : key === "j" ? -step : 0),
      current.vy + (key === "k" ? step : key === "i" ? -step : 0),
    );
    cancelGesture(this.gestures);
    if (Math.abs(next.vx) + Math.abs(next.vy) >= 128) this.keyboardAim = next;
  }

  private handleBoardKeys(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    if (!this.options.display && (key === "+" || key === "=" || key === "-")) {
      e.preventDefault();
      this.zoom(key === "-" ? 1 / 1.4 : 1.4);
    } else if (this.canPlay() && ["i", "j", "k", "l"].includes(key)) {
      this.adjustKeyboardAim(e, key);
    } else if (
      this.canPlay() &&
      key === "enter" &&
      this.keyboardAim &&
      !e.repeat
    ) {
      e.preventDefault();
      const vector = this.keyboardAim;
      this.cancel();
      this.following = true;
      this.play({ type: "launch", weapon: this.weapon, ...vector });
    }
  }

  listen() {
    const stopPlaytestInput = registerPlaytestInput(document, {
      cancel: this.abandonInput,
    });
    window.addEventListener("blur", this.abandonInput);
    window.addEventListener("resize", this.cancel);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.abandonInput();
    });
    window.addEventListener("keydown", (e) => {
      if (this.modalInput.blocked()) return;
      if (e.key === "Escape") return this.cancelKeyboardInput(e);
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLButtonElement
      )
        return;
      this.handleBoardKeys(e);
    });
    return stopPlaytestInput;
  }
  moveTurnCamera(now: number) {
    if (this.handoff && this.state.view?.phase === "aiming") {
      const next = turnCamera(
        this.handoff.from,
        this.handoff.to,
        now - this.handoff.start,
      );
      this.gestures.camera = constrainCamera(
        next,
        this.state.view,
        this.viewport(),
      );
      if (next === this.handoff.to) this.handoff = undefined;
    } else if (
      this.state.view &&
      this.following &&
      !this.options.display &&
      !this.reducedMotion &&
      !this.keyboardAim &&
      this.gestures.mode === "idle"
    )
      this.gestures.camera = followShot(
        this.gestures.camera,
        this.state.view.projectiles.map((p) => ({
          x: p.x / UNIT,
          y: p.y / UNIT,
        })),
        this.state.view,
        this.viewport(),
        now - this.previousPaint,
      );
    this.previousPaint = now;
  }
}
