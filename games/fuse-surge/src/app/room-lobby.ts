import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createInviteCard,
  createNameEntry,
  createRoster,
  el,
} from "fuse-ui";
import { type Settings } from "../online/game.js";
import { seatName } from "../online/names.js";
import type { GameRoom } from "./game-room.js";
import {
  chosenSettings,
  party,
  endpoints,
  social,
  store,
  names,
  withFlags,
  remember,
} from "./page-services.js";
import { createSettingsPicker } from "./match-settings.js";
import { keyHelp } from "./game-header.js";

export function createRoomLobby(game: GameRoom) {
  // Lobby: the invitation and the riders on one side, the match settings and START on the other.
  let settings: Settings = chosenSettings();
  const lobby = el("section", "", "fs-lobby"),
    lobbyMain = el("div", "", "fs-panel"),
    lobbySide = el("aside", "", "fs-panel fs-lobby-side"),
    roster = createRoster({
      emptyText: "No riders yet",
      removeBot: {
        className: "fs-remove",
        onRemove: (id) =>
          game.network.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "fs-add-bot"),
    start = button("START MATCH", "fui-button-primary fs-start"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    tvLink = button("OPEN TV SCREEN", "fs-tv");
  if (!game.access.solo && !party) {
    const invite = createInviteCard({
      code: game.access.code,
      link: endpoints.appUrl(`?room=${game.access.code}`),
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
    });
    lobbyMain.append(invite.element);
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
  lobbyMain.append(
    el("h2", "RIDERS", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  addBot.onclick = () =>
    game.network.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () =>
    game.network.runtime.command({ type: "action", action: "start" });
  tvLink.onclick = () =>
    window.open(
      withFlags(endpoints.appUrl(`?room=${game.access.code}&display=1`)),
      "_blank",
    );
  const picker = createSettingsPicker((next) => {
    remember(next);
    game.network.runtime.command({
      type: "settings",
      settings: { ...next, display: settings.display },
    });
  });
  const lobbyActions = el("div", "", "fs-actions");
  lobbyActions.append(tvLink, start);
  lobbySide.append(
    el("h2", "MATCH", "fui-lobby-title"),
    picker.element,
    lobbyNote,
    lobbyActions,
    keyHelp(),
  );
  lobby.append(lobbyMain, lobbySide);
  return {
    nameEntry,
    lobby,
    start,
    roster,
    addBot,
    picker,
    lobbyNote,
    tvLink,
    lobbySide,
    get settings() {
      return settings;
    },
    set settings(value: typeof settings) {
      settings = value;
    },
  };
}
