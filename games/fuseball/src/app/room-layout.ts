import { button, createRoomLayout, el } from "fuse-ui";
import type { GameRoom } from "./game-room.js";
import { withFlags, endpoints, app, party, social } from "./page-services.js";

export function mountRoomLayout(game: GameRoom) {
  // Until the first frame nothing of the room shows, so a room that turns out not to exist never offers its controls.
  const connecting = el("p", "Connecting to the room…", "fb-connecting"),
    closed = el("section", "", "fb-panel fb-closed"),
    closedRetry = button("TRY AGAIN", "fb-retry"),
    closedBack = el(
      "a",
      "BACK TO FUSEBALL",
      "fui-button-primary fb-closed-back",
    );
  closedBack.href = withFlags(endpoints.appUrl());
  closedRetry.onclick = () => location.reload();
  const closedActions = el("div", "", "fb-actions");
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
  const main = el("main", "", "fb-room");
  main.append(
    game.page.problem.element,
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
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  const roomLayout = createRoomLayout({
    autoSeat: !party,
    primaryAction: game.lobby.start,
    playerName: () => social.playerName(undefined) ?? undefined,
    slotColor: (slot) => (slot % 2 ? "#ff2e9d" : "#16e7ff"),
    slotLabel: (slot) => (slot % 2 ? "Pink" : "Cyan"),
    // A rider's row names the side already: the seat's own label is for the open ones.
    slotLabelOpenOnly: true,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: game.lobby.lobby,
    roster: game.lobby.roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: 2,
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
    layout: "configuration",
    modes: [game.lobby.modes.element],
    settings: [game.lobby.picker.element, game.lobby.seeds.element],
    actions: [game.lobby.lobbyNote, game.lobby.switchSide],
    // Back, Settings and START lead the room and stay there; the invitation, riders and arena scroll under them.
    actionsInHeader: true,
    extras: [game.lobby.tvOption],
    status: game.page.status.element,
    ...(game.access.solo
      ? { compact: true, heading: "Solo vs bots" }
      : { heading: "Room" }),
  });
  game.lobby.lobby.hidden = true;
  game.stage.stage.hidden = true;
  game.stage.controller.hidden = true;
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
    roomLayout,
    get over() {
      return over;
    },
    set over(value: typeof over) {
      over = value;
    },
    closed,
  };
}
