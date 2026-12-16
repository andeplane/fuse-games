import { button, createRoomLayout, el } from "fuse-ui";
import { CAPACITY } from "../basics.js";
import { laneColor, laneName } from "../render/palette.js";
import type { GameRoom } from "./game-room.js";
import {
  withFlags,
  endpoints,
  app,
  party,
  social,
  attractIn,
} from "./page-services.js";

export function createRoomShell(game: GameRoom) {
  const connecting = el("p", "Connecting to the room…", "fs-connecting"),
    closed = el("section", "", "fs-panel fs-closed"),
    closedRetry = button("TRY AGAIN", "fs-retry"),
    closedBack = el(
      "a",
      "BACK TO FUSE SURGE",
      "fui-button-primary fs-closed-back",
    );
  closedBack.href = withFlags(endpoints.appUrl());
  closedRetry.onclick = () => location.reload();
  const closedActions = el("div", "", "fs-actions");
  closedActions.append(closedRetry, closedBack);
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Try again, start a new one, or play solo.",
    ),
    closedActions,
  );
  closed.hidden = true;
  const main = el("main", "", "fs-room");
  main.append(
    connecting,
    closed,
    game.lobby.nameEntry.form,
    game.lobby.lobby,
    game.stage.stage,
    game.stage.controller,
    game.stage.results.element,
  );
  app.replaceChildren(game.page.top, main);
  if (party) game.page.top.remove();
  const roomLayout = createRoomLayout({
    autoSeat: !party,
    primaryAction: game.lobby.start,
    actionsInHeader: true,
    heading: game.access.solo ? "Solo match" : "Room",
    compact: game.access.solo,
    playerName: () => social.playerName(undefined) ?? undefined,
    slotColor: (slot) => laneColor(slot),
    slotLabel: (slot) => `${laneName(slot)} · Lane ${slot + 1}`,
    background: attractIn,
    element: game.lobby.lobby,
    roster: game.lobby.roster,
    capacity: CAPACITY,
    join: game.lobby.nameEntry.form,
    addAI: game.lobby.addBot,
    modes: [],
    settings: [game.lobby.picker.element],
    actions: [game.lobby.lobbyNote, game.lobby.tvLink, game.lobby.start],
  });
  game.lobby.lobby.hidden = true;
  game.stage.stage.hidden = true;
  game.stage.controller.hidden = true;
  game.lobby.nameEntry.form.hidden = true;
  let over = false;
  return {
    get over() {
      return over;
    },
    set over(value: typeof over) {
      over = value;
    },
    connecting,
    main,
    roomLayout,
    closed,
  };
}
