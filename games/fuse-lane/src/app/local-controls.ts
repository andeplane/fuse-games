import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { button, createGameMenu } from "fuse-ui";
import { playedChoice } from "./menu.js";
import { type Viewer } from "./presenter.js";
import { hideChecklist, loadChecklist, saveChecklist } from "./checklist.js";
import { createGameScreen } from "./screen.js";
import { TOWN_CONTROLS, TOWN_GOAL } from "./control-guide.js";
import type { LocalSession } from "./local-session.js";
import { matchMenu } from "./page-header.js";
import { store, art, screenOptions } from "./page-services.js";

export function createLocalControls(game: LocalSession) {
  const viewer: Viewer = {
    me: "",
    host: true,
    solo: true,
    display: false,
    shared: false,
    local: true,
  };
  const pause = button("", "fl-icon-button fl-pause");
  let pausedBeforeMenu = false;
  let matchMenuOpen = false;
  const gameMenu = createGameMenu({
    controls: [
      ...TOWN_CONTROLS,
      {
        keys: "P / pause button",
        action: "Pause or resume this device's game",
      },
    ],
    goal: `${TOWN_GOAL} Leaving saves your game on this device.`,
    onLeave: () => game.lifetime.toMenu(),
  });
  const menuBar = matchMenu(gameMenu.element, (open) => {
    matchMenuOpen = open;
    pause.disabled = open;
    if (open) {
      pausedBeforeMenu = game.clock.runtime.paused;
      game.clock.runtime.setPaused(true);
    } else game.clock.runtime.setPaused(pausedBeforeMenu);
    game.tour.showPaused();
    if (
      !open &&
      !game.clock.runtime.paused &&
      game.match.room.stage === "running" &&
      !playtestInputBlocked(document)
    ) {
      screen.game.tabIndex = -1;
      screen.game.focus({ preventScroll: true });
    }
  });
  gameMenu.update({ canLobby: false });
  const checks = loadChecklist(store, game.match.room.matchId);
  const screen = createGameScreen(
    art,
    viewer,
    () => game.clock.runtime,
    {
      controls: [pause, menuBar],
      checklist: {
        fold: (open) => {
          checks.open = open;
          saveChecklist(store, checks);
        },
        hide: (owner, hidden) => {
          hideChecklist(checks, owner, hidden);
          saveChecklist(store, checks);
        },
      },
      again: () =>
        game.navigation.startLocal(
          playedChoice(store, game.match.room.matchId),
        ),
      back: () => game.lifetime.toMenu(),
    },
    screenOptions,
  );
  return {
    screen,
    get matchMenuOpen() {
      return matchMenuOpen;
    },
    set matchMenuOpen(value: typeof matchMenuOpen) {
      matchMenuOpen = value;
    },
    viewer,
    checks,
    pause,
    gameMenu,
  };
}
