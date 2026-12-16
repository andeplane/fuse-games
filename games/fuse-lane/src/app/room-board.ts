import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { createGameMenu, el } from "fuse-ui";
import { playtestState } from "./playtest-state.js";
import { createGameScreen } from "./screen.js";
import { TOWN_CONTROLS, TOWN_GOAL } from "./control-guide.js";
import type { GameRoom } from "./online-session.js";
import { matchMenu } from "./page-header.js";
import {
  art,
  social,
  endpoints,
  screenOptions,
  app,
  reports,
} from "./page-services.js";

export function createRoomBoard(game: GameRoom) {
  const gameMenu = createGameMenu({
    controls: TOWN_CONTROLS,
    touchControls: TOWN_CONTROLS,
    goal: TOWN_GOAL,
    onLeave: game.notice.leave,
    onLobby: () =>
      game.network.runtime.command({ type: "action", action: "lobby" }),
  });
  const menuBar = matchMenu(gameMenu.element, (open) => {
    if (
      !open &&
      main.dataset.phase === "running" &&
      !playtestInputBlocked(document)
    ) {
      screen.game.tabIndex = -1;
      screen.game.focus({ preventScroll: true });
    }
  });
  const screen = createGameScreen(
    art,
    game.settings.viewer,
    () => game.network.runtime,
    {
      controls: [menuBar],
      again: () =>
        game.network.runtime.command({ type: "action", action: "rematch" }),
      back: () =>
        game.network.runtime.command({ type: "action", action: "lobby" }),
      leave: game.notice.leave,
      friends: social.friends,
      tvNote: `Join on your phone: ${endpoints.appUrl(`?room=${game.access.code}`).replace(/^https?:\/\//, "")}`,
    },
    screenOptions,
  );
  // Nothing shows but this line until the room's first frame says who this device is and where the room is at.
  const connecting = el("p", "Connecting to the room…", "fl-connecting");
  connecting.setAttribute("role", "status");
  game.join.joinCard.hidden =
    game.lobby.element.hidden =
    screen.game.hidden =
      true;
  const main = el("main", "", "fl-room");
  main.append(
    connecting,
    game.join.joinCard,
    game.lobby.element,
    ...screen.elements,
    game.notice.live.element,
  );
  game.lobby.attachJoin(game.join.nameEntry.form);
  app.replaceChildren(game.notice.top, main);
  reports.snapshot = () => {
    const state = game.network.runtime.roomState();
    return state ? playtestState(state, game.network.runtime.self) : undefined;
  };
  return { gameMenu, main, connecting, screen };
}
