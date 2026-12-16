import { createRoomLayout, el } from "fuse-ui";
import { type View } from "../online/game.js";
import { SEAT_COLORS } from "../render/seat-colors.js";
import { partyLabel, type Model } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import { social, app, setText } from "./page-services.js";
import type { RoomPage } from "./room-page.js";
import { createRoomBar } from "./room-bar.js";
import { createStage } from "./room-stage.js";
import { createLobby } from "./room-lobby.js";
import { createEntry } from "./room-entry.js";
import { createPads } from "./room-pads.js";
import { createLayout } from "./room-layout.js";

export function createScreens(page: RoomPage, portrait: MediaQueryList) {
  const { solo, display, controls } = page;
  const bar = createRoomBar(page);
  const {
    say,
    status,
    problem,
    audio,
    menu,
    tvInvite,
    roundControls,
    modalOpen,
    top,
    syncControlsGuide,
  } = bar;
  const {
    lobby,
    roster,
    addBot,
    picker,
    blurb,
    lobbyNote,
    sharedTv,
    start,
    showLobbyRoster,
  } = createLobby(page);
  const board = createStage(page);
  const { canvas, note, stage, screen, card, results, showCard, liveResults } =
    board;
  const pads = createPads(page, bar, board);
  const {
    controller,
    placePads,
    controllerCenter,
    controllerNote,
    showController,
    touch,
  } = pads;
  const { nameEntry, closed, connecting } = createEntry(page);
  const main = el("main", "", "fa-room");
  main.tabIndex = -1;
  main.append(
    problem.element,
    connecting,
    closed,
    nameEntry.form,
    lobby,
    stage,
    controller,
    results.element,
  );
  app.replaceChildren(top, main, roundControls.element);
  createRoomLayout({
    // Seated already: any open seat is a move. The hero is the player's own pick, and goes along.
    ownSlot: () => page.ownSeat?.slot,
    onMove: (slot) => {
      if (page.ownSeat)
        page.runtime.command({ type: "join", name: page.ownSeat.name, slot });
    },
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    capacity: 5,
    join: nameEntry.form,
    // ADD FRIEND on a hero's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    addAI: addBot,
    settings: [picker.element, blurb],
    actions: [lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the heroes scroll under them.
    actionsInHeader: true,
    extras: [sharedTv.element],
    status: status.element,
    ...(solo ? { compact: true, heading: "Solo run" } : { heading: "Room" }),
  });
  // SoloOpening holds the first few frames. Keep the transferred scene
  // visible while waiting for the hero picker, with its controls inactive.
  lobby.hidden = !solo;
  lobby.inert = solo;
  connecting.hidden = solo;
  start.hidden = true;
  for (const part of [closed, nameEntry.form, stage, controller, tvInvite])
    part.hidden = true;
  const { letGo, playScreen, showPhase } = createLayout(
    page,
    portrait,
    bar,
    board,
    pads,
  );
  function showRoomScreen(next: Model, view: View) {
    connecting.hidden = true;
    lobby.inert = false;
    main.dataset.screen = next.screen;
    main.dataset.stage = view.stage;
    main.dataset.hero = next.hero ?? "";
    main.dataset.playing = String(next.playing);
    const party = partyLabel(next.members);
    if (canvas.getAttribute("aria-label") !== party)
      canvas.setAttribute("aria-label", party);
    lobby.hidden = next.screen !== "lobby";
    stage.hidden = next.screen !== "play";
    nameEntry.form.hidden = !next.askName;
  }

  function showNotes(next: Model) {
    for (const line of [lobbyNote, note, controllerNote]) {
      setText(line, next.note);
      line.hidden = !next.note;
    }
  }

  function showSharedScreen(next: Model) {
    // The shared screen: the host's choice follows the room, and the TV shows its QR code.
    sharedTv.update(next.shared, next.canShare);
    tvInvite.hidden = !next.invite;
    showController(next);
  }

  function showGameControls(next: Model, view: View) {
    // The pads and the card go where this screen shows them: on the phone's controller, or over the game.
    placePads(next.screen === "controller");
    const cardHome = next.screen === "controller" ? controllerCenter : screen;
    if (card.parentElement !== cardHome) cardHome.append(card);
    // The picture fills a phone from the run's first stage to its end; the lobby and the results are tapped.
    playScreen.update(
      next.screen === "play" &&
        !display &&
        !next.result &&
        (view.stage === "running" || view.stage === "between"),
    );
    touch.hidden =
      !next.pads ||
      next.screen !== "play" ||
      !(view.stage === "running" || !!view.world?.camp);
  }

  function showRunStatus(next: Model, view: View) {
    showCard(next.card);
    // What holds the game: the stage flow's card, or the run's end.
    main.dataset.card = next.card?.kind ?? next.result?.kind ?? "";
    const result = next.result;
    liveResults.render(result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (slot) => SEAT_COLORS[slot % SEAT_COLORS.length]!,
          friend,
        }),
      bar: resultBar,
    });
    showPhase(view);
  }
  function render(next: Model, view: View) {
    if (page.over) return;
    page.model = next;
    page.tick = view.logTick;
    showRoomScreen(next, view);
    syncControlsGuide(next, view);
    showLobbyRoster(next, view);
    showNotes(next);
    showSharedScreen(next);
    showGameControls(next, view);
    showRunStatus(next, view);
  }
  function end() {
    say("Room ended", "error");
    page.over = true;
    playScreen.destroy();
    audio.stop();
    controls.close();
    menu.close();
    menu.update({ canLobby: false });
    roundControls.update({ round: "ended", visible: false });
    for (const part of [
      connecting,
      nameEntry.form,
      lobby,
      stage,
      controller,
      tvInvite,
    ])
      part.hidden = true;
    document.body.classList.remove("fa-phone");
    closed.hidden = false;
  }

  return { main, menu, modalOpen, render, audio, say, end, letGo };
}
