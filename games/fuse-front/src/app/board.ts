import { createPlayScreen, el } from "fuse-ui";
import { registerPlaytestCapture } from "fuse-ui/playtest-input";
import type { WorldView } from "../engine/index.js";
import type { FrontRuntime } from "../online/runtime.js";
import { Battlefield } from "../render/battlefield.js";
import type { Renderer } from "../render/renderer.js";
import { Field3D } from "../render3d/field.js";
import { qualityParam } from "../render3d/fx.js";
import { Hud } from "./hud.js";
import { loadPortraits } from "./look.js";
import {
  IDLE,
  modeFor,
  overlayOf,
  pressItem,
  pressSpell,
  type Mode,
} from "./targeting.js";
import type { SlotView } from "./model.js";
import { Radar, minimapTile } from "./radar.js";
import { params, sticky, audio } from "./page.js";
import type { StampedEvent } from "../render/cues.js";

/** The three.js battlefield when the device gives WebGL2 (and `?2d` does not ask for pixels), else the pixel one. */
function battlefield(): { field: Renderer; canvas: HTMLCanvasElement } {
  if (!sticky.includes("2d"))
    try {
      const canvas = el("canvas", "", "ff-board ff-board-3d");
      return {
        field: new Field3D(canvas, qualityParam(params.toString())),
        canvas,
      };
    } catch (failure) {
      console.warn(
        "Fuse Front: WebGL2 unavailable, using the pixel battlefield",
        failure,
      );
    }
  const canvas = el("canvas", "", "ff-board");
  const field = new Battlefield(canvas, (w, h) =>
    Object.assign(document.createElement("canvas"), { width: w, height: h }),
  );
  return { field, canvas };
}

interface Pointer {
  x: number;
  y: number;
}

interface BoardState {
  shown?: WorldView;
  mode: Mode;
  cursor?: Pointer;
  hover?: Pointer;
  drag?: Pointer & { id: number; moved: boolean };
  touches: Map<number, Pointer>;
}

function createHud(
  runtime: () => FrontRuntime,
  state: BoardState,
  arm: (mode: Mode) => void,
  field: Renderer,
) {
  const hud = new Hud({
    cast(slot, shift = false) {
      if (!state.shown) return;
      const ready = !!hud.state.spells[slot]?.ready;
      const queued = shift || hud.queueing;
      const seat = runtime().slot();
      const press = pressSpell(
        state.shown,
        seat,
        state.mode,
        slot,
        ready,
        queued,
      );
      if (press.cast)
        runtime().cast(slot, press.cast.x, press.cast.y, undefined, queued);
      // A spell that cannot go now buzzes (a passive, a locked or a cooling one).
      else if (press.mode === state.mode && seat >= 0) audio.ui("invalid");
      arm(press.mode);
    },
    attackMove: () =>
      arm(state.mode.kind === "attackMove" ? IDLE : { kind: "attackMove" }),
    look: (fx, fy) => state.shown && field.lookAt(fx, fy, state.shown),
    useItem(slot) {
      if (!state.shown) return;
      const press = pressItem(state.shown, runtime().slot(), state.mode, slot);
      if (press.use) runtime().useItem(slot, press.use.x, press.use.y);
      arm(press.mode);
    },
    // A refused order (a watcher, or one the runtime turns down) buzzes.
    buy: (id) => audio.ui(runtime().buy(id) ? "buy" : "invalid"),
    sell: (slot) => audio.ui(runtime().sell(slot) ? "sell" : "invalid"),
    move(fx, fy, queued = false) {
      if (!state.shown || runtime().slot() < 0) return;
      const tile = minimapTile(fx, fy, state.shown.width, state.shown.height);
      runtime().move(tile.x, tile.y, queued);
      // As on the board, a queued order leaves an armed attack-move armed.
      arm(queued ? state.mode : IDLE);
    },
  });
  return hud;
}

export type Board = ReturnType<typeof createBoard>;

