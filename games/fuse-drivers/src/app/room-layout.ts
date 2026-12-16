import { createRoomLayout, el } from "fuse-ui";
import type { GameRoom } from "./driving-room.js";
import {
  party,
  app,
  social,
  stadiumTheme,
  truckColor,
} from "./page-services.js";
import { header } from "./page-header.js";

export function mountRoom(game: GameRoom) {
  const main = el("main", "", "fd-room");
  // Until the first view arrives there is nothing to show but the lobby: a room with no host yet would
  // otherwise show an empty arena and an empty results table at the same time.
  game.race.element.hidden = true;
  game.lobby.start.hidden = true;
  main.append(
    game.messages.problem.element,
    game.lobby.nameEntry.form,
    game.lobby.element,
    game.race.element,
    game.race.results.element,
    game.race.lobbyShop.dialog,
  );
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a race is on.
  const joining = el("p", "Joining the Cup…", "fd-status");
  if (party) {
    game.lobby.element.hidden = game.lobby.nameEntry.form.hidden = true;
    main.append(joining);
    app.replaceChildren(main);
  } else
    app.replaceChildren(
      header([game.messages.live.element, game.pads.gameMenu.element]),
      main,
    );
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  createRoomLayout({
    autoSeat: !party,
    // Seated already: any open seat is a move, and the truck's colour follows it.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        game.network.runtime.command({
          type: "join",
          name: ownSeat.name,
          slot,
        });
    },
    primaryAction: game.lobby.start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(
        host,
        undefined,
        () => stadiumTheme,
      ),
    element: game.lobby.element,
    roster: game.lobby.roster,
    capacity: 5,
    slotColor: truckColor,
    join: game.lobby.nameEntry.form,
    // ADD FRIEND on a driver's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    addAI: game.lobby.addAI,
    layout: "configuration",
    configuration: [game.lobby.raceOptions.element],
    settings: [game.lobby.raceOptions.settingsField],
    actions: [game.race.lobbyShopButton, game.lobby.lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the drivers scroll under them.
    actionsInHeader: true,
    extras: [game.lobby.sharedTv.element],
    status: game.messages.status.element,
    ...(game.access.solo
      ? { compact: true, heading: "Solo race" }
      : { heading: "Room" }),
  });
  return {
    joining,
    get ownSeat() {
      return ownSeat;
    },
    set ownSeat(value: typeof ownSeat) {
      ownSeat = value;
    },
    main,
  };
}
