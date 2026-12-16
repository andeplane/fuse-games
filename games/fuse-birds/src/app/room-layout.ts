import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createHowToPlay,
  createInviteCard,
  createNameEntry,
  createLiveResults,
  createPlayScreen,
  createResultsScreen,
  createRoomLayout,
  createRoster,
  createSharedTvOption,
  el,
} from "fuse-ui";
import { createGameMenu, createTopBar } from "fuse-ui";
import { seatName } from "../online/game.js";
import type { Session } from "../online/runtime.js";
import { storageKeys } from "./session.js";
import {
  GAME,
  app,
  audio,
  masterSound,
  muted,
  brand,
  portal,
  social,
  store,
  endpoints,
  playerName,
  notice,
  BIRDS_GUIDE,
} from "./site.js";

interface RoomActions {
  command: Session["command"];
  leave(): void;
  cancel(): void;
  menuChanged(open: boolean): void;
}

export interface RoomOptions {
  code: string;
  display: boolean;
  solo: boolean;
  practice: boolean;
}

export function mountRoom(
  { code, display, solo, practice }: RoomOptions,
  actions: RoomActions,
) {
  const page = el("main", "", "birds-room"),
    header = el("header", "", "birds-top"),
    message = notice("Connecting…");
  // The room's state is one line: at the lobby's foot while the room waits, under the bar during a battle, where
  // it also says what a turn did. What went wrong is said apart from it, above the room.
  const status = notice("Connecting…"),
    problem = el("p", "", "birds-alert");
  status.classList.add("birds-status");
  problem.setAttribute("role", "alert");
  problem.hidden = true;
  // Removed from the room or the room gone: nothing that arrives afterwards may take that off the screen.
  let over = false;
  const say = (text: string) => {
    if (over) return;
    problem.hidden = true;
    message.textContent = status.textContent = text;
  };
  const fail = (text: string, last = false) => {
    if (over) return;
    over = last;
    message.textContent = status.textContent = "";
    problem.textContent = text;
    problem.hidden = false;
  };
  const retry = button("RETRY");
  retry.hidden = practice || solo;
  retry.onclick = () => location.reload();
  // The shared game menu, as in every game: Back to game, Controls, the host's Back to lobby during a battle and
  // everyone's Main menu.
  const gameMenu = createGameMenu({
    ...BIRDS_GUIDE,
    onLobby: () => actions.command({ type: "action", action: "lobby" }),
    onLeave: () => actions.leave(),
  });
  const coarse = () => matchMedia("(pointer: coarse)").matches;
  gameMenu.update({ canLobby: false, touch: coarse() });
  const group = (label: string, content: HTMLElement) => {
    const toggle = button(label);
    content.dataset.fuiMenuContent = "";
    content.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.onclick = () => {
      content.hidden = !content.hidden;
      toggle.setAttribute("aria-expanded", String(!content.hidden));
    };
    return [toggle, content];
  };
  const socialGroup = group("Community", social.element());
  page.addEventListener("pointerdown", () => audio.unlock());
  // The room's code is on its invitation: the bar holds the brand, the battle's line and the menu.
  header.append(
    portal(),
    brand(),
    message,
    gameMenu.element,
    retry,
    ...socialGroup,
  );
  createTopBar({
    element: header,
    gameId: GAME,
    sound: masterSound,
    onOpenChange: actions.menuChanged,
  });
  const lobby = el("section", "", "birds-lobby"),
    roster = createRoster({ emptyText: "No birds yet" }),
    start = button("START BATTLE", "fui-button-primary");
  roster.element.classList.add("birds-roster");
  const lobbyNote = el(
    "p",
    "Invite at least one friend to start.",
    "fui-lobby-note",
  );
  const invite = createInviteCard({
    code,
    link: endpoints.appUrl(`?room=${code}`),
    qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 300 }),
  });
  const nameEntry = createNameEntry({
    initial: playerName() ?? "",
    normalize: (raw) => seatName(raw) ?? "",
    buttonText: "JOIN BATTLE",
    onSubmit(name) {
      store.set(storageKeys.name, name);
      actions.command({
        type: "join",
        slot: requestedRoomSlot(nameEntry.form),
        name,
        avatarId: "owl",
      });
    },
  });
  nameEntry.form.hidden = true;
  lobby.append(
    invite.element,
    nameEntry.form,
    roster.element,
    lobbyNote,
    start,
  );
  const board = el("section", "", "birds-board"),
    canvas = el("canvas"),
    scorebar = el("div", "", "birds-scorebar"),
    turn = el("div", "", "birds-turn");
  canvas.setAttribute(
    "aria-label",
    "Battlefield. Drag your bird backwards to aim, then release to fire. Drag elsewhere to pan. Pinch or scroll to zoom.",
  );
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-description",
    "Keyboard: I/K aim up/down, J/L aim left/right, Shift adjusts faster, Enter fires, Escape cancels. Plus/minus zoom.",
  );
  canvas.title = canvas.getAttribute("aria-description")!;
  const sky = el("div", "", "birds-canvas");
  sky.append(canvas);
  const overlay = el("section", "", "birds-overlay"),
    overlayTitle = el("h2"),
    overlayText = el("p"),
    rematch = button("NEW ROUND", "fui-button-primary"),
    toLobby = button("LOBBY");
  overlay.append(overlayTitle, overlayText, rematch, toLobby);
  // A finished battle: the shared results screen over the page, on the TV and the phones alike.
  const results = createResultsScreen({
    document,
    onBack: () => actions.leave(),
    backText: "Leave",
    onAction: (id) =>
      actions.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  const cameraBar = el("div", "", "birds-camera"),
    zoomIn = button("+"),
    zoomOut = button("−"),
    recenter = button("MY BIRD"),
    full = button("FULL MAP"),
    zoomLabel = el("output", "100%", "birds-zoom");
  zoomLabel.setAttribute("aria-label", "Map zoom");
  zoomIn.setAttribute("aria-label", "Zoom in");
  zoomOut.setAttribute("aria-label", "Zoom out");
  cameraBar.append(recenter, zoomOut, zoomLabel, zoomIn, full);
  const footer = el("footer", "", "birds-controls"),
    weapons = el("div", "", "birds-weapons"),
    pebble = button("", "birds-weapon"),
    scatter = button("", "birds-weapon");
  const pebbleCount = el("b", "∞"),
    scatterCount = el("b", "×3");
  pebble.append(
    el("span", "●", "birds-pebble-icon"),
    el("span", "PEBBLE"),
    pebbleCount,
  );
  scatter.append(
    el("span", "✹", "birds-scatter-icon"),
    el("span", "SCATTER BOMB"),
    scatterCount,
  );
  weapons.append(pebble, scatter);
  const turnActions = el("div", "", "birds-turn-actions"),
    pass = button("PASS");
  turnActions.append(pass);
  const hint = el(
    "p",
    "Pull your bird backwards. Release to fire. Pinch to zoom.",
    "birds-hint",
  );
  const outcome = notice("");
  outcome.hidden = true;
  const shotFeedback = (text: string) => {
    outcome.textContent = text;
    outcome.hidden = !text;
  };
  footer.append(weapons, turnActions, hint, outcome);
  board.append(scorebar, turn, sky, overlay, cameraBar, footer);
  board.hidden = true;
  // A phone's live battle is the whole screen. The islands are a wide picture the camera opens on whole, so an upright
  // phone draws the battle turned rather than as a strip across its middle.
  const playScreen = createPlayScreen({
    stage: board,
    wide: true,
    onChange: () => actions.cancel(),
  });
  page.append(header, problem, lobby, board, results.element);
  app.replaceChildren(page);
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates.
  const sharedTv = createSharedTvOption({
    className: "birds-tv-option",
    onChange: (display) => {
      const sent = actions.command({ type: "settings", settings: { display } });
      if (sent) store.set(storageKeys.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(
        endpoints.appUrl(`?room=${code}&display=1${muted ? "&mute" : ""}`),
        "_blank",
        "noopener",
      ),
  });
  const howToPlay = createHowToPlay(BIRDS_GUIDE);
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  const addAI = button("Add AI");
  addAI.onclick = () =>
    actions.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addAI),
    });
  createRoomLayout({
    compact: solo,
    addAI: solo ? addAI : undefined,
    // Seated already: any open seat is a move, and the bird's colour follows it.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        actions.command({
          type: "join",
          slot,
          name: ownSeat.name,
          avatarId: "owl",
        });
    },
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    invite: invite.element,
    roster,
    // ADD FRIEND on a bird's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: 5,
    join: nameEntry.form,
    settings: [howToPlay],
    actions: [lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the birds scroll under them.
    actionsInHeader: true,
    extras: solo ? [] : [sharedTv.element],
    status,
    heading: solo ? "Solo battle" : "Room",
  });
  page.classList.toggle("birds-tv", display);
  return {
    page,
    say,
    fail,
    retry,
    gameMenu,
    coarse,
    lobby,
    roster,
    start,
    lobbyNote,
    nameEntry,
    board,
    canvas,
    scorebar,
    turn,
    overlay,
    overlayTitle,
    overlayText,
    rematch,
    toLobby,
    results,
    liveResults,
    cameraBar,
    zoomIn,
    zoomOut,
    recenter,
    full,
    zoomLabel,
    pebble,
    scatter,
    pebbleCount,
    scatterCount,
    turnActions,
    pass,
    hint,
    shotFeedback,
    playScreen,
    sharedTv,
    setOwnSeat(seat: typeof ownSeat) {
      ownSeat = seat;
    },
  };
}

export type RoomElements = ReturnType<typeof mountRoom>;
