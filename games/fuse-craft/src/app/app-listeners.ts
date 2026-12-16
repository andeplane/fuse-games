import { registerPlaytestInput } from "fuse-ui/playtest-input";
import type { CraftApplication } from "./app.js";

export function createAppListeners(app: CraftApplication) {
  const { root, state, dependencies } = app;

  root.addEventListener("click", app.pointer.onClick);
  root.addEventListener("pointermove", app.pointer.onPointerMove);
  root.addEventListener("pointerdown", app.pointer.onPointerDown);
  root.addEventListener("pointerup", app.pointer.onPointerUp);
  root.addEventListener("pointercancel", app.pointer.onPointerUp);
  root.addEventListener("keyup", app.pointer.onKeyUp);
  root.addEventListener("focusout", app.pointer.onFocusOut);
  const stopFullscreen = dependencies.fullscreen?.onChange(() => {
    if (state.screen === "game") app.hud.renderGame();
  });
  root.addEventListener("change", app.forms.onChange);
  root.addEventListener("keydown", app.keys.onKeyDown);
  root.addEventListener("input", app.forms.onInput);
  const page = root.ownerDocument;
  const stopPlaytestInput = registerPlaytestInput(page, {
    cancel: () => {
      state.minimapDrag = null;
      app.pointer.releaseCameraKeys();
    },
  });
  page.addEventListener("keydown", app.keys.onDocumentKeyDown);
  if (
    dependencies.initialRoom &&
    dependencies.online?.validCode(dependencies.initialRoom)
  )
    app.rooms.openRoom(dependencies.initialRoom);
  else app.views.render();
  return {
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      state.playScreen?.destroy();
      stopPlaytestInput();
      state.roomBackground?.stop();
      app.matches.cancelLoads();
      app.matches.disposeSession();
      app.shell.gameMenu.dispose();
      dependencies.audio?.dispose();
      root.removeEventListener("click", app.pointer.onClick);
      root.removeEventListener("pointermove", app.pointer.onPointerMove);
      root.removeEventListener("pointerdown", app.pointer.onPointerDown);
      root.removeEventListener("pointerup", app.pointer.onPointerUp);
      root.removeEventListener("pointercancel", app.pointer.onPointerUp);
      root.removeEventListener("keyup", app.pointer.onKeyUp);
      root.removeEventListener("focusout", app.pointer.onFocusOut);
      stopFullscreen?.();
      root.removeEventListener("change", app.forms.onChange);
      root.removeEventListener("keydown", app.keys.onKeyDown);
      root.removeEventListener("input", app.forms.onInput);
      page.removeEventListener("keydown", app.keys.onDocumentKeyDown);
      app.views.unmountBattlefield();
      root.innerHTML = "";
    },
  };
}
