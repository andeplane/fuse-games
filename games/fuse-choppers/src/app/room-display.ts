import { pilotPosition } from "../render/pilots.js";
import { el } from "fuse-ui";
import { type View } from "../online/game.js";
import { PICKUP_COLORS, seatColor } from "../render/palette.js";
import { resultBar, resultReport } from "./result-report.js";
import { type Card, type Model } from "./presenter.js";
import type { FlightRoom } from "./room.js";
import type { FlightUI } from "./room-ui.js";

function pilotCards(host: FlightRoom, ui: FlightUI) {
  const { page, access } = host;
  const { portrait, setText } = page;
  const { cardsRow } = ui;
  // ---- the HUD ----
  const cards = new Map<string, Record<string, HTMLElement>>();
  const renderCards = (list: Card[]) => {
    for (const [id, card] of cards)
      if (!list.some((c) => c.id === id)) {
        card.root!.remove();
        cards.delete(id);
      }
    list.forEach((c) => {
      let card = cards.get(c.id);
      if (!card) {
        const root = el("article", "", "fc-card");
        card = {
          root,
          tag: el("b", "", "fc-card-tag"),
          name: el("span", "", "fc-card-name"),
          crowns: el("span", "", "fc-card-crowns"),
          dots: el("span", "", "fc-card-dots"),
          portrait: portrait(""),
        };
        root.append(
          card.portrait!,
          card.tag!,
          card.name!,
          card.crowns!,
          card.dots!,
        );
        for (let i = 0; i < 3; i++) card.dots!.append(el("i"));
        cards.set(c.id, card);
        cardsRow.append(root);
      }
      const root = card.root!;
      root.style.setProperty("--c", seatColor(c.slot));
      root.style.order = String(c.slot);
      card.portrait!.style.backgroundPosition = pilotPosition(
        access.avatars.get(c.id) ?? "",
        c.slot,
      );
      root.dataset.state = c.state;
      root.classList.toggle("you", c.you);
      root.classList.toggle("away", c.away);
      setText(card.tag!, c.tag);
      setText(card.name!, c.you ? `${c.name} (you)` : c.name);
      setText(card.crowns!, `♛ ${c.crowns}`);
      const lit = [
        ...c.effects
          .filter((e) => e !== "stun")
          .map((e) => PICKUP_COLORS[e as keyof typeof PICKUP_COLORS]),
      ];
      [...card.dots!.children].forEach((dot, i) =>
        (dot as HTMLElement).style.setProperty("--dot", lit[i] ?? ""),
      );
    });
  };
  return renderCards;
}
function showRoomScreen(
  host: FlightRoom,
  ui: FlightUI,
  next: Model,
  view: View,
) {
  const { page, access, display } = host;
  const { party } = page;
  const { connecting, main, lobby, nameEntry, stage, playScreen, controller } =
    ui;
  access.ownSeat = next.lobby.members.find((member) => member.you);
  access.avatars = new Map(view.seats.map((seat) => [seat.id, seat.avatarId]));
  connecting.hidden = true;
  main.dataset.screen = next.screen;
  main.dataset.stage = view.stage;
  lobby.hidden = next.screen !== "lobby";
  stage.hidden = next.screen !== "play";
  // The match fills a phone from its first countdown to its last round; the results and the lobby are tapped.
  playScreen.update(
    next.screen === "play" &&
      !display &&
      !next.result &&
      (view.stage === "running" || view.stage === "between"),
  );
  controller.hidden = next.screen !== "controller";
  nameEntry.form.hidden = !!party || !next.askName;
}
function showLobbySettings(
  host: FlightRoom,
  ui: FlightUI,
  next: Model,
  view: View,
) {
  const { page, display, solo, viewer } = host;
  const { setText } = page;
  const {
    lobbySide,
    roster,
    addBot,
    start,
    lobbyNote,
    sharedTv,
    showLift,
    showCombat,
    showPowerUps,
    showWins,
  } = ui;
  // Lobby.
  roster.update(
    next.lobby.members.map((member) => ({
      id: member.id,
      removableBot: next.lobby.removable.includes(member.id),
      slot: member.slot,
      // Alone with the bots there is nobody to tell apart from: the seat reads "You", not "You (you)".
      name: member.you && !solo ? `${member.name} (you)` : member.name,
      color: seatColor(member.slot),
      status: member.bot
        ? "AI PILOT"
        : member.connected
          ? `P${member.slot + 1}`
          : "OFFLINE",
    })),
  );
  addBot.hidden = !next.lobby.canAddBot;
  start.hidden = !next.lobby.showStart;
  start.disabled = !next.lobby.canStart;
  setText(lobbyNote, next.lobby.note);
  lobbyNote.hidden = !next.lobby.note;
  sharedTv.update(view.settings.display, viewer.host && !display && !solo);
  showLift(view.settings.lift, next.lobby.editable);
  showCombat(view.settings.combat, next.lobby.editable);
  showPowerUps(view.settings.powerUps, next.lobby.editable);
  showWins(view.settings.wins, next.lobby.editable);
  lobbySide.hidden = display;
}
function syncControlsGuide(
  host: FlightRoom,
  ui: FlightUI,
  next: Model,
  view: View,
) {
  const { page, display, viewer } = host;
  const { party, coarse, flightGuide } = page;
  const { menu, roundControls, screen, controller } = ui;
  const touchGuide = coarse() || next.screen === "controller";
  const guide = flightGuide(
    view.stage === "lobby" ? view.settings.lift : view.play.lift,
  );
  menu.update({
    controls: guide.controls,
    touchControls: guide.touchControls,
    canLobby: !party && viewer.host && view.stage !== "lobby" && !display,
    canLeave: !party,
    touch: touchGuide,
    spectator: display || !next.seated,
    display,
  });
  roundControls.update({
    controls: guide.controls,
    touchControls: guide.touchControls,
    round: view.round,
    visible: next.controlsVisible,
    touch: touchGuide,
    spectator: display || !next.seated,
    display,
  });
  const guideParent = next.screen === "controller" ? controller : screen;
  if (roundControls.element.parentElement !== guideParent)
    guideParent.append(roundControls.element);
}
function showFlightHud(
  host: FlightRoom,
  ui: FlightUI,
  renderCards: ReturnType<typeof pilotCards>,
  next: Model,
  view: View,
) {
  const { page } = host;
  const { setText } = page;
  const {
    timeValue,
    progress,
    roundLine,
    legend,
    banner,
    bannerTitle,
    bannerDetail,
    note,
  } = ui;
  // HUD.
  renderCards(next.cards);
  setText(timeValue, next.time);
  progress.style.width = `${(next.progress * 100).toFixed(1)}%`;
  setText(roundLine, next.round);
  banner.hidden = !next.banner;
  if (next.banner) {
    setText(bannerTitle, next.banner.title);
    setText(bannerDetail, next.banner.detail);
    banner.dataset.tone = next.banner.tone;
  }
  setText(note, next.note);
  note.hidden = !next.note;
  legend.classList.toggle("fc-legend-quiet", (view.world?.played ?? 0) > 600);
}
function showFlightControls(
  host: FlightRoom,
  ui: FlightUI,
  next: Model,
  view: View,
) {
  const { page, display } = host;
  const { setText, coarse } = page;
  const { touch, touchPads, controllerPads } = ui;
  // Touch pads: on touch screens, while this device flies.
  const thrust = view.play.lift === "thrust";
  touch.hidden = !(coarse() && next.flying && !display);
  for (const set of [touchPads, controllerPads]) {
    set.divePad.hidden = !thrust;
    setText(
      set.liftPad,
      thrust ? "▲ UP" : set === controllerPads ? "HOLD TO CLIMB" : "LIFT",
    );
  }
}
function showPhoneController(host: FlightRoom, ui: FlightUI, next: Model) {
  const { page } = host;
  const { setText } = page;
  const { controller, controllerName, controllerState } = ui;
  // The phone controller.
  const mine = next.cards.find((c) => c.you);
  if (mine) {
    controller.style.setProperty("--c", seatColor(mine.slot));
    setText(controllerName, `${mine.tag} · ${mine.name}`);
    setText(
      controllerState,
      next.banner?.title ??
        (mine.state === "crashed"
          ? "CRASHED"
          : mine.state === "escaped"
            ? "ESCAPED!"
            : mine.state === "out"
              ? "NEXT ROUND"
              : `♛ ${mine.crowns}`),
    );
  }
}
function showFlightResults(host: FlightRoom, ui: FlightUI, next: Model) {
  const { page } = host;
  const { social } = page;
  const { liveResults } = ui;
  // Result.
  const result = next.result;
  liveResults.render(result, {
    friends: social.friends,
    report: (result, friend) =>
      resultReport(result, { color: seatColor, friend }),
    bar: resultBar,
  });
}

export function roomDisplay(host: FlightRoom, ui: FlightUI) {
  const { page, access } = host;
  const { party, setText } = page;
  const { connecting, stage, playScreen, controller } = ui;
  const renderCards = pilotCards(host, ui);
  function render(next: Model, view: View) {
    if (access.over) return;
    access.model = next;
    if (party && (view.stage !== "running" || view.round !== 1)) {
      stage.hidden = controller.hidden = true;
      playScreen.update(false);
      connecting.hidden = false;
      setText(
        connecting,
        view.stage === "lobby" ? "Joining the Cup…" : "Confirming the round…",
      );
      return;
    }
    showRoomScreen(host, ui, next, view);
    showLobbySettings(host, ui, next, view);
    syncControlsGuide(host, ui, next, view);
    showFlightHud(host, ui, renderCards, next, view);
    showFlightControls(host, ui, next, view);
    showPhoneController(host, ui, next);
    showFlightResults(host, ui, next);
  }
  return render;
}
