import { createArenaCamera } from "./arena-camera.js";
import { createArenaTouch } from "./arena-touch.js";
import { createRoomLayout, el } from "fuse-ui";
import { ROOM_CAPACITY, slotColor, slotLabel } from "./room-model.js";
import type { GameRoom } from "./room.js";
import { app, party, social } from "./page-services.js";
import { howToPlay } from "./play-guide.js";
import { demoBackground } from "./landing.js";

export function createArenaLayout(game: GameRoom) {
  const main = el("main", "", "kf-room");
  if (game.access.lesson) main.dataset.lesson = game.access.lesson.id;
  main.tabIndex = -1;
  main.append(
    game.menu.problem.element,
    game.admission.nameEntry.form,
    game.lobby.element,
    game.arena.element,
    game.arena.results.element,
  );
  app.replaceChildren(game.sound.top, main);
  if (party) game.sound.top.remove();
  // The shared room: the invitation and the game settings on the left, the six numbered seats on the right. The
  // layout moves the page's own controls; the commands, permissions and validation stay here.
  const roomLayout = createRoomLayout({
    autoSeat: !party,
    primaryAction: game.lobby.start,
    element: game.lobby.element,
    title: "PLAYERS",
    roster: game.lobby.roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: ROOM_CAPACITY,
    join: game.admission.nameEntry.form,
    settings: [game.lobby.settingsBox, game.lobby.settingsLine],
    actions: [
      game.lobby.roleLegend,
      game.lobby.watchers,
      game.lobby.takeSeat,
      game.lobby.lobbyNote,
      game.menu.tipBox,
      howToPlay(),
    ],
    // Back, Settings and START lead the room and stay there; the invitation and the seats scroll under them.
    actionsInHeader: true,
    extras: [game.lobby.tvOption],
    status: game.menu.status.element,
    // Alone with the bots there is no invitation, and each of the six seats is a role to choose: all of them show.
    ...(game.access.solo
      ? {
          compact: true,
          compactShowsEverySeat: true,
          heading: "Solo vs bots",
        }
      : { heading: "Room" }),
    background: demoBackground,
    slotColor,
    slotLabel,
    playerName: () => social.playerName(undefined) ?? undefined,
  });
  game.arena.element.hidden = true;
  game.admission.nameEntry.form.hidden = true;
  game.lobby.element.hidden = !!party;
  const { driver } = createArenaCamera(game);
  const { playScreen } = createArenaTouch(game);
  return { main, roomLayout, driver, playScreen };
}
