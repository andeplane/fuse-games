import "./styles.js";
import { showInvalidRoomPage } from "fuse-ui";
import { installRoomLifecycle, validRoomCode } from "fuse-network-fe";
import { DEFAULT_SETTINGS } from "../online/game.js";
import type { Viewer } from "./presenter.js";
import { sessionFor } from "fuse-ui/room-session";
import { createPage } from "./page.js";
import type { RoomContext } from "./room-context.js";
import { mountRoom } from "./room-screen.js";
import { bindKeys } from "./play-input.js";
import { landing } from "./landing.js";
import { createCallbacks } from "./room-callbacks.js";
import { startFrames } from "./match-frame.js";
import { connect } from "./connect.js";

/**
 * The Fuse Volley page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to
 * the transport, draws every animation frame and turns keys, touches and gamepads into held control bits. The
 * decisions live in the presenter, the renderer and the engine; nothing here changes the match.
 */
const page = createPage();

function room(solo: boolean): void {
  const { app, endpoints, header, withFlags, store, GAME, secret } = page;
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    showInvalidRoomPage(app, header(), withFlags(endpoints.appUrl()));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("fv-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  const sfx = page.createSounds();
  const context: RoomContext = {
    code,
    viewer,
    readRuntime: () => runtime,
    state: {
      settings: { ...DEFAULT_SETTINGS },
      ownSeat: undefined,
      outcome: null,
      over: false,
    },
  };
  const captured = new Set<string>();
  const ui = mountRoom(page, context, () => {
    gamepads.letGo();
    captured.clear();
  });
  const { scene, gamepads } = startFrames(page, context, ui, sfx);
  const callbacks = createCallbacks(page, context, ui, session, () =>
    scene.resize(),
  );
  const runtime = connect(page, context, session, callbacks);
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      stopPlaytestInput();
      ui.menu.dispose();
      scene.destroy();
    },
    reload: () => location.reload(),
  });
  window.addEventListener("resize", () => scene.resize());
  const stopPlaytestInput = bindKeys(
    ui.controls,
    captured,
    () => ui.menu.isOpen(),
    ui.modalOpen,
    () => !!context.state.model?.riding,
    () => {
      ui.letGoAll();
      gamepads.letGo();
    },
  );
  runtime.start();
}
if (page.flags.get("solo") === "1") room(true);
else if (page.flags.has("room")) room(false);
else landing(page, () => room(true));
