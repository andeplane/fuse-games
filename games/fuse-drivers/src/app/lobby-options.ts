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
import { DEFAULT_SETTINGS, seatName } from "../game/index.js";
import { createRaceOptions } from "./race-options.js";
import { storeStadiumTheme } from "./arena/theme.js";
import type { GameRoom } from "./driving-room.js";
import {
  stadiumTheme,
  store,
  party,
  gameLink,
  names,
  social,
  chooseTheme,
} from "./page-services.js";

export function createLobbyOptions(game: GameRoom) {
  const lobbyNote = el("p", "", "fui-lobby-note");
  const roster = createRoster({ emptyText: "Nobody has joined yet" });
  const start = button("START RACE", "fui-button-primary");
  const addAI = button("Add AI");
  addAI.onclick = () =>
    game.network.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addAI),
    });
  let roomSettings = DEFAULT_SETTINGS;
  let requestedSettings: typeof DEFAULT_SETTINGS | undefined;
  function changeSettings(change: Partial<typeof DEFAULT_SETTINGS>) {
    const next = { ...(requestedSettings ?? roomSettings), ...change };
    if (!game.network.runtime.command({ type: "settings", settings: next }))
      return false;
    requestedSettings = next;
    raceOptions.update(next, true);
    return true;
  }
  const raceOptions = createRaceOptions(
    changeSettings,
    stadiumTheme,
    (theme) => {
      chooseTheme(theme);
      storeStadiumTheme(store, theme);
    },
  );
  const lobby = el("section", "", "fd-lobby");
  if (!game.access.solo && !party)
    lobby.append(
      createInviteCard({
        code: game.access.code,
        link: gameLink(`?room=${game.access.code}`),
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      }).element,
    );
  lobby.append(roster.element, start);
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates.
  const sharedTv = createSharedTvOption({
    className: "fd-tv-option",
    onChange: (display) => {
      const sent = changeSettings({ display });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(gameLink(`?room=${game.access.code}&display=1`), "_blank"),
  });

  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN THE GRID",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      game.network.runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  return {
    start,
    nameEntry,
    element: lobby,
    roster,
    addAI,
    raceOptions,
    lobbyNote,
    sharedTv,
    get requestedSettings() {
      return requestedSettings;
    },
    set requestedSettings(value: typeof requestedSettings) {
      requestedSettings = value;
    },
    get roomSettings() {
      return roomSettings;
    },
    set roomSettings(value: typeof roomSettings) {
      roomSettings = value;
    },
  };
}
