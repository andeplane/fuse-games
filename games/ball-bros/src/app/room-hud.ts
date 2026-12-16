import type { RoomView } from "../online/game.js";
import { colorCss } from "../render/present.js";
import { roomModel } from "./room-model.js";
import { NAME_KEY } from "./session.js";
import { chosenAvatar } from "./avatars.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";
import type { Screen } from "./screen-elements.js";
import type { bindControls } from "./screen-controls.js";

type ControlsBinding = ReturnType<typeof bindControls>;
type RoomModel = ReturnType<typeof roomModel>;
type Online = NonNullable<ScreenOptions["online"]>;
interface RoomScreen {
  root: HTMLElement;
  options: ScreenOptions;
  state: ScreenState;
  screen: Screen;
  input: ControlsBinding;
}
function showPanel(
  m: RoomModel,
  online: Online,
  { screen, options, state }: RoomScreen,
) {
  const { panel, menu, touch, heading, status } = screen;
  panel?.render(m);
  menu.update({
    canLobby: !options.party && m.manage && !m.lobby,
    canLeave: !options.party,
    touch: touch(),
    spectator: online.display,
    display: online.display,
  });
  if (panel) panel.element.hidden = !m.lobby || state.retrying;
  heading.hidden = m.lobby;
  status.hidden = !!panel && m.lobby && !state.retrying;
}
function showIdentity(
  m: RoomModel,
  online: Online,
  { screen, options, state, root }: RoomScreen,
) {
  const { layout, scoreboard, controlsRow, identity, restart, overlay } =
    screen;
  layout.hidden = m.lobby;
  scoreboard.hidden = m.lobby;
  controlsRow.hidden = !m.controls;
  root.classList.toggle("in-match", !m.lobby);
  root.classList.toggle("controller-mode", m.controller);
  options.radio?.enable(!state.shared || online.display);
  root.classList.toggle("display-mode", online.display);
  identity.textContent = m.name;
  identity.style.color = m.slot === undefined ? "" : colorCss(m.slot);
  identity.hidden = m.lobby || online.display;
  restart.hidden = true;
  // In a room the overlay is only the arena's retry; a result is the results screen's.
  overlay.hidden = true;
}
function describeRoom(v: RoomView, online: Online, state: ScreenState) {
  return roomModel(
    v,
    state.runtime?.self ?? "",
    state.runtime?.canManage ?? false,
    online.display,
    state.shared,
    state.activeSettings,
    "managerId" in v && typeof v.managerId === "string" ? v.managerId : "",
  );
}
export function createRoomHud(context: RoomScreen) {
  const { state, options, input, screen } = context;
  const { cancel } = input;
  const { say, powers, showResult } = screen;
  let lastMatch = "",
    joined = false;
  function autoSeat(m: RoomModel) {
    const remembered = !options.party && options.store.getItem(NAME_KEY);
    if (m.askName && remembered && !joined && !state.runtime?.canManage) {
      joined = true;
      state.runtime?.command({
        type: "join",
        name: remembered,
        avatarId: chosenAvatar(options.store),
      });
    }
  }
  function room(v: RoomView, online: Online) {
    const m = describeRoom(v, online, state);
    showPanel(m, online, context);
    autoSeat(m);
    if (
      (lastMatch && lastMatch !== v.matchId) ||
      (state.playing && !m.controls)
    )
      cancel();
    lastMatch = v.matchId;
    state.playing = m.controls;
    showIdentity(m, online, context);
    if (m.lobby) {
      showResult(undefined);
      powers.textContent = "";
      powers.hidden = true;
      return false;
    }
    if (m.note) say(m.note);
    return true;
  }
  return room;
}
