import { createAppPortal, type AppPortal } from "fuse-ui/portal";
import {
  createGameMenu,
  createResultsScreen,
  createRoundControls,
  createTopBar,
} from "fuse-ui";
import { css, playerColor } from "../render/palette.js";
import { resultBar, resultReport } from "./result-report.js";
import { GOAL, ONLINE_CONTROLS } from "./controls.js";

import type Phaser from "phaser";
import type { createAudio } from "./audio/index.js";
import type { Flow, FlowOptions } from "./flow.js";
import { GAME, social } from "./online.js";
import { carry } from "./session.js";

export function createLocalShell(
  game: Phaser.Game,
  audio: ReturnType<typeof createAudio>,
  flow: () => Flow | undefined,
) {
  const root = document.createElement("div");
  root.id = "screen";
  document.body.append(root);
  const portal = mountPortal();
  const top = portal.element.parentElement!;
  const brand = document.createElement("a");
  brand.textContent = "FUSE BOMBERS";
  brand.href = import.meta.env.BASE_URL;

  const leave = () =>
    location.assign(
      `${import.meta.env.BASE_URL}${GAME}/?${carry(location.search, "")}`,
    );
  // The finished match: the shared results screen. Nothing is focused, so Enter and Esc stay the flow's menu keys
  // (and Space, a rider's fire key, presses nothing); `fui-app` gives its buttons the shared look.
  const results = createResultsScreen({
    document,
    onBack: leave,
    backText: "Leave",
    onAction: (id) => flow()?.choose(id === "rematch" ? "again" : "lobby"),
  });
  const resultsHost = document.createElement("div");
  resultsHost.className = "fui-app fb-results-host";
  resultsHost.append(results.element);
  document.body.append(resultsHost);
  let shownResult = "";
  // The bar's menu and the game's own inside it pause the round alike: either one open owns the keys.
  let barOpen = false;
  const pause = () => {
    const open = barOpen || menu.isOpen();
    flow()?.setSharedMenuOpen(open);
    // Resume at the arena: Space on a control of the bar would press it again instead of firing.
    if (!open && flow()) {
      game.canvas.tabIndex = -1;
      game.canvas.focus({ preventScroll: true });
    }
  };
  const menu = createGameMenu({
    title: "FUSE BOMBERS",
    controls: ONLINE_CONTROLS,
    goal: GOAL,
    onLobby: () => flow()?.returnToLobby(),
    onLeave: leave,
    onOpenChange: pause,
  });
  // In the header before the bar takes it, the menu is the bar's "Game controls", as in every other game.
  top.append(brand, social.element(), menu.element);
  createTopBar({
    element: top,
    brand,
    gameId: GAME,
    sound: audio.master,
    onOpenChange: (open) => {
      barOpen = open;
      pause();
    },
  });
  const roundControls = createRoundControls({
    controls: ONLINE_CONTROLS,
    goal: GOAL,
  });
  roundControls.element.classList.add("fb-round-controls");
  document.body.append(roundControls.element);

  const showResult: NonNullable<FlowOptions["result"]> = (result) => {
    if (!result) {
      if (results.open) results.hide();
      shownResult = "";
      return;
    }
    const key = JSON.stringify(result);
    if (key !== shownResult) {
      shownResult = key;
      results.show(
        resultReport(result, { color: (slot) => css(playerColor(slot)) }),
      );
    }
    results.update(resultBar(result));
  };
  return { root, portal, roundControls, menu, showResult };
}

/**
 * The app portal (every Fuse game) in the top-left corner, after `#screen` so screens.css shows it in the lobby
 * only; its corner becomes the shared bar. Focused from the keyboard, a control there keeps Enter and Space
 * (`pressesFocusedControl`); a mouse click leaves no focus behind, so Enter starts the match again, as after the
 * sound toggle.
 */
function mountPortal(): AppPortal {
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  const corner = document.createElement("div");
  corner.className = "portal-corner";
  corner.append(portal.element);
  corner.addEventListener("click", (event) => {
    // The bar's menu is a dialog, and focus inside it is its own: Escape must find it there to close it.
    const inMenu =
      event.target instanceof Element && event.target.closest("dialog");
    if (
      event.detail > 0 &&
      !inMenu &&
      document.activeElement instanceof HTMLElement
    )
      document.activeElement.blur();
  });
  document.body.append(corner);
  return portal;
}
