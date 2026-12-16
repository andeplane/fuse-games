import * as ui from "fuse-ui";
import type { Settings } from "../online/game.js";
import { createPhonePanel } from "./phone-panel.js";
import { createBombersPlayScreen } from "./play-stage.js";
import { GOAL, ONLINE_CONTROLS, TOUCH_CONTROLS } from "./controls.js";
import { page } from "./room-landing.js";
import { createRoomLobby } from "./room-lobby.js";
import type { RoomSession } from "./room-session.js";

const { el, button } = ui;
export type RoomShell = ReturnType<typeof createRoomShell>;
export function createRoomShell(
  room: RoomSession,
  settings: () => Settings,
  onOpenChange: (open: boolean) => void,
) {
  const {
    store,
    solo,
    code,
    party,
    touch,
    display,
    input,
    game,
    audio,
    runtime,
    leaveRoom,
  } = room;
  // The room's state is one line: at the room's foot while it waits (`status`), in the bar during a match, where
  // it shows only while something is wrong (`live`).
  const status = ui.createNotice({ className: "fb-room-status" }),
    live = ui.createNotice({ className: "fui-notice fb-status" }),
    leave = button(solo ? "EXIT" : "LEAVE"),
    card = el("section", "", "fb-card"),
    cardTitle = el("h2", "CONNECTING", "fui-lobby-title"),
    cardText = el("p", "Connecting to the room…"),
    back = button("BACK", "fui-button-primary");
  leave.onclick = back.onclick = leaveRoom;
  back.hidden = !!party;
  card.append(cardTitle, cardText, back);
  const roomLobby = createRoomLobby({
    store,
    runtime,
    settings,
    status,
    code,
    solo,
    party: !!party,
    display,
  });
  const { lobby, nameEntry } = roomLobby;
  const phone = createPhonePanel(room);
  const { pad } = phone;
  // The lobby's note is the room's own line (its `actions`): put on the page as well, it left the room and lay
  // over the bar.
  const bar = page(audio, card, nameEntry.form, lobby, pad);
  // The room's code is on its invitation. LEAVE, MENU and the line are the match's: online.css hides them in the room.
  bar.append(live.element, leave);
  const menu = ui.createGameMenu({
    title: "FUSE BOMBERS",
    controls: ONLINE_CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () => runtime().command({ type: "action", action: "lobby" }),
    onLeave: leaveRoom,
    onOpenChange,
  });
  bar.append(menu.element);
  const roundControls = ui.createRoundControls({
    controls: ONLINE_CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
  });
  roundControls.element.classList.add("fb-round-controls");
  document.body.append(roundControls.element);
  const root = bar.parentElement!;
  if (party) bar.remove();
  root.dataset.screen = "card";
  // The finished match: the shared results screen over the page. A phone controller keeps its own two buttons.
  const results = ui.createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: leaveRoom,
    backText: "Leave",
    onAction: (id) =>
      runtime().command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = ui.createLiveResults(results, { focusPrimary: false });
  root.append(results.element);
  // The round's overlay (badges, countdown, results) over the canvas, laid out by screens.css as the local game's.
  const overlay = el("div");
  overlay.id = "screen";
  if (touch) overlay.dataset.touch = ""; // screens.css moves the HUD clear of the pads
  if (display) overlay.dataset.display = ""; // and makes it big enough to read across the room
  document.body.append(overlay);
  audio.mountToggle(); // After `#screen`, so screens.css hides it mid-round.
  nameEntry.form.hidden = lobby.hidden = true;
  // A phone's live round is the whole screen: the arena, its overlay and the pads, turned when the phone is upright.
  const playScreen = createBombersPlayScreen({
    resize: (width, height) => game.scale.setGameSize(width, height),
    stage: document.getElementById("app") ?? document.body,
    riders: [overlay, input.touchLayer, roundControls.element],
    onChange: () => input.hub.cancel(),
  });

  return {
    status,
    live,
    card,
    cardTitle,
    cardText,
    roomLobby,
    lobby,
    nameEntry,
    phone,
    pad,
    menu,
    roundControls,
    root,
    results,
    liveResults,
    overlay,
    playScreen,
  };
}
