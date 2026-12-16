import {
  createGameMenu,
  createHowToPlay,
  createLiveResults,
  createResultsScreen,
  elementsFor,
} from "fuse-ui";
import { createAppPortal } from "fuse-ui/portal";
import { colorCss } from "../render/present.js";
import { BALL_GUIDE } from "./controls.js";
import { type Model } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import { roomPanel } from "./room-panel.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";

function createHeader(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  cancel: () => void,
) {
  const document = root.ownerDocument,
    el = elementsFor(document);
  const top = el("header", "", "topbar"),
    home = el("a", "All games", "back");
  if (!options.party) {
    home.href = "../";
    top.append(
      createAppPortal({
        document,
        current: "ball-bros",
        base: options.base ?? "../",
        search: options.search,
      }).element,
    );
  }
  top.append(home);

  const retry = el("button", "RECONNECT", "quiet-button");
  retry.hidden = !options.online || !!options.party;
  retry.onclick = () => {
    leaving = false;
    cancel();
    state.runtime?.stop();
    options.retry();
  };
  let leaving = false;
  const exit = (navigate = options.home) => {
    if (leaving) return;
    leaving = true;
    cancel();
    const previous = state.runtime;
    const stop = () => {
      previous?.stop();
      if (!state.stopped && leaving) navigate();
    };
    if (options.closeHistory)
      options.closeHistory(
        () => ({
          receipts: previous?.historyReceipts?.() ?? [],
          confirmedTick: previous?.confirmedFrame()?.logTick ?? -1,
        }),
        stop,
      );
    else stop();
  };
  if (!options.party)
    home.onclick = (event) => {
      event.preventDefault();
      exit(() => {
        document.defaultView!.location.href = home.href;
      });
    };
  // The shared game menu: the host's Back to lobby during a match and everyone's Main menu, as in every game.
  const menu = createGameMenu({
    ...BALL_GUIDE,
    document,
    onLobby: () => state.runtime?.command({ type: "action", action: "lobby" }),
    onLeave: () => exit(),
  });
  const touch = () =>
    document.defaultView?.matchMedia?.("(pointer: coarse)").matches ?? false;
  menu.update({ canLobby: false, canLeave: !options.party, touch: touch() });
  top.append(retry, menu.element);
  return { top, menu, touch, exit };
}
function createBoard(root: HTMLElement, top: HTMLElement) {
  const el = elementsFor(root.ownerDocument);
  const heading = el("section", "", "heading");
  heading.append(
    el("span", "FIVE CORES. ONE SURVIVOR.", "eyebrow"),
    el("h1", "BALL BROS"),
    el("p", "Protect your core. Turn every save into a shot."),
  );
  const scoreboard = el("div", "", "scoreboard");
  const cards = Array.from({ length: 5 }, (_, slot) => {
    const c = el("div", "", "scorecard");
    c.style.setProperty("--player", colorCss(slot));
    scoreboard.append(c);
    return c;
  });
  const layout = el("main", "", "layout"),
    arenaBox = el("section", "", "arena-wrap");
  const canvasHost = el("div", "", "canvas-host");
  canvasHost.setAttribute("aria-label", "Ball Bros arena");
  const overlay = el("div", "", "overlay"),
    overlayTitle = el("h2", "DEFEND YOUR CORE"),
    overlayText = el(
      "p",
      "A / D to orbit · W / S to reach out / pull in · Space to launch",
    ),
    start = el("button", "PLAY SOLO", "primary");
  overlay.append(
    el("span", "BALL BROS / FIRST CONTACT", "eyebrow"),
    overlayTitle,
    overlayText,
    start,
  );
  const toast = el("div", "", "arena-toast");
  toast.setAttribute("aria-live", "polite");
  arenaBox.append(canvasHost, toast, overlay);
  const side = el("aside", "", "sidebar");
  const clock = el("div", "02:00", "clock"),
    mapName = el("p", "CLASSIC CIRCUIT", "map-name"),
    status = el("p", "Loading arena…", "status"),
    // In a room the same words are at the room's foot while it waits; `status` is the match's line.
    roomStatus = el("p", "Loading arena…", "room-foot-status");
  status.setAttribute("role", "status");
  roomStatus.setAttribute("role", "status");
  const say = (text: string) => {
    status.textContent = text;
    roomStatus.textContent = text;
  };
  const instructions = el("div", "", "instructions");
  instructions.append(
    createHowToPlay({ ...BALL_GUIDE, document: root.ownerDocument }),
  );
  const restart = el("button", "RESTART ROUND", "quiet-button");
  restart.hidden = true;
  side.append(
    el("span", "ROUND TIMER", "eyebrow"),
    clock,
    mapName,
    status,
    instructions,
    restart,
    el(
      "p",
      "Your ball collects powers for you. Shrink rivals · Bomb armor / stun paddles · Sticky catches · Thief repairs · Split doubles.",
      "footnote",
    ),
  );
  layout.append(arenaBox, side);
  const controlsRow = el("div", "", "touch-controls");
  root.append(top, heading, scoreboard, layout, controlsRow);
  return {
    heading,
    scoreboard,
    cards,
    layout,
    canvasHost,
    overlay,
    start,
    toast,
    clock,
    mapName,
    status,
    roomStatus,
    say,
    restart,
    controlsRow,
  };
}
function createRoomPanel(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  board: ReturnType<typeof createBoard>,
) {
  const { roomStatus, layout, scoreboard, controlsRow, status, heading } =
    board;
  const panel =
    options.online && !options.party
      ? roomPanel(root, {
          ...options.online,
          store: options.store,
          qr: options.qr,
          command: (command) => state.runtime?.command(command) ?? false,
          status: roomStatus,
          ...(options.roomFriends ? { friends: options.roomFriends } : {}),
        })
      : undefined;
  if (options.online) {
    if (panel) {
      panel.element.hidden = true;
      root.insertBefore(panel.element, layout);
    }
    layout.hidden = true;
    scoreboard.hidden = true;
    controlsRow.hidden = true;
    root.insertBefore(status, heading);
    status.classList.add("room-status");
  }
  return panel;
}
function createResults(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  {
    exit,
    begin,
  }: {
    exit: ReturnType<typeof createHeader>["exit"];
    begin: () => Promise<void>;
  },
) {
  const document = root.ownerDocument;
  const el = elementsFor(document);
  // The result: the shared results screen over the page, on a phone controller and the TV too.
  const results = createResultsScreen({
    document,
    // The screen covers the top bar: whoever is not the host still has a way out.
    onBack: exit,
    backText: "Leave",
    onAction: (id) => {
      if (id === "rematch") void begin();
      else state.runtime?.command({ type: "action", action: "lobby" });
    },
  });
  root.append(results.element);
  const liveResults = createLiveResults(results);
  function showResult(result: Model["result"]): void {
    liveResults.render(result, {
      friends: result?.solo ? undefined : options.friends,
      report: (result, friend) =>
        resultReport(result, { color: colorCss, friend }),
      bar: resultBar,
    });
  }
  return showResult;
}
export function createScreen(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  actions: { cancel: () => void; begin: () => Promise<void> },
) {
  const header = createHeader(root, options, state, actions.cancel);
  const board = createBoard(root, header.top);
  const panel = createRoomPanel(root, options, state, board);
  const showResult = createResults(root, options, state, {
    exit: header.exit,
    begin: actions.begin,
  });
  const el = elementsFor(root.ownerDocument);
  const { controlsRow } = board;
  const identity = el("p", "", "controller-identity");
  root.insertBefore(identity, controlsRow);
  const powers = el("p", "", "power-status");
  powers.setAttribute("aria-live", "polite");
  root.insertBefore(powers, controlsRow);
  return { ...header, ...board, showResult, identity, powers, panel };
}
export type Screen = ReturnType<typeof createScreen>;
