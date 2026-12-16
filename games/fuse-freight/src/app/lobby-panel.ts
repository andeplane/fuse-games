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
import { seatName } from "../online/names.js";
import { createBays } from "../render/illustrations.js";
import type { GameRoom } from "./depot-room.js";
import {
  store,
  names,
  withFlags,
  endpoints,
  make,
  onScreen,
  party,
  social,
} from "./page-services.js";
import { pictureCanvas, animations } from "./animation.js";

export function createLobbyPanel(game: GameRoom) {
  // Lobby.
  const lobby = el("section", "", "ff-lobby"),
    lobbyMain = el("div", "", "ff-lobby-main"),
    lobbySide = el("aside", "", "ff-lobby-side"),
    roster = createRoster({
      emptyText: "No drivers yet",
      removeBot: {
        className: "ff-remove",
        onRemove: (id) =>
          game.network.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "ff-add-bot"),
    start = button("START THE TRAINS ▶", "fui-button-primary ff-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates.
  const sharedTv = createSharedTvOption({
    className: "ff-tv-option",
    onChange: (display) => {
      const sent = game.network.runtime.command({
        type: "settings",
        settings: { ...game.settings.values, display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(
        withFlags(endpoints.appUrl(`?room=${game.access.code}&display=1`)),
        "_blank",
      ),
  });
  const bays = pictureCanvas(480, 190, "ff-bays");
  const bayPainter = createBays(bays.g, make);
  let bayState: { slot: number; taken: boolean; you: boolean }[] = [
    0, 1, 2, 3, 4,
  ].map((slot) => ({ slot, taken: false, you: false }));
  const baysShown = onScreen(bays.canvas);
  animations.add((now) => {
    if (lobby.hidden || !baysShown()) return;
    bays.g.setTransform(bays.ratio, 0, 0, bays.ratio, 0, 0);
    bayPainter.draw(bayState, now);
  });
  lobbyMain.append(bays.canvas);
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
  const rosterBox = el("div", "", "ff-roster");
  rosterBox.append(
    el("h2", "DRIVERS", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  lobbySide.append(rosterBox);
  addBot.onclick = () =>
    game.network.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () =>
    game.network.runtime.command({ type: "action", action: "start" });
  return {
    start,
    lobbyNote,
    lobbySide,
    element: lobby,
    lobbyMain,
    nameEntry,
    roster,
    addBot,
    sharedTv,
    get bayState() {
      return bayState;
    },
    set bayState(value: typeof bayState) {
      bayState = value;
    },
  };
}
