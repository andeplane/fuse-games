import { blobsFor } from "../engine/index.js";
import { type View, teamOfSlot } from "../online/game.js";
import { SIDE_NAMES, sideColor } from "../render/palette.js";
import { resultBar, resultReport } from "./result-report.js";
import { teamLabel, type Model } from "./presenter.js";
import type { Page } from "./page.js";
import type { RoomContext } from "./room-context.js";
import type { RoomScreens } from "./room-screen.js";

const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
const coarse = () => matchMedia("(pointer: coarse)").matches;
type Presentation = {
  ui: RoomScreens;
  context: RoomContext;
  social: Page["social"];
  party: boolean;
  resize: () => void;
};

function showRoomScreen(
  { ui, context, party }: Presentation,
  next: Model,
  view: View,
) {
  const { connecting, main, lobby, guide, stage, controller, nameEntry } = ui;
  context.state.ownSeat = next.lobby.members.find((member) => member.you);
  connecting.hidden = !party || view.stage !== "lobby";
  if (!connecting.hidden) setText(connecting, "Joining the Cup…");
  main.dataset.screen = next.screen;
  main.dataset.stage = view.stage;
  main.dataset.phase = view.world?.phase ?? "";
  const closed = context.state.outcome?.world;
  main.dataset.score =
    !closed || !view.world
      ? ""
      : closed.format === "2v2v2"
        ? view.world.onCourt.map((team) => closed.points[team]).join("-")
        : closed.score.join("-");
  main.dataset.riding = String(next.riding);
  main.dataset.team = String(view.world?.court.team ?? 1);
  main.dataset.format = view.world?.format ?? view.settings.format;
  lobby.hidden = !!party || next.screen !== "lobby";
  if (lobby.hidden && guide.dialog.open) guide.dialog.close();
  stage.hidden = next.screen !== "play";
  controller.hidden = next.screen !== "controller";
  nameEntry.form.hidden = !!party || !next.askName;
}

function showLobbyRoster(
  { ui, context }: Presentation,
  next: Model,
  view: View,
) {
  const { roster, addBot, start, lobbyNote } = ui;
  const { solo } = context.viewer;
  roster.update(
    next.lobby.members.map((member) => ({
      id: member.id,
      removableBot: next.lobby.removable.includes(member.id),
      slot: member.slot,
      // Alone with the bots there is nobody to tell apart from: the seat reads "You", not "You (you)".
      name: member.you && !solo ? `${member.name} (you)` : member.name,
      color: sideColor(teamOfSlot(member.slot, view.settings.format)),
      status: member.bot
        ? "BOT"
        : member.connected
          ? SIDE_NAMES[
              teamOfSlot(member.slot, view.settings.format) as 0 | 1 | 2
            ]
          : "OFFLINE",
    })),
  );
  addBot.hidden = !next.lobby.canAddBot;
  start.hidden = !next.lobby.showStart;
  start.disabled = !next.lobby.canStart;
  setText(lobbyNote, next.lobby.note);
  lobbyNote.hidden = !next.lobby.note;
}

function showMatchSettings(
  { ui, context }: Presentation,
  next: Model,
  view: View,
) {
  const {
    tvOption,
    tvToggle,
    tvLink,
    scoringPicker,
    modePicker,
    botPicker,
    roomLayout,
    botTitle,
    lobbySide,
  } = ui;
  const { viewer } = context;
  const { display, solo } = viewer;
  tvOption.hidden = !(viewer.host && !display && !solo);
  if (tvToggle.checked !== view.settings.display)
    tvToggle.checked = view.settings.display;
  tvLink.hidden = !view.settings.display;
  scoringPicker.update(view.settings.scoring, next.lobby.editable);
  modePicker.update(view.settings.format, next.lobby.editable);
  roomLayout.update(next.lobby.members.length, blobsFor(view.settings.format));
  botPicker.update(view.settings.bot, next.lobby.editable);
  botTitle.hidden = botPicker.element.hidden =
    !next.lobby.hasBot && !next.lobby.fill;
  lobbySide.hidden = display;
}

function syncControlsGuide(
  { ui, context, party }: Presentation,
  next: Model,
  view: View,
) {
  const { menu, roundControls, controller, screen } = ui;
  const { viewer } = context;
  const { display } = viewer;
  const touchGuide = coarse() || next.screen === "controller";
  const watching = display || (view.stage !== "lobby" && !next.riding);
  menu.update({
    canLeave: !party,
    canLobby: !party && viewer.host && view.stage !== "lobby" && !display,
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

function showCourtScore({ ui }: Presentation, next: Model) {
  const { sideNodes, scoringName, note } = ui;
  ([0, 1] as const).forEach((team) => {
    const node = sideNodes[team]!;
    const members = next.sides.filter((side) => side.side === team);
    // A team keeps its colour on either side (three teams of two move about).
    node.style.setProperty("--c", sideColor(members[0]?.team ?? team));
    setText(
      node,
      teamLabel(
        members.map(
          (side) =>
            `${side.name}${side.you ? " (you)" : ""}${side.away ? " · away" : ""}`,
        ),
      ),
    );
    node.classList.toggle(
      "you",
      members.some((side) => side.you),
    );
  });
  // The court says the rule on its sand; the controller's status line carries the score.
  setText(scoringName, "");
  setText(note, next.note);
  note.hidden = !next.note;
}

function showCourtControls(
  { ui, context, resize }: Presentation,
  next: Model,
  view: View,
) {
  // Only while the rally runs: the results and the lobby are tapped, not steered.
  const {
    playScreen,
    touch,
    main,
    touchPads,
    stage,
    controllerPads,
    controller,
  } = ui;
  const { display } = context.viewer;
  const playing = view.stage === "running" && !next.result;
  playScreen.update(next.screen === "play" && playing && !display);
  touch.hidden = !(coarse() && next.riding && !display && playing);
  main.dataset.touch = String(!touch.hidden);
  touchPads.show(!touch.hidden && !stage.hidden);
  controllerPads.set.show(!controller.hidden);
  resize();
}

function showPhoneController({ ui, party }: Presentation, next: Model) {
  const { controller, controllerName, controllerState, controllerResult } = ui;
  const mine = next.sides.find((side) => side.you);
  if (mine) {
    controller.style.setProperty("--c", sideColor(mine.team));
    setText(
      controllerName,
      `${SIDE_NAMES[mine.team as 0 | 1 | 2]} · ${mine.name}`,
    );
  }
  setText(controllerState, next.status);
  controllerResult.hidden = !!party || !(next.result && next.result.host);
}

function showRoundResults({ ui, party, social }: Presentation, next: Model) {
  const { liveResults } = ui;
  const result = party ? undefined : next.result;
  liveResults.render(next.screen === "controller" ? undefined : result, {
    friends: social.friends,
    report: (result, friend) =>
      resultReport(result, { color: sideColor, friend }),
    bar: resultBar,
  });
}

export function render(presentation: Presentation, next: Model, view: View) {
  const { state } = presentation.context;
  if (state.over) return;
  state.model = next;
  showRoomScreen(presentation, next, view);
  showLobbyRoster(presentation, next, view);
  showMatchSettings(presentation, next, view);
  syncControlsGuide(presentation, next, view);
  showCourtScore(presentation, next);
  showCourtControls(presentation, next, view);
  showPhoneController(presentation, next);
  showRoundResults(presentation, next);
}
