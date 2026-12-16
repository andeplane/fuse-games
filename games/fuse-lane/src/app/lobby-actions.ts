import QRCode from "qrcode";
import { createRoomLobby } from "./room-lobby.js";
import type { GameRoom } from "./online-session.js";
import { art, endpoints, social } from "./page-services.js";

export function createLobbyActions(game: GameRoom) {
  const lobby = createRoomLobby({
    art,
    code: game.access.code,
    link: endpoints.appUrl(`?room=${game.access.code}`),
    qr: (value) => QRCode.toDataURL(value, { margin: 1, width: 360 }),
    tv: game.access.display,
    status: game.notice.status.element,
    friends: social.friends,
    actions: {
      playerName: () => social.playerName(undefined) ?? undefined,
      move: (name, slot) =>
        game.network.runtime.command({ type: "join", name, slot }),
      addBot: (slot) =>
        game.network.runtime.command({ type: "bot", action: "add", slot }),
      removeBot: (id) =>
        game.network.runtime.command({ type: "bot", action: "remove", id }),
      start: () =>
        game.network.runtime.command({ type: "action", action: "start" }),
      goal: (goal) => game.network.runtime.setGoals([goal, goal, goal, goal]),
      level: (level) => game.settings.change({ level }),
      weekSeconds: (weekSeconds) => game.settings.change({ weekSeconds }),
      shared: (display) => game.settings.change({ display }),
      openTv: () =>
        window.open(
          endpoints.appUrl(`?room=${game.access.code}&display=1`),
          "_blank",
          "noopener",
        ),
    },
  });
  return lobby;
}
