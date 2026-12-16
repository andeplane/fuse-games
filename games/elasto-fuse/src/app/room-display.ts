import { el } from "fuse-ui";
import { CAPACITY } from "../engine/tuning.js";
import { type View } from "../online/game.js";
import { slotColor, slotName } from "../render/palette.js";
import { type Model, type Row } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import type { LiveRoom } from "./room.js";
import type { RoomUI } from "./room-ui.js";
import type { RoomFrame } from "./room-frame.js";

const rowNode = (row: Row) => {
  const node = el("li", "", row.you ? "you" : "");
  node.style.setProperty("--c", slotColor(row.slot));
  node.append(
    el("span", String(row.place)),
    el("b", row.you ? `${row.name} (you)` : row.name),
    el("span", row.detail),
    el("em", row.points),
  );
  return node;
};

function showRoomScreen(host: LiveRoom, ui: RoomUI, next: Model, view: View) {
  const { access } = host;
  const { page } = host;
  const { party } = page;
  const { controller, connecting, main, lobby, nameEntry, stage } = ui;
  access.ownSeat = next.lobby.members.find((member) => member.you);
  connecting.hidden = true;
  main.dataset.screen = next.screen;
  main.dataset.stage = view.stage;
  main.dataset.phase = view.world?.phase ?? "";
  main.dataset.level = view.world ? String(view.world.level) : "";
  main.dataset.round = String(view.round);
  main.dataset.riding = String(next.riding);
  lobby.hidden = next.screen !== "lobby";
  stage.hidden = next.screen !== "play";
  controller.hidden = next.screen !== "controller";
  nameEntry.form.hidden = !!party || !next.askName;
}

function showLobbySettings(
  host: LiveRoom,
  ui: RoomUI,
  next: Model,
  view: View,
) {
  const { viewer, solo, display } = host;
  const { page } = host;
  const { setText } = page;
  const {
    roomLayout,
    roster,
    start,
    lobbyNote,
    sharedTv,
    levelPicker,
    countPicker,
    orderPicker,
  } = ui;
  // Lobby.
  roster.update(
    next.lobby.members.map((member) => ({
      id: member.id,
      slot: member.slot,
      // Alone there is nobody to tell apart from: the seat reads "You", not "You (you)".
      name: member.you && !solo ? `${member.name} (you)` : member.name,
      color: slotColor(member.slot),
      status: member.connected ? slotName(member.slot) : "OFFLINE",
    })),
  );
  start.hidden = !next.lobby.showStart;
  start.disabled = !next.lobby.canStart;
  setText(lobbyNote, next.lobby.note);
  lobbyNote.hidden = !next.lobby.note;
  sharedTv.update(view.settings.display, viewer.host && !display && !solo);
  levelPicker.update(
    view.settings.level,
    next.lobby.editable && view.settings.order === "consecutive",
    view.unlockedLevel,
  );
  levelPicker.element.hidden = view.settings.order === "random";
  countPicker.value = String(view.settings.count);
  orderPicker.value = view.settings.order;
  countPicker.disabled = orderPicker.disabled = !next.lobby.editable;
  roomLayout.update(next.lobby.members.length, CAPACITY);
}

function syncControlsGuide(
  host: LiveRoom,
  ui: RoomUI,
  next: Model,
  view: View,
) {
  const { viewer, solo, display } = host;
  const { page } = host;
  const { party, coarse } = page;
  const { menu, roundControls, controller, screen } = ui;
  const touchGuide = coarse() || next.screen === "controller";
  const watching = display || (view.stage !== "lobby" && !next.riding);
  menu.update({
    canLobby:
      !party && viewer.host && view.stage !== "lobby" && !display && !solo,
    canLeave: !party,
    touch: touchGuide,
    spectator: watching && view.stage === "running",
    display,
  });
  roundControls.update({
    round: next.guideKey,
    visible: next.controlsVisible,
    touch: touchGuide,
    spectator: watching,
    display,
  });
  const guideParent = next.screen === "controller" ? controller : screen;
  if (roundControls.element.parentElement !== guideParent)
    guideParent.append(roundControls.element);
}

