import { createGameMenu, createNotice, el } from "fuse-ui";
import { createBriefCardView } from "./brief-view.js";
import { CONTROLS, GOAL, TOUCH_CONTROLS } from "./guide.js";
import type { GameRoom } from "./room.js";
import { withFlags, endpoints } from "./page-services.js";
import { loadManifest } from "./icon-sheets.js";

export function createRoomMenu(game: GameRoom) {
  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a match is on the screen (a link that
  // is retrying or a player who lags is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "kf-status" }),
    live = createNotice({ className: "kf-live" }),
    problem = createNotice({ className: "kf-alert" });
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
  const menu = createGameMenu({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () =>
      game.network.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      game.network.runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    },
    onOpenChange: (open) => {
      if (open) {
        game.input.keyboard.clear();
        // The pad is not polled while the menu is up: forget what it held, so closing on a held button is a fresh press.
        game.input.pads.release();
        game.input.controls.release();
      }
    },
  });
  // Over the countdown: this seat's controls and the three ways to win.
  const briefCard = createBriefCardView(document),
    card = briefCard.element;
  void loadManifest();
  // While people wait in the lobby, a tip every 15 s; the first is the controls of the device last used.
  const tipBox = el("section", "", "kf-tip"),
    tipTitle = el("h3", "", "kf-tip-title"),
    tipHints = el("dl", "", "kf-how-list kf-tip-hints"),
    tipText = el("p", "", "kf-tip-text");
  tipBox.append(tipTitle, tipHints, tipText);
  return {
    live,
    actions: menu,
    card,
    problem,
    tipBox,
    status,
    briefCard,
    tipTitle,
    tipHints,
    tipText,
    say,
  };
}