export function createBoard(runtime: () => FrontRuntime, resized: () => void) {
  const play = el("section", "", "ff-play");
  const hint = el("p", "", "ff-hud");
  const stage = el("div", "", "ff-stage");
  const { field, canvas } = battlefield();
  const stopPlaytestCapture = registerPlaytestCapture(document, async () =>
    field instanceof Field3D && canvas.isConnected
      ? new Map([[canvas, field.capture()]])
      : new Map(),
  );
  // Hero portraits come from the 3D models where the 3D battlefield runs; the pixel ones otherwise.
  if (field instanceof Field3D) loadPortraits();
  const state: BoardState = { mode: IDLE, touches: new Map() };
  // The overlay is rebuilt only when the view, the mode or the tile under the cursor changed.
  let drawn = "";
  let drawnFor: WorldView | undefined;
  const refresh = () => {
    const key = `${state.mode.kind}:${state.mode.kind === "aim" || state.mode.kind === "item" ? state.mode.slot : ""}:${state.cursor?.x},${state.cursor?.y}`;
    if (!state.shown || (state.shown === drawnFor && key === drawn)) return;
    [drawn, drawnFor] = [key, state.shown];
    field.overlay = overlayOf(
      state.shown,
      runtime().slot(),
      state.mode,
      state.cursor,
    );
  };
  const arm = (next: Mode) => {
    state.mode = next;
    hud.armed(next.kind === "aim" ? next.slot : -1, next.kind === "attackMove");
    hud.aimingItem(next.kind === "item" ? next.slot : -1);
    canvas.classList.toggle("ff-aiming", next.kind !== "idle");
    refresh();
  };
  const hud = createHud(runtime, state, arm, field);
  const radar = new Radar();
  stage.append(canvas, hud.overlay, hud.shop.element);
  play.append(hud.top, stage, hud.bottom, hint);
  play.hidden = true;
  // A phone's live match is the whole screen; the camera fills any shape, so it is never drawn turned.
  const playScreen = createPlayScreen({
    stage: play,
    onChange: () => {
      state.drag = undefined;
      state.touches.clear();
      resized();
    },
  });
  return {
    canvas,
    field,
    hud,
    radar,
    play,
    hint,
    playScreen,
    stopPlaytestCapture,
    state,
    arm,
    refresh,
  };
}

export function syncHero(
  { hud, canvas, arm, state, refresh }: Board,
  world: WorldView,
  slot: number,
  slots: readonly SlotView[],
) {
  hud.update(world, slot, slots);
  // Where this device's hero stands, for browser smokes to read that an order moved it.
  const mine = world.heroes.find((h) => h.seat === slot);
  canvas.dataset.hero = mine ? `${mine.x},${mine.y}` : "";
  // Aiming ends with the hero (dead, watching, or between matches).
  if (modeFor(world, slot, state.mode) !== state.mode) arm(IDLE);
  if (state.mode.kind !== "idle" || state.cursor) refresh();
}

export function showEvent(
  { field, state, radar, hud, canvas }: Board,
  runtime: FrontRuntime,
  matchId: string,
  event: StampedEvent,
) {
  field.event(matchId, event, performance.now());
  audio.event(matchId, event, state.shown, runtime.slot());
  const ping = radar.event(matchId, event, state.shown, runtime.slot());
  if (ping && state.shown)
    hud.ping(
      ping.x / state.shown.width,
      ping.y / state.shown.height,
      ping.kind,
    );
  // This seat's last hits pop their gold where the body fell; its kills, assists and deaths post a notice.
  const fed = hud.feed.event(matchId, event, state.shown, runtime.slot());
  const at = fed.float && state.shown && field.screenOf(fed.float, state.shown);
  // `screenOf` is from the canvas's content box; the overlay covers the stage, where the canvas may sit centred.
  const [ox, oy] = [
    canvas.offsetLeft + canvas.clientLeft,
    canvas.offsetTop + canvas.clientTop,
  ];
  if (fed.float && at) hud.popup(fed.float.text, at.x + ox, at.y + oy);
  if (fed.float) audio.gold(event.step);
  if (fed.notice) hud.notice(fed.notice.text, fed.notice.good);
}
