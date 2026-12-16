import { setIfChanged } from "./dom.js";
import type { RoomScreen } from "./room-screen.js";
import type { createJoinForm } from "./join-form.js";
type RoomParts = {
  app: HTMLElement;
  header: HTMLElement;
  scoreboard: HTMLElement;
  headerContext: HTMLElement;
  footer: HTMLElement;
  topMenu: HTMLElement;
  accountButton: HTMLElement;
  roster: HTMLElement;
  sharedLobby: HTMLElement;
  primaryPlay: HTMLElement;
  readyButton: HTMLElement;
  start: HTMLElement;
  controllerRematch: HTMLElement;
  hostControls: HTMLElement;
  joinPanel: HTMLElement;
  joinForm: ReturnType<typeof createJoinForm>;
  lobbyFooter: HTMLElement;
  addAI: HTMLElement;
  settingsButton: HTMLElement;
  status: HTMLElement;
  statusAction: HTMLElement;
  notice: HTMLElement;
};

function placeControllerRematch(
  next: RoomScreen,
  { controllerRematch, readyButton, hostControls }: RoomParts,
) {
  const controllerResults = next.controllerOnly && next.kind === "recap";
  setIfChanged(controllerRematch, "hidden", !controllerResults);
  if (controllerResults) {
    if (readyButton.parentElement !== controllerRematch)
      controllerRematch.append(readyButton);
  } else if (!next.lobbyCard && readyButton.parentElement !== hostControls)
    hostControls.prepend(readyButton);
}
function placeRoundActions(
  screen: RoomScreen,
  {
    readyButton,
    start,
    primaryPlay,
    controllerRematch,
    hostControls,
  }: RoomParts,
) {
  for (const action of [readyButton, start]) {
    const parent =
      action === readyButton && screen.controllerOnly && screen.kind === "recap"
        ? controllerRematch
        : screen.lobbyCard
          ? primaryPlay
          : hostControls;
    if (action.parentElement !== parent) parent.append(action);
  }
}

function placeJoinPanel({ app, joinPanel, joinForm, scoreboard }: RoomParts) {
  if (joinPanel.parentElement === app) return;
  joinForm.element.querySelector("input")!.after(joinForm.submitButton);
  scoreboard.after(joinPanel);
  // Both ways in stay together wherever the seat invitation lands.
  joinForm.submitButton.after(joinForm.spectateButton);
}

function placeRoster(
  screen: RoomScreen,
  { app, headerContext, scoreboard, topMenu, accountButton, roster }: RoomParts,
) {
  const { desktop, sideStandings: side } = screen;
  // Keep the same account control visible beside MENU during full-screen phone play.
  const accountParent = topMenu;
  if (accountButton.parentElement !== accountParent)
    accountParent.append(accountButton);
  // Desktop play keeps the standings in a fixed column right of the arena (its width lives in online.css), so the game bar holds actions only.
  const rosterParent = side ? app : desktop ? headerContext : scoreboard;
  if (roster.parentElement !== rosterParent) rosterParent.append(roster);
}

function placeHostActions(
  screen: RoomScreen,
  {
    sharedLobby,
    hostControls,
    lobbyFooter,
    headerContext,
    footer,
    addAI,
    settingsButton,
  }: RoomParts,
) {
  const { desktop } = screen;
  const actionsParent = screen.lobbyCard
    ? lobbyFooter
    : desktop
      ? headerContext
      : footer;
  if (hostControls.parentElement !== actionsParent) {
    actionsParent.append(hostControls);
  }
  const aiParent = screen.lobbyCard
    ? sharedLobby.querySelector<HTMLElement>(".fui-room-join")
    : hostControls;
  if (aiParent && addAI.parentElement !== aiParent) aiParent.append(addAI);
  placeSettings(screen, sharedLobby, hostControls, settingsButton);
}
function placeSettings(
  screen: RoomScreen,
  sharedLobby: HTMLElement,
  hostControls: HTMLElement,
  settingsButton: HTMLElement,
) {
  // In the room Settings is in its header, before the main action; in a match it is one of the host's buttons.
  const roomActions = sharedLobby.querySelector<HTMLElement>(
    ".fui-room-head .fui-page-actions",
  );
  const settingsParent = screen.lobbyCard ? roomActions : hostControls;
  if (settingsParent && settingsButton.parentElement !== settingsParent) {
    if (settingsParent === roomActions) roomActions.prepend(settingsButton);
    else settingsParent.append(settingsButton);
  }
}

function placeMessages(
  screen: RoomScreen,
  {
    sharedLobby,
    headerContext,
    status,
    statusAction,
    notice,
    header,
    scoreboard,
  }: RoomParts,
) {
  const { desktop } = screen;
  // The connection's state: the line at the room's foot, and in the game bar once a match is on.
  const statusParent = screen.lobbyCard
    ? sharedLobby.querySelector<HTMLElement>(".fui-room-status")
    : headerContext;
  if (statusParent && status.parentElement !== statusParent) {
    statusParent.prepend(status);
    // RETRY belongs to the line it answers, wherever that line is.
    status.after(statusAction);
  }
  // In the room the notice is the line under the seats, where every game's room says what it is waiting for.
  const roomNotes = sharedLobby.querySelector<HTMLElement>(".fui-room-actions");
  const noticeParent =
    screen.lobbyCard && roomNotes ? roomNotes : desktop ? header : scoreboard;
  if (notice.parentElement !== noticeParent) {
    if (noticeParent === roomNotes) roomNotes.prepend(notice);
    else noticeParent.append(notice);
  }
}

// Where the movable parts of the page sit on this screen. Pure placement: what the screen is was decided by `roomScreen`.
export function placeRoomElements(
  screen: RoomScreen,
  role: string,
  parts: RoomParts,
) {
  placeControllerRematch(screen, parts);
  placeRoundActions(screen, parts);
  // The lobby owns the invitation while open. Keep the creator's invitation available during play.
  if (role !== "joiner" && !screen.lobbyCard) placeJoinPanel(parts);
  placeRoster(screen, parts);
  placeHostActions(screen, parts);
  placeMessages(screen, parts);
}
