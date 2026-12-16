import {
  button,
  createGameMenu,
  createNotice,
  createRoundControls,
  el,
} from "fuse-ui";
import { lookOf, nextLook } from "../render/looks.js";
import { HeldControls } from "./controls.js";
import type { GameRoom } from "./game-room.js";
import { GUIDE, QUICK_GUIDE, header } from "./game-header.js";
import { withFlags, endpoints, look, setLook } from "./page-services.js";

export function createRoomHeader(game: GameRoom) {
  // ---- the page ----
  const status = createNotice({ className: "fs-status" });
  const controls = new HeldControls((bits) => game.network.runtime.input(bits));
  /** Lets go of every key, pad and button: a menu opened, or the page lost focus. */
  let letGoAll = () => controls.clear();
  const menu = createGameMenu({
    ...GUIDE,
    onLobby: () =>
      game.network.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      game.network.runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    },
    onOpenChange: (open) => {
      if (open) letGoAll();
    },
  });
  const roundControls = createRoundControls(QUICK_GUIDE);
  /** The next look, at a press: the quick way to compare them mid-match (L does the same). */
  const lookButton = button(`LOOK: ${lookOf(look).title}`, "fs-look");
  lookButton.title = "Change how the match is drawn (L)";
  lookButton.onclick = () => {
    setLook(nextLook(look));
    lookButton.blur();
  };
  const roomCode = el(
    "strong",
    game.access.solo ? "SOLO" : game.access.code,
    "fs-code",
  );
  const top = header(
    [roomCode, status.element, lookButton, menu.element],
    // The bar's own panels take the keyboard: let go of everything held first.
    (open) => {
      if (open) letGoAll();
    },
  );
  return {
    roundControls,
    controls,
    get letGoAll() {
      return letGoAll;
    },
    set letGoAll(value: typeof letGoAll) {
      letGoAll = value;
    },
    top,
    lookButton,
    menu,
    roomCode,
    status,
  };
}
