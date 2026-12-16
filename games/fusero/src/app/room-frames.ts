import { isEditableReportTarget } from "fuse-ui/playtest-input";
import { installRoomLifecycle } from "fuse-network-fe";
import { fuseroGame } from "../online/game.js";
import { interpolateArena, NATIVE_DRAW_SCALE } from "./arena.js";
import { keyboardPlatform, KEY_BITS, audio } from "./app-shell.js";
import type { RoomContext } from "./room-context.js";
import type { RoomUi } from "./room-ui.js";

export function bindKeyboard(ui: RoomUi, keyboardHeld: Set<string>) {
  const { controls, canControl } = ui;
  // Native PC fire+rope is Ctrl+X. While the arena owns input, it must reach the game
  // before the document-level report shortcut; reporting remains available in the menu.
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        keyboardPlatform !== "pc" ||
        event.code !== "KeyX" ||
        !event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isEditableReportTarget(event.target) ||
        !canControl()
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      keyboardHeld.add(event.code);
      controls.set(event.code, KEY_BITS[event.code]!);
    },
    true,
  );
  document.addEventListener("keydown", (event) => {
    const bits = KEY_BITS[event.code];
    if (
      !bits ||
      (event.target instanceof HTMLButtonElement &&
        (event.code === "Space" || event.code === "Enter")) ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement ||
      !canControl()
    )
      return;
    event.preventDefault();
    keyboardHeld.add(event.code);
    controls.set(event.code, bits);
  });
  document.addEventListener("keyup", (event) => {
    if (KEY_BITS[event.code]) {
      keyboardHeld.delete(event.code);
      controls.set(event.code, 0);
    }
    // Chromium may swallow other key-up events while native Mac Command-jump is held.
    if (keyboardPlatform === "mac" && event.code === "MetaLeft") {
      for (const code of keyboardHeld) controls.set(code, 0);
      keyboardHeld.clear();
    }
  });
  window.addEventListener("blur", () => controls.release());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) controls.release();
  });
}

export function startFrames(ui: RoomUi, ctx: RoomContext) {
  const { canControl, controls, play, arena, menu, measureMinimapTop } = ui;
  const { runtime } = ctx;
  let raf = 0,
    frames = 0,
    began = performance.now(),
    fps = 0;
  const draw = (now: number) => {
    controls.update(canControl());
    const timing = runtime.frameTiming();
    const newer = timing?.newer,
      older = timing?.older;
    if (newer?.world && !play.hidden) {
      const span = older ? newer.tick - older.tick : 0;
      const fraction =
        span > 0
          ? Math.max(0, Math.min(1, (timing!.tick - older!.tick) / span))
          : 1;
      arena.draw(
        interpolateArena(
          newer.world,
          older?.matchId === newer.matchId
            ? (older.world ?? undefined)
            : undefined,
          fraction,
        ),
        new Map(newer.seats.map((seat) => [seat.id, seat.name])),
        ctx.me,
        ui.minimapTop,
      );
    }
    frames++;
    if (now - began >= 1000) {
      fps = Math.round((frames * 1000) / (now - began));
      frames = 0;
      began = now;
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  Object.defineProperty(window, "fusero", {
    configurable: true,
    value: {
      state: () => ctx.last,
      hash: () => {
        const state = runtime.roomState();
        return state ? fuseroGame.hash(state) : "";
      },
      fps: () => fps,
      camera: () => arena.camera(),
      scale: () => NATIVE_DRAW_SCALE,
      keyboard: () => ({
        platform: keyboardPlatform,
        bindings: { ...KEY_BITS },
      }),
      audio: () => audio.snapshot(),
    },
  });
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      window.removeEventListener("resize", measureMinimapTop);
      cancelAnimationFrame(raf);
      controls.release();
      menu.dispose();
      audio.dispose();
    },
    reload: () => location.reload(),
  });
  runtime.start();
}
