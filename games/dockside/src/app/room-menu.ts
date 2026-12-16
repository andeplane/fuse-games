import { CONTROLS, TOUCH_CONTROLS } from "./controls.js";
import { createGameMenu, createNotice, createRoundControls } from "fuse-ui";
import type { GameRoom } from "./dockside-room.js";
import { GOAL, localUrl } from "./page-services.js";
import { header } from "./room-header.js";

export function createRoomMenu(game: GameRoom) {
  // ---- the page ----
  // The room's line is at the room's foot; during a match the same words are in the bar. `say` writes both, and
  // once the room is over nothing later replaces that.
  const status = createNotice({ className: "dockside-room-status" }),
    live = createNotice({ className: "dockside-status" });
  let over = false;
  const say = (text: string, tone: "info" | "error", last = false) => {
    if (over) return;
    over = last;
    status.show(text, tone);
    live.show(text, tone);
  };
  const menu = createGameMenu({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () =>
      game.network.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      game.network.runtime.stop();
      location.href = localUrl();
    },
    onOpenChange: (open) => {
      if (open) game.table.controls.release();
      if (!open && game.layout.main.dataset.phase === "running")
        game.layout.main.focus({ preventScroll: true });
    },
  });
  const roundControls = createRoundControls({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
  });
  const top = header([live.element, menu.element]);
  return { element: menu, roundControls, top, status, say, live };
}
