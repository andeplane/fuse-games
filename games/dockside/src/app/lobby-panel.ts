import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createInviteCard,
  createNameEntry,
  createRoster,
  createSharedTvOption,
  el,
} from "fuse-ui";
import { seatName } from "../game/index.js";
import type { GameRoom } from "./dockside-room.js";
import { store, names, localUrl, endpoints, social } from "./page-services.js";

export function createLobbyPanel(game: GameRoom) {
  // Lobby: invitation, roster with bot controls, name entry, start.
  const lobby = el("section", "", "dockside-lobby"),
    roster = createRoster({
      emptyText: "Nobody has joined yet",
      removeBot: {
        className: "dockside-remove",
        onRemove: (id) =>
          game.network.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "dockside-add-bot"),
    start = button("START MATCH", "fui-button-primary dockside-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates, once the room has taken it.
  const sharedTv = createSharedTvOption({
    className: "dockside-tv-option",
    onChange: (display) => {
      const sent = game.network.runtime.command({
        type: "settings",
        settings: { ...game.network.roomSettings, display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(
        localUrl(`?room=${game.access.code}&display=1`),
        "_blank",
        "noopener",
      ),
  });
  const link = endpoints.appUrl(`?room=${game.access.code}`);
  if (!game.access.solo) {
    const invite = createInviteCard({
      code: game.access.code,
      link,
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
    });
    lobby.append(invite.element);
  }
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      game.network.runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  lobby.append(roster.element);
  addBot.onclick = () =>
    game.network.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () =>
    game.network.runtime.command({ type: "action", action: "start" });
  return {
    nameEntry,
    element: lobby,
    start,
    roster,
    addBot,
    lobbyNote,
    sharedTv,
  };
}
