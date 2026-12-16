import { createRoomLayout, el } from "fuse-ui";
import type { GameRoom } from "./depot-room.js";
import { withFlags, endpoints, app, party, social } from "./page-services.js";

export function createLayout(game: GameRoom) {
  // Until the first frame nothing of the room shows, so a room that turns out not to exist never offers its controls.
  const connecting = el("p", "Connecting to the depot…", "ff-connecting"),
    closed = el("section", "", "ff-closed"),
    closedBack = el(
      "a",
      "BACK TO FUSE FREIGHT",
      "fui-button-primary ff-closed-back",
    );
  closedBack.href = withFlags(endpoints.appUrl());
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Start a new one, or play solo.",
    ),
    closedBack,
  );
  closed.hidden = true;
  const main = el("main", "", "ff-room");
  // The name form stands above every screen: a newcomer mid-match picks a name and drives from the next round.
  main.append(
    game.notice.problem.element,
    connecting,
    closed,
    game.lobby.nameEntry.form,
    game.lobby.element,
    game.settings.lobbyRules,
    game.arena.stage,
    game.phone.controller,
    game.arena.results.element,
  );
  game.arena.screen.append(game.bar.roundControls.element);
  app.replaceChildren(game.bar.top, main, game.bar.lobbyConfirm);
  if (party) game.bar.top.remove();
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  createRoomLayout({
    autoSeat: !party,
    primaryAction: game.lobby.start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: game.lobby.element,
    roster: game.lobby.roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: 5,
    join: game.lobby.nameEntry.form,
    // Seated already: any open seat is a move, and what the seat is (a team, a colour) follows it.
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
    settings: [game.settings.rules, game.settings.lobbyRules],
    actions: [game.lobby.lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the drivers scroll under them.
    actionsInHeader: true,
    extras: [game.lobby.sharedTv.element],
    status: game.notice.status.element,
    ...(game.access.solo
      ? { compact: true, heading: "Solo vs bots" }
      : { heading: "Room" }),
  });
  game.lobby.element.hidden = true;
  game.settings.lobbyRules.hidden = true;
  game.arena.stage.hidden = true;
  game.phone.controller.hidden = true;
  game.lobby.nameEntry.form.hidden = true;
  let over = false;
  return {
    get ownSeat() {
      return ownSeat;
    },
    set ownSeat(value: typeof ownSeat) {
      ownSeat = value;
    },
    connecting,
    main,
    get over() {
      return over;
    },
    set over(value: typeof over) {
      over = value;
    },
    closed,
  };
}