function showRaceControls(
  host: LiveRoom,
  ui: RoomUI,
  frame: RoomFrame,
  next: Model,
  view: View,
) {
  const { scene, measureCovered } = frame;
  const { display } = host;
  const { page } = host;
  const { setText, coarse } = page;
  const { touch, controllerPads, playScreen, controller, main, stage, note } =
    ui;
  // The race.
  setText(note, next.note);
  note.hidden = !next.note;
  // Only while the race runs: the results and the lobby are tapped, not steered (the pads covered the results).
  const racing = view.stage === "running" && !next.result;
  playScreen.update(next.screen === "play" && racing && !display);
  const touchOn = coarse() && next.riding && !display && racing;
  touch.row.hidden = !touchOn;
  main.dataset.touch = String(touchOn);
  touch.set.show(touchOn && !stage.hidden);
  controllerPads.set.show(!controller.hidden);
  scene.resize();
  measureCovered();
}

function showPhoneController(host: LiveRoom, ui: RoomUI, next: Model) {
  const { page } = host;
  const { setText } = page;
  const { controller, controllerName, controllerState, controllerResult } = ui;
  // The phone controller.
  if (next.localSlot !== -1) {
    controller.style.setProperty("--c", slotColor(next.localSlot));
    setText(
      controllerName,
      `${slotName(next.localSlot)} · ${next.tags[next.localSlot] ?? ""}`,
    );
  }
  setText(controllerState, next.status);
  controllerResult.hidden = !(next.result && next.result.host);
}

function showRaceStandings(host: LiveRoom, ui: RoomUI, next: Model) {
  const { page } = host;
  const { setText } = page;
  const { card, cardTitle, cardRows, cardFoot } = ui;
  // The card: the table between two races.
  const table = next.screen === "controller" ? null : next.table;
  card.hidden = !table;
  if (table) {
    setText(cardTitle, table.title);
    const rows = JSON.stringify(table.rows);
    if (cardRows.dataset.rows !== rows) {
      cardRows.dataset.rows = rows;
      cardRows.replaceChildren(...table.rows.map(rowNode));
    }
    setText(cardFoot, table.next);
  }
}

function showRaceResults(host: LiveRoom, ui: RoomUI, next: Model, view: View) {
  const { access } = host;
  const { page } = host;
  const { social } = page;
  const { liveResults, levelRuns } = ui;
  // The result.
  const result = next.screen === "controller" ? null : next.result;
  liveResults.render(result, {
    friends: social.friends,
    report: (result, friend) =>
      resultReport(result, { color: slotColor, friend }),
    bar: (result) => {
      const bar = resultBar(result);
      if (result.rounds < view.play.count)
        bar.status =
          "The next level is locked. Finish this level to unlock it.";
      const saved = access.shownMatch
        ? levelRuns.summary(access.shownMatch)
        : undefined;
      if (!saved) return bar;
      return {
        ...bar,
        status: [bar.status, saved.status].filter(Boolean).join(" "),
        actions: saved.failed
          ? [{ id: "retry-time", label: "Retry saving time" }, ...bar.actions]
          : bar.actions,
      };
    },
  });
}

export function roomDisplay(host: LiveRoom, ui: RoomUI, frame: RoomFrame) {
  const { access } = host;
  const { page } = host;
  const { party, setText } = page;
  const { playScreen, controller, connecting, stage } = ui;
  function render(next: Model, view: View) {
    if (access.over) return;
    access.model = next;
    if (party && view.stage !== "running") {
      stage.hidden = controller.hidden = true;
      playScreen.update(false);
      connecting.hidden = false;
      setText(
        connecting,
        view.stage === "lobby" ? "Joining the Cup…" : "Confirming the race…",
      );
      return;
    }
    showRoomScreen(host, ui, next, view);
    showLobbySettings(host, ui, next, view);
    syncControlsGuide(host, ui, next, view);
    showRaceControls(host, ui, frame, next, view);
    showPhoneController(host, ui, next);
    showRaceStandings(host, ui, next);
    showRaceResults(host, ui, next, view);
  }
  return render;
}
