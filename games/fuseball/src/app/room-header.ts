import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { createGameMenu, createNotice, createRoundControls } from "fuse-ui";
import { HeldControls } from "./controls.js";
import type { GameRoom } from "./game-room.js";
import { GUIDE, QUICK_GUIDE, header } from "./game-header.js";
import { withFlags, endpoints } from "./page-services.js";

export function createRoomHeader(game: GameRoom) {
  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a match is on the screen (a link that
  // is retrying or a rider who lags is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "fb-status" }),
    live = createNotice({ className: "fb-live" }),
    problem = createNotice({ className: "fb-alert" });
  problem.element.setAttribute("role", "alert");
  const say = (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      live.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
      live.show(text, "info");
    }
  };
  const controls = new HeldControls((bits) => game.network.runtime.input(bits));
  const menu = createGameMenu({
    ...GUIDE,
    onLobby: () =>
      game.network.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      game.network.runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    },
    onOpenChange: (open) => {
      if (open) controls.clear();
    },
  });
  const roundControls = createRoundControls(QUICK_GUIDE);
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a match is on.
  const top = header([live.element, menu.element], (open) => {
    if (open) {
      controls.clear();
      game.keys.captured.clear();
    }
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));
  return {
    roundControls,
    controls,
    problem,
    top,
    status,
    menu,
    say,
    modalOpen,
  };
}
