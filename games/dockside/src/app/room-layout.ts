import {
  createRoomLayout,
  createLiveResults,
  createResultsScreen,
  el,
} from "fuse-ui";
import type { GameRoom } from "./dockside-room.js";
import { localUrl, app, social, GOAL } from "./page-services.js";

export function mountRoomLayout(game: GameRoom) {
  // The result of a match: the shared results screen over the page, on the TV and a phone controller too.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => {
      game.network.runtime.stop();
      location.href = localUrl();
    },
    backText: "Leave",
    onAction: (id) =>
      game.network.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);

  const main = el("main", "", "dockside-room");
  main.tabIndex = -1;
  main.append(
    game.lobby.nameEntry.form,
    game.lobby.element,
    game.table.element,
    results.element,
  );
  app.replaceChildren(game.menu.top, main);
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  createRoomLayout({
    primaryAction: game.lobby.start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: game.lobby.element,
    roster: game.lobby.roster,
    capacity: 2,
    join: game.lobby.nameEntry.form,
    // Seated already: any open seat is a move.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        game.network.runtime.command({
          type: "join",
          name: ownSeat.name,
          slot,
        });
    },
    addAI: game.lobby.addBot,
    friends: social.friends,
    settings: [el("p", GOAL)],
    actions: [game.lobby.lobbyNote],
    actionsInHeader: true,
    status: game.menu.status.element,
    ...(game.access.solo
      ? { compact: true, heading: "Solo practice" }
      : { heading: "Room", extras: [game.lobby.sharedTv.element] }),
  });
  game.table.element.hidden = true;
  game.lobby.nameEntry.form.hidden = true;
  return {
    main,
    liveResults,
    get ownSeat() {
      return ownSeat;
    },
    set ownSeat(value: typeof ownSeat) {
      ownSeat = value;
    },
  };
}
