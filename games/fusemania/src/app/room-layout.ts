import type { SongRoom } from "./room-screen.js";
import { createPlayScreen, el, button, createRoomLayout } from "fuse-ui";
import { CAPACITY } from "../engine/index.js";
import { slotColor } from "../render/palette.js";
import { app, social } from "./page-services.js";
import { connectionMessages } from "./room-status.js";

export function mountRoomLayout(roomApp: SongRoom) {
  // A phone's live song is the whole screen, the lanes reflowing to whichever way it is held.
  const playScreen = createPlayScreen({
    stage: roomApp.stage.element,
    onChange: () => roomApp.page.letGoAll(),
  });

  const hud = playHud(roomApp, playScreen);
  const controller = el("section", "", "fm-controller"),
    controllerHead = el("header", "", "fm-controller-head"),
    controllerName = el("b"),
    controllerState = el("span");

  controllerHead.append(controllerName, controllerState);

  const controllerResult = el("div", "", "fm-actions fm-controller-result"),
    controllerRematch = button("PLAY AGAIN", "fui-button-primary"),
    controllerLobby = button("SONG SELECT", "fui-button");

  controllerRematch.onclick = roomApp.stage.resultPrimary;

  controllerLobby.onclick = () =>
    roomApp.runtime.command({ type: "action", action: "lobby" });

  controllerResult.append(controllerLobby, controllerRematch);

  controller.append(
    controllerHead,
    controllerResult,
    roomApp.pads.controllerPads.row,
  );

  const { connecting, closed } = connectionMessages();

  const main = el("main", "", "fm-room");

  main.append(
    roomApp.page.problem.element,
    roomApp.stage.flash.element,
    connecting,
    closed,
    roomApp.lobby.nameEntry.form,
    roomApp.lobby.element,
    roomApp.stage.element,
    controller,
    roomApp.stage.results.element,
  );

  if (roomApp.page.top) app.replaceChildren(roomApp.page.top, main);
  else app.replaceChildren(main);

  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;

  const roomLayout = createRoomLayout({
    layout: "configuration",
    autoSeat: !roomApp.connection.party,
    primaryAction: roomApp.lobby.lobbyAction.element,
    playerName: () => social.playerName(undefined) ?? undefined,
    slotColor,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: roomApp.lobby.element,
    ...(roomApp.lobby.inviteCard ? { invite: roomApp.lobby.inviteCard } : {}),
    roster: roomApp.lobby.roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: CAPACITY,
    join: roomApp.lobby.nameEntry.form,
    // Seated already: any open seat is a move, and the lane's colour follows the seat.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        roomApp.runtime.command({ type: "join", name: ownSeat.name, slot });
    },
    addAI: roomApp.lobby.addBot,
    settings: [roomApp.lobby.options.room],
    headerActions: roomApp.lobby.lobbyBar.headerActions,
    modes: roomApp.lobby.lobbyBar.modes,
    actions: [roomApp.lobby.lobbyNote],
    extras: [roomApp.lobby.tvOption],
    status: roomApp.page.status.element,
    // Alone, the room is the song select, as the menu's own: no invitation and no row of empty seats.
    ...(roomApp.connection.solo
      ? { compact: true, heading: "Single player" }
      : { heading: "Room" }),
  });

  roomApp.lobby.element.hidden = true;

  roomApp.stage.element.hidden = true;

  controller.hidden = true;

  roomApp.lobby.nameEntry.form.hidden = true;

  let over = false;

  return {
    get over() {
      return over;
    },
    set over(value: typeof over) {
      over = value;
    },
    hud,
    roomLayout,
    controllerResult,
    controllerRematch,
    controllerLobby,
    connecting,
    main,
    controller,
    playScreen,
    measurePlayHud: hud.measurePlayHud,
    controllerName,
    controllerState,
    get ownSeat() {
      return ownSeat;
    },
    set ownSeat(value: typeof ownSeat) {
      ownSeat = value;
    },
    closed,
  };
}

const PAD_GUTTER_PX = 8;
function playHud(
  roomApp: SongRoom,
  playScreen: ReturnType<typeof createPlayScreen>,
) {
  const menuButton = roomApp.page.top?.querySelector(".fui-top-bar-toggle");

  const touchLandscape = matchMedia("(orientation: landscape)");

  let sideInset = 0;

  let topInset = 0;

  const leftPad = roomApp.pads.touch.row.querySelector(".fm-pad-0");

  const rightPad = roomApp.pads.touch.row.querySelector(".fm-pad-3");

  const titleInsets = { left: 0, right: 0 };

  function measurePlayHud() {
    sideInset = topInset = titleInsets.left = titleInsets.right = 0;
    if (playScreen.mode() === "off") return;
    const field = roomApp.stage.canvas.getBoundingClientRect();
    const menuBox = menuButton?.getBoundingClientRect();
    const pauseBox = roomApp.stage.pauseButton.hidden
      ? undefined
      : roomApp.stage.pauseButton.getBoundingClientRect();
    if (menuBox) titleInsets.right = Math.max(0, field.right - menuBox.left);
    if (pauseBox) titleInsets.left = Math.max(0, pauseBox.right - field.left);
    if (!touchLandscape.matches)
      topInset = Math.max(
        0,
        Math.max(menuBox?.bottom ?? 0, pauseBox?.bottom ?? 0) - field.top,
      );
    if (
      touchLandscape.matches &&
      !roomApp.pads.touch.row.hidden &&
      leftPad &&
      rightPad
    )
      sideInset =
        PAD_GUTTER_PX +
        Math.max(
          leftPad.getBoundingClientRect().right - field.left,
          field.right - rightPad.getBoundingClientRect().left,
        );
  }

  return {
    measurePlayHud,
    get sideInset() {
      return sideInset;
    },
    get topInset() {
      return topInset;
    },
    titleInsets,
  };
}
