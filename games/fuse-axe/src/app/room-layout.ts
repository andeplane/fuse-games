import { GamepadInput, browserGamepads } from "fuse-ui/gamepad";
import { type View } from "../online/game.js";
import { gamepadBits } from "./gamepad.js";
import { app } from "./page-services.js";
import type { RoomPage } from "./room-page.js";
import type { createRoomBar } from "./room-bar.js";
import type { createStage } from "./room-stage.js";
import type { createPads } from "./room-pads.js";
import { startPainting } from "./room-paint.js";
import { createPlayScreen, createPhoneLayout } from "fuse-ui";

export function createLayout(
  page: RoomPage,
  portrait: MediaQueryList,
  bar: ReturnType<typeof createRoomBar>,
  board: ReturnType<typeof createStage>,
  pads: ReturnType<typeof createPads>,
) {
  const { controls } = page;
  const { menu, modalOpen, roundControls } = bar;
  const { letGoPads } = pads;
  const { stage, canvas, screen } = board;
  // A gamepad has no events: the frame loop polls it, and the pad in use holds its bits like a key.
  const gamepads = new GamepadInput(
    browserGamepads(navigator),
    gamepadBits,
    (bits) => controls.hold("gamepad", bits),
  );
  const letGo = () => {
    controls.clear();
    letGoPads();
    gamepads.letGo();
  };
  // A phone's live run is the whole screen; the 16:9 picture is drawn turned when the phone is upright.
  // The round's controls card rides on the stage while it is the screen, so it turns with it.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: (mode) => {
      letGo();
      (mode === "off" ? app : stage).append(roundControls.element);
    },
  });
  // A phone in play shows the pads' hints as each stage begins. The game's own menu stays where the shared bar put
  // it, in the bar's menu, on a phone as on a desktop: moved out, it lay over the bar's buttons and the room's Back.
  const phone = createPhoneLayout({
    root: app,
    clearControls: letGo,
    hints: ["SLIDE TO WALK · DOUBLE-TAP TO RUN", "ATTACK · JUMP · MAGIC"],
  });
  // Both phone and desktop use the same menu; the phone layout still owns sizing and pad hints.
  phone.toggle.hidden = true;
  let phase = { phase: "", live: false, results: false };
  const layOut = (resized: boolean) => {
    const model = page.model;
    if (!model) return;
    document.body.classList.toggle("fa-phone", model.phone);
    phone.update(
      { active: model.phone, portrait: portrait.matches },
      phase,
      resized,
      model.screen === "controller",
    );
  };
  window.addEventListener("resize", () => layOut(true));
  startPainting(page, { stage, canvas, screen, playScreen }, () => {
    gamepads.poll(
      !document.hidden && !phone.blocked() && !menu.isOpen() && !modalOpen(),
    );
  });
  function showPhase(view: View) {
    phase = {
      // Camp is played as a stage is, so its pads and their hints come up as it begins.
      phase: `${view.stage}:${view.round}:${!!view.world?.camp}`,
      live: view.stage === "running" || !!view.world?.camp,
      results: view.stage === "over",
    };
    layOut(false);
  }

  return { letGo, playScreen, showPhase };
}
