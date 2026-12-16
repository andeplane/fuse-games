import {
  createHowToPlay,
  requestedRoomSlot,
  button,
  createDialog,
  createInviteCard,
  createNameEntry,
  createRoster,
  el,
} from "fuse-ui";
import { seatName } from "../online/names.js";
import type { Page } from "./page.js";
import type { RoomContext } from "./room-context.js";
import {
  GUIDE,
  createScoringPicker,
  createModePicker,
  createBotPicker,
} from "./choices.js";
import QRCode from "qrcode";

export function buildLobby(
  page: Page,
  { viewer, state, code, readRuntime }: RoomContext,
) {
  const {
    party,
    endpoints,
    store,
    names,
    social,
    withFlags,
    scoringKey,
    formatKey,
    botKey,
  } = page;
  const { solo } = viewer;
  const lobby = el("section", "", "fv-lobby"),
    lobbyMain = el("div", "", "fv-panel"),
    lobbySide = el("aside", "", "fv-panel fv-lobby-side"),
    roster = createRoster({
      emptyText: "No players yet",
      removeBot: {
        className: "fv-remove",
        onRemove: (id) =>
          readRuntime().command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "fv-add-bot"),
    start = button("START MATCH", "fui-button-primary fv-start"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    tvLink = button("OPEN TV SCREEN", "fv-tv");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  const tvOption = el("div", "", "fui-room-extra fv-tv-option"),
    tvLabel = el("label"),
    tvToggle = el("input");
  tvToggle.type = "checkbox";
  tvLabel.append(tvToggle, el("span", "Shared TV: phones are the controllers"));
  tvOption.append(tvLabel, tvLink);
  tvOption.hidden = true;
  tvToggle.onchange = () => {
    const sent = readRuntime().command({
      type: "settings",
      settings: { ...state.settings, display: tvToggle.checked },
    });
    // Refused (the room is not up yet, or this is no longer the host): the box goes back to what the room has.
    if (sent) store.setItem(names.shared, tvToggle.checked ? "1" : "0");
    else tvToggle.checked = state.settings.display;
  };
  if (!solo && !party) {
    const invite = createInviteCard({
      code,
      link: endpoints.appUrl(`?room=${code}`),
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
      readRuntime().command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  lobbyMain.append(
    el("h2", "PLAYERS", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  addBot.onclick = () =>
    readRuntime().command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () => {
    // Two or three a side starts with whoever is seated: bots take the empty seats first, in the same tick as the start.
    for (let i = 0; i < (state.model?.lobby.fill ?? 0); i++)
      readRuntime().command({ type: "bot", action: "add" });
    readRuntime().command({ type: "action", action: "start" });
  };
  tvLink.onclick = () =>
    window.open(
      withFlags(endpoints.appUrl(`?room=${code}&display=1`)),
      "_blank",
    );
  const scoringPicker = createScoringPicker((scoring) => {
    store.setItem(scoringKey, scoring);
    readRuntime().command({
      type: "settings",
      settings: { ...state.settings, scoring },
    });
  });
  const modePicker = createModePicker((format) => {
    store.setItem(formatKey, format);
    readRuntime().command({
      type: "settings",
      settings: { ...state.settings, format },
    });
  });
  const botPicker = createBotPicker((bot) => {
    store.setItem(botKey, String(bot));
    readRuntime().command({
      type: "settings",
      settings: { ...state.settings, bot },
    });
  });
  const botTitle = el("h2", "BOT LEVEL", "fui-lobby-title");
  const lobbyActions = el("div", "", "fv-actions");
  lobbyActions.append(start);
  lobbySide.append(
    el("h2", "PLAYERS", "fui-lobby-title"),
    modePicker.element,
    el("h2", "SCORING", "fui-lobby-title"),
    scoringPicker.element,
    botTitle,
    botPicker.element,
    lobbyNote,
    lobbyActions,
  );
  lobby.append(lobbyMain, lobbySide);
  const howToPlay = button("How to play", "fv-room-help");
  const guide = createDialog({
    title: "How to play",
    classes: { root: "fui-menu-dialog" },
  });
  howToPlay.setAttribute("aria-haspopup", "dialog");
  howToPlay.onclick = () => guide.dialog.showModal();
  guide.body.append(createHowToPlay(GUIDE));
  return {
    lobby,
    lobbySide,
    roster,
    addBot,
    start,
    lobbyNote,
    tvLink,
    tvOption,
    tvToggle,
    nameEntry,
    scoringPicker,
    modePicker,
    botPicker,
    botTitle,
    howToPlay,
    guide,
  };
}
