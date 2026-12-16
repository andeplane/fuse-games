import {
  createPlayScreen,
  button,
  createGameMenu,
  createNotice,
  createLiveResults,
  createResultsScreen,
  createRoomLayout,
  createRoundControls,
  el,
} from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { teamOfSlot } from "../online/game.js";
import { sideColor } from "../render/palette.js";
import { HeldControls } from "./controls.js";
import type { Page } from "./page.js";
import type { RoomContext } from "./room-context.js";
import { GUIDE, QUICK_GUIDE } from "./choices.js";
import { pads } from "./play-input.js";
import { buildLobby } from "./lobby.js";

export type RoomScreens = ReturnType<typeof mountRoom>;

export function mountRoom(
  page: Page,
  context: RoomContext,
  resetInput: () => void,
) {
  const { social, party, header, app, endpoints, withFlags } = page;
  const { viewer, state, readRuntime } = context;
  const { solo } = viewer;
  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a match is on the screen (a link that
  // is retrying or a player who lags is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "fv-status" }),
    live = createNotice({ className: "fv-live" }),
    problem = createNotice({ className: "fv-alert" });
  problem.element.setAttribute("role", "alert");
  const say = (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      live.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
      live.show(text, "info");
    }
  };
  const controls = new HeldControls((bits) => readRuntime().input(bits));
  /** Lets go of every key, pad and button: a menu opened, or the page lost focus. */
  let letGoAll = () => controls.clear();
  const menu = createGameMenu({
    ...GUIDE,
    onLobby: () => readRuntime().command({ type: "action", action: "lobby" }),
    onLeave: () => {
      readRuntime().stop();
      location.href = withFlags(endpoints.appUrl());
    },
    onOpenChange: (open) => {
      if (open) letGoAll();
    },
  });
  const roundControls = createRoundControls(QUICK_GUIDE);
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a match is on.
  const top = header([live.element, menu.element], (open) => {
    if (open) {
      letGoAll();
      resetInput();
    }
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));
  const lobbyParts = buildLobby(page, context);
  const {
    lobby,
    start,
    nameEntry,
    guide,
    roster,
    addBot,
    modePicker,
    scoringPicker,
    botTitle,
    botPicker,
    lobbyNote,
    howToPlay,
    tvOption,
  } = lobbyParts;
  // The court: who is playing, the canvas and the result card.
  const stage = el("section", "", "fv-stage"),
    sidesRow = el("div", "", "fv-sides"),
    sideNodes = [0, 1].map((slot) => {
      const node = el("span", "", "fv-side");
      node.style.setProperty("--c", sideColor(slot));
      return node;
    }),
    scoringName = el("small", "", "fv-scoring-name"),
    screen = el("div", "", "fv-screen"),
    canvas = el("canvas", "", "fv-canvas"),
    note = el("p", "", "fv-note");
  sidesRow.append(sideNodes[0]!, scoringName, sideNodes[1]!);
  // The result: the shared results screen over the court.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => {
      readRuntime().stop();
      location.href = withFlags(endpoints.appUrl());
    },
    backText: "Leave",
    onAction: (id) =>
      readRuntime().command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  screen.append(canvas, roundControls.element);

  const { row: touch, set: touchPads } = pads("fv-touch", controls),
    controllerPads = pads("fv-controller-pads", controls);
  letGoAll = () => {
    touchPads.release();
    controllerPads.set.release();
    controls.clear();
  };
  stage.append(sidesRow, screen, note, touch);
  // A phone's live rally is the whole screen; the wide court is drawn turned when the phone is upright.
  let fullCourt = false;
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: (mode) => {
      fullCourt = mode !== "off";
      letGoAll();
    },
  });

  const controller = el("section", "", "fv-controller"),
    controllerHead = el("header", "", "fv-controller-head"),
    controllerName = el("b"),
    controllerState = el("span");
  controllerHead.append(controllerName, controllerState);
  const controllerResult = el("div", "", "fv-actions fv-controller-result"),
    controllerRematch = button("REMATCH", "fui-button-primary"),
    controllerLobby = button("LOBBY");
  controllerRematch.onclick = () =>
    readRuntime().command({ type: "action", action: "rematch" });
  controllerLobby.onclick = () =>
    readRuntime().command({ type: "action", action: "lobby" });
  controllerResult.append(controllerLobby, controllerRematch);
  controller.append(controllerHead, controllerResult, controllerPads.row);

  const connecting = el("p", "Connecting to the room…", "fv-connecting"),
    closed = el("section", "", "fv-panel fv-closed"),
    closedRetry = button("TRY AGAIN", "fv-retry"),
    closedBack = el(
      "a",
      "BACK TO FUSE VOLLEY",
      "fui-button-primary fv-closed-back",
    );
  closedBack.href = withFlags(endpoints.appUrl());
  closedRetry.onclick = () => location.reload();
  const closedActions = el("div", "", "fv-actions");
  closedActions.append(closedRetry, closedBack);
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Try again, start a new one, or play solo.",
    ),
    closedActions,
  );
  closed.hidden = true;
  const main = el("main", "", "fv-room");
  main.append(
    problem.element,
    connecting,
    closed,
    nameEntry.form,
    lobby,
    stage,
    controller,
    results.element,
    guide.dialog,
  );
  app.replaceChildren(top, main);
  if (party) top.remove();
  const roomLayout = createRoomLayout({
    autoSeat: !party,
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    slotColor: (slot) => sideColor(teamOfSlot(slot, state.settings.format)),
    slotLabel: (slot) =>
      ["Cyan", "Pink", "Lime"][teamOfSlot(slot, state.settings.format)]!,
    // A player's row names the team already: the seat's own label is for the open ones.
    slotLabelOpenOnly: true,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: 2,
    join: nameEntry.form,
    // Seated already: any open seat is a move, and the team follows the seat.
    ownSlot: () => state.ownSeat?.slot,
    onMove: (slot) => {
      if (state.ownSeat)
        readRuntime().command({ type: "join", name: state.ownSeat.name, slot });
    },
    addAI: addBot,
    layout: "configuration",
    modes: [modePicker.element],
    settings: [scoringPicker.element, botTitle, botPicker.element],
    actions: [lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation, players and rules scroll under them.
    actionsInHeader: true,
    headerActions: [howToPlay],
    extras: [tvOption],
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo vs bots" }
      : { heading: "Room" }),
  });
  lobby.hidden = true;
  stage.hidden = true;
  controller.hidden = true;
  nameEntry.form.hidden = true;
  return {
    ...lobbyParts,
    say,
    controls,
    menu,
    roundControls,
    modalOpen,
    letGoAll,
    stage,
    sideNodes,
    scoringName,
    screen,
    canvas,
    note,
    liveResults,
    touch,
    touchPads,
    controllerPads,
    fullCourt: () => fullCourt,
    playScreen,
    controller,
    controllerName,
    controllerState,
    controllerResult,
    connecting,
    closed,
    main,
    roomLayout,
  };
}
