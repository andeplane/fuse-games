import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createInviteCard,
  createNameEntry,
  createRoster,
  el,
} from "fuse-ui";
import { RANDOM } from "../engine/index.js";
import {
  DEFAULT_SETTINGS,
  settingsFor,
  type Settings,
} from "../online/game.js";
import { seatName } from "../online/names.js";
import { seedFromText } from "./session.js";
import type { GameRoom } from "./game-room.js";
import {
  store,
  names,
  party,
  endpoints,
  social,
  withFlags,
  mapKey,
  seedKey,
  chosenSeed,
  sizeKey,
} from "./page-services.js";
import {
  createMapPicker,
  createSeedPicker,
  createModePicker,
} from "./arena-settings.js";
import { keyHelp } from "./game-header.js";

export function createRoomLobby(game: GameRoom) {
  // Lobby: the invitation and the riders on one side, the arena and START on the other.
  let settings: Settings = { ...DEFAULT_SETTINGS };
  const lobby = el("section", "", "fb-lobby"),
    lobbyMain = el("div", "", "fb-panel"),
    lobbySide = el("aside", "", "fb-panel fb-lobby-side"),
    roster = createRoster({
      emptyText: "No riders yet",
      removeBot: {
        className: "fb-remove",
        onRemove: (id) =>
          game.network.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "fb-add-bot"),
    switchSide = button("SWITCH SIDE", "fb-switch-side"),
    start = button("START MATCH", "fui-button-primary fb-start"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    tvLink = button("OPEN TV SCREEN", "fb-tv");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  const tvOption = el("div", "", "fui-room-extra fb-tv-option"),
    tvLabel = el("label"),
    tvToggle = el("input");
  tvToggle.type = "checkbox";
  tvLabel.append(tvToggle, el("span", "Shared TV: phones are the controllers"));
  tvOption.append(tvLabel, tvLink);
  tvOption.hidden = true;
  tvToggle.onchange = () => {
    const sent = game.network.runtime.command({
      type: "settings",
      settings: { ...settings, display: tvToggle.checked },
    });
    // Refused (the room is not up yet, or this is no longer the host): the box goes back to what the room has.
    if (sent) store.setItem(names.shared, tvToggle.checked ? "1" : "0");
    else tvToggle.checked = settings.display;
  };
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
    switchSide,
  );
  switchSide.onclick = () => game.network.runtime.switchSide();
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
  const picker = createMapPicker((mapId) => {
    store.setItem(mapKey, mapId);
    game.network.runtime.command({
      type: "settings",
      settings: {
        ...settings,
        mapId,
        seed:
          mapId === RANDOM
            ? (seedFromText(store.getItem(seedKey)) ?? chosenSeed())
            : 0,
      },
    });
  });
  const seeds = createSeedPicker((seed) => {
    store.setItem(seedKey, String(seed));
    game.network.runtime.command({
      type: "settings",
      settings: { ...settings, seed },
    });
  });
  const modes = createModePicker((size) => {
    const next = settingsFor(settings, size);
    store.setItem(sizeKey, String(next.size));
    store.setItem(mapKey, next.mapId);
    game.network.runtime.command({ type: "settings", settings: next });
  });
  const lobbyActions = el("div", "", "fb-actions");
  lobbyActions.append(start);
  lobbySide.append(
    el("h2", "MODE", "fui-lobby-title"),
    modes.element,
    el("h2", "ARENA", "fui-lobby-title"),
    picker.element,
    seeds.element,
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
    modes,
    picker,
    seeds,
    lobbyNote,
    switchSide,
    tvOption,
    tvToggle,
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
