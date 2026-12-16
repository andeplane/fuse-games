import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createControllerRow,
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
import { seatName, type DiceSettings } from "../game/index.js";
import {
  createRoundControlGuide,
  type TableModel,
  type Viewer,
} from "./presenter.js";
import type { DiceRuntime } from "./runtime.js";
import {
  endpoints,
  social,
  store,
  names,
  app,
  CONTROLS,
  TOUCH_CONTROLS,
  GOAL,
  header,
} from "./page.js";

/** A die face: nine cells, lit per the presenter's pips. */
function createDie() {
  const element = el("div", "", "dice-die");
  const cells = Array.from({ length: 9 }, () => el("span", "", "dice-pip"));
  element.append(...cells);
  element.setAttribute("role", "img");
  let key = "";
  return {
    element,
    render(model: TableModel["die"]) {
      element.classList.toggle("blank", !model);
      element.classList.toggle("bust", model?.bust === true);
      element.setAttribute(
        "aria-label",
        model ? `${model.by} rolled ${model.value}` : "No roll yet",
      );
      cells.forEach((cell, index) =>
        cell.classList.toggle("on", model?.pips[index] ?? false),
      );
      if (model && model.key !== key) {
        element.classList.remove("rolled");
        void element.offsetWidth; // restart the roll animation
        element.classList.add("rolled");
      }
      key = model?.key ?? "";
    },
  };
}

export interface TableRoom {
  viewer: Viewer;
  code: string;
  solo: boolean;
  display: boolean;
  readonly runtime: DiceRuntime;
  settings: DiceSettings;
}

export function createRoomUI(room: TableRoom) {
  const { code, solo } = room;
  // ---- the page ----
  // The room's line is at the room's foot; during a match the same words are in the bar. `say` writes both, and
  // once the room is over nothing later replaces that.
  const status = createNotice({ className: "dice-room-status" }),
    live = createNotice({ className: "dice-status" }),
    toast = createNotice({ holdMs: 2200, className: "dice-toast" });
  let over = false;
  const say = (text: string, tone: "info" | "error", last = false) => {
    if (over) return;
    over = last;
    status.show(text, tone);
    live.show(text, tone);
  };
  const menu = createGameMenu({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
    onLobby: () => room.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      room.runtime.stop();
      location.href = endpoints.appUrl();
    },
    onOpenChange: (open) => {
      // The table owns Space/Enter after resuming; MENU must not consume the next roll or hold.
      if (!open && main.dataset.phase === "running")
        main.focus({ preventScroll: true });
    },
  });
  const roundControls = createRoundControls({
    controls: CONTROLS,
    touchControls: TOUCH_CONTROLS,
    goal: GOAL,
  });
  const showRoundControls = createRoundControlGuide();
  const top = header([live.element, menu.element]);

  // Lobby: invitation, roster with bot controls, name entry, start.
  const lobby = el("section", "", "dice-lobby"),
    roster = createRoster({
      emptyText: "Nobody has joined yet",
      removeBot: {
        className: "dice-remove",
        onRemove: (id) =>
          room.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "dice-add-bot"),
    start = button("START MATCH", "fui-button-primary dice-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates, once the room has taken it.
  const sharedTv = createSharedTvOption({
    className: "dice-tv-option",
    onChange: (display) => {
      const sent = room.runtime.command({
        type: "settings",
        settings: { ...room.settings, display },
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
  const link = endpoints.appUrl(`?room=${code}`);
  if (!solo) {
    const invite = createInviteCard({
      code,
      link,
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
      room.runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  lobby.append(roster.element);
  addBot.onclick = () =>
    room.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () =>
    room.runtime.command({ type: "action", action: "start" });

  // Table: scores, the die, the turn total, the timer and the buttons.
  const table = el("section", "", "dice-table"),
    roundLine = el("p", "", "dice-round"),
    headline = el("h1", "", "dice-headline"),
    detail = el("p", "", "dice-detail"),
    board = el("div", "", "dice-board"),
    die = createDie(),
    total = el("div", "", "dice-total"),
    totalValue = el("strong", "0"),
    timer = el("div", "", "dice-timer"),
    timerFill = el("span"),
    timerText = el("small", "", "dice-timer-text");
  total.append(el("small", "TURN TOTAL"), totalValue);
  timer.append(timerFill);
  timer.setAttribute("aria-hidden", "true");
  const centre = el("div", "", "dice-centre");
  centre.append(die.element, total, toast.element);
  const pad = createControllerRow({
    buttons: [
      {
        label: "ROLL",
        keys: "Space R",
        title: "Roll the die (Space)",
        onPress: () => room.runtime.play("roll"),
      },
      {
        label: "HOLD",
        keys: "H Enter",
        title: "Bank the turn total (H)",
        onPress: () => room.runtime.play("hold"),
      },
    ] as const,
    className: "fui-controller dice-pad",
  });
  const [rollButton, holdButton] = pad.buttons;
  rollButton.classList.add("dice-roll");
  holdButton.classList.add("dice-hold");
  table.append(
    roundLine,
    roundControls.element,
    headline,
    detail,
    board,
    centre,
    timer,
    timerText,
    pad.element,
  );
  const cards = new Map<string, Record<string, HTMLElement>>();
  // A phone's live match is the whole screen: the table reflows to whichever way the phone is held.
  table.dataset.playfield = "";
  const playScreen = createPlayScreen({ stage: table });

  // The result of a match: the shared results screen over the page, on the TV and a phone controller too.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => {
      room.runtime.stop();
      location.href = endpoints.appUrl();
    },
    backText: "Leave",
    onAction: (id) =>
      room.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);

  const main = el("main", "", "dice-room");
  main.tabIndex = -1;
  main.append(nameEntry.form, lobby, table, results.element);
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
    // Seated already: any open seat is a move.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        room.runtime.command({ type: "join", name: ownSeat.name, slot });
    },
    addAI: addBot,
    friends: social.friends,
    settings: [el("p", GOAL)],
    actions: [lobbyNote],
    actionsInHeader: true,
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo match" }
      : { heading: "Room", extras: [sharedTv.element] }),
  });
  table.hidden = true;
  nameEntry.form.hidden = true;

  return {
    status,
    live,
    toast,
    say,
    menu,
    roundControls,
    showRoundControls,
    lobby,
    roster,
    addBot,
    start,
    lobbyNote,
    sharedTv,
    nameEntry,
    table,
    roundLine,
    headline,
    detail,
    board,
    die,
    totalValue,
    timer,
    timerFill,
    timerText,
    pad,
    rollButton,
    holdButton,
    cards,
    playScreen,
    liveResults,
    main,
    rememberSeat(seat: typeof ownSeat) {
      ownSeat = seat;
    },
  };
}
export type RoomUI = ReturnType<typeof createRoomUI>;
