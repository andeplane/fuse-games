import { createTopBar } from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { button, createGameMenu, createRoundControls, el } from "fuse-ui";
import type { GameRoom } from "./depot-room.js";
import { controllerGuide } from "./page-services.js";
import { header } from "./page-header.js";

export function createRoomMenu(game: GameRoom) {
  // Returning to the lobby ends play for everyone, so keep an explicit second action.
  const lobbyConfirm = el("dialog", "", "ff-lobby-confirm");
  const cancelLobby = button("CANCEL"),
    endMatch = button("BACK TO LOBBY", "fui-button-primary");
  cancelLobby.onclick = () => lobbyConfirm.close();
  endMatch.onclick = () => {
    lobbyConfirm.close();
    game.network.runtime.command({ type: "action", action: "lobby" });
  };
  lobbyConfirm.append(
    el("h2", "END THIS MATCH?"),
    el("p", "Returning to the lobby ends the current match for everyone."),
    cancelLobby,
    endMatch,
  );
  const menu = createGameMenu({
    ...controllerGuide,
    onLobby: () => lobbyConfirm.showModal(),
    onLeave: game.records.leaveRoom,
    onOpenChange: (open) => {
      if (open) game.input.controls.clear();
    },
  });
  const roundControls = createRoundControls(controllerGuide);
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a match is on.
  const top = header([game.notice.live.element, menu.element]);
  createTopBar({
    element: top,
    onOpenChange: (open) => {
      if (open) {
        game.keys.releaseAll();
        game.keys.captured.clear();
      }
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));
  return { roundControls, top, lobbyConfirm, menu, modalOpen };
}
