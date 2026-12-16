import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createGameMenu,
  createInviteCard,
  createRoomLayout,
  createNameEntry,
  createNotice,
  createLiveResults,
  createResultsScreen,
  createRoster,
  createSharedTvOption,
  createRoundControls,
  createPlayScreen,
  el,
} from "fuse-ui";
import { seatName, type FuseFrogsSettings } from "../game/index.js";
import { createBoardView } from "../render/board.js";
import { createHud } from "../render/hud.js";
import { type Viewer } from "./presenter.js";
import type { FuseFrogsRuntime } from "./runtime.js";
import type { createPauseClock } from "./pause.js";
import type { createBest } from "./best.js";
import {
  endpoints,
  social,
  store,
  names,
  app,
  reducedMotion,
  GOAL,
  CONTROLS,
  TOUCH_CONTROLS,
  header,
  withFlags,
} from "./page.js";
import type { createChip, createTvCard } from "./run-cards.js";

export interface FrogRoom {
  viewer: Viewer;
  code: string;
  solo: boolean;
  display: boolean;
  readonly runtime: FuseFrogsRuntime;
  settings: FuseFrogsSettings;
  pauseClock: ReturnType<typeof createPauseClock>;
  best: ReturnType<typeof createBest>;
}

export function buildRoomUI(access: FrogRoom, pause: () => void) {
  const { code, solo } = access;
  // ---- the page ----
  const status = createNotice({ className: "frogs-room-status" }),
    live = createNotice({ className: "frogs-status" });
  let over = false;
  const say = (text: string, tone: "info" | "error", last = false) => {
    if (over) return;
    over = last;
    status.show(text, tone);
    live.show(text, tone);
  };
  let topOpen = false;
  const menu = createGameMenu({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () => access.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      access.runtime.stop();
      location.href = withFlags("");
    },
    onOpenChange: (open) => {
      // A solo run waits while its menu is up, and goes on only from RESUME.
      if (open) pause();
      else stage.focus({ preventScroll: true });
    },
  });
  const roundControls = createRoundControls({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
  });
  const top = header([live.element, menu.element], (open) => {
    topOpen = open;
    if (open) pause();
  });

  // Lobby: invitation, roster with bot controls, name entry, start.
  const lobby = el("section", "", "frogs-lobby"),
    roster = createRoster({
      emptyText: "Nobody has joined yet",
      removeBot: {
        className: "frogs-remove",
        onRemove: (id) =>
          access.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD AI", "frogs-add-bot"),
    start = button("START", "fui-button-primary frogs-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  const sharedTv = createSharedTvOption({
    className: "frogs-tv-option",
    onChange: (display) => {
      const sent = access.runtime.command({
        type: "settings",
        settings: { ...access.settings, display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(
        endpoints.appUrl(`?room=${code}&display=1`),
        "_blank",
        "noopener",
      ),
  });
  if (!solo) {
    const invite = createInviteCard({
      code,
      link: endpoints.appUrl(`?room=${code}`),
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
    });
    lobby.append(invite.element);
  }
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      access.runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  lobby.append(roster.element);
  addBot.onclick = () =>
    access.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () =>
    access.runtime.command({ type: "action", action: "start" });

  // The stage: the clock and swarms, the other players' chips, this device's board (or every board on the TV).
  const stage = el("section", "", "frogs-stage");
  stage.tabIndex = -1;
  stage.dataset.playfield = "";
  stage.setAttribute("aria-label", "Fuse Frogs board");
  const band = el("div", "", "frogs-band"),
    chips = el("div", "", "frogs-chips"),
    boardHost = el("div", "", "frogs-board-host"),
    veil = el("div", "", "frogs-veil"),
    tv = el("div", "", "frogs-tv"),
    countdown = el("div", "", "frogs-countdown"),
    pauseVeil = el("div", "", "frogs-pause"),
    resume = button("RESUME", "fui-button-primary frogs-resume");
  const hud = createHud();
  const board = createBoardView({
    reducedMotion,
    now: () => performance.now(),
  });
  countdown.setAttribute("aria-live", "assertive");
  veil.setAttribute("role", "status");
  pauseVeil.append(el("p", "PAUSED", "frogs-pause-title"), resume);
  pauseVeil.hidden = veil.hidden = countdown.hidden = true;
  band.append(hud.element, chips);
  boardHost.append(board.element, veil);
  stage.append(
    band,
    boardHost,
    tv,
    countdown,
    pauseVeil,
    roundControls.element,
  );
  const chipViews = new Map<string, ReturnType<typeof createChip>>();
  const tvCards = new Map<string, ReturnType<typeof createTvCard>>();
  // A phone's live run is the whole screen: the board reflows to whichever way the phone is held.
  const playScreen = createPlayScreen({
    stage,
    onChange: () => {
      board.resize();
      measureTop();
    },
  });

  // The result: the shared results screen over the page, on the TV and a phone too.
  const results = createResultsScreen({
    document,
    onBack: () => {
      access.runtime.stop();
      location.href = withFlags("");
    },
    backText: solo ? "Back" : "Leave",
    onAction: (id) =>
      access.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);

  const main = el("main", "", "frogs-room");
  main.tabIndex = -1;
  main.append(nameEntry.form, lobby, stage, results.element);
  app.replaceChildren(top, main);
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  createRoomLayout({
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    capacity: 5,
    join: nameEntry.form,
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        access.runtime.command({ type: "join", name: ownSeat.name, slot });
    },
    addAI: addBot,
    friends: social.friends,
    settings: [el("p", GOAL)],
    actions: [lobbyNote],
    actionsInHeader: true,
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo run" }
      : { heading: "Room", extras: [sharedTv.element] }),
  });
  stage.hidden = true;
  nameEntry.form.hidden = true;

  /** Where the fixed top bar ends: a live desktop or iPad stage starts under it. */
  function measureTop() {
    const bottom = top.getBoundingClientRect().bottom;
    document.documentElement.style.setProperty(
      "--frogs-top",
      `${Math.ceil(Math.max(0, bottom))}px`,
    );
  }
  window.addEventListener("resize", measureTop);
  new ResizeObserver(() => board.resize()).observe(boardHost);

  return {
    status,
    live,
    say,
    menu,
    roundControls,
    lobby,
    roster,
    addBot,
    start,
    lobbyNote,
    sharedTv,
    nameEntry,
    main,
    stage,
    band,
    chips,
    boardHost,
    veil,
    tv,
    countdown,
    pauseVeil,
    resume,
    hud,
    board,
    chipViews,
    tvCards,
    playScreen,
    liveResults,
    measureTop,
    get topOpen() {
      return topOpen;
    },
    rememberSeat(seat: typeof ownSeat) {
      ownSeat = seat;
    },
  };
}
export type RoomUI = ReturnType<typeof buildRoomUI>;
