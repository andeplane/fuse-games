import { createPlayScreen, requestedRoomSlot } from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { signedInToken } from "fuse-ui/browser-account";
import QRCode from "qrcode";
import { createTopBar } from "fuse-ui";
import {
  button,
  createGameMenu,
  createInviteCard,
  createNameEntry,
  createNotice,
  createLiveResults,
  createResultsScreen,
  createRoomLayout,
  createRoster,
  createRoundControls,
  createSharedTvOption,
  el,
} from "fuse-ui";
import { CAPACITY } from "../engine/tuning.js";
import { type Settings } from "../online/game.js";
import { seatName } from "../online/names.js";
import { slotColor, slotName } from "../render/palette.js";
import { ELASTO_SONGS } from "./audio.js";
import {
  HeldControls,
  PadSet,
  TOUCH_BUTTONS,
  bindButton,
  type PadSurface,
} from "./controls.js";
import { createLevelRunUploads } from "./level-run-uploads.js";
import type { LiveRoom } from "./room.js";

/** A real element as a touch button. */
function surface(node: HTMLElement): PadSurface {
  node.addEventListener("contextmenu", (event) => event.preventDefault());
  return {
    on(kind, listener) {
      const types =
        kind === "down"
          ? ["pointerdown"]
          : ["pointerup", "pointercancel", "lostpointercapture"];
      for (const type of types)
        node.addEventListener(type, (event) => {
          if (kind === "down" && playtestInputBlocked(document)) return;
          listener(event as PointerEvent);
        });
    },
    capture: (pointerId) => node.setPointerCapture(pointerId),
    show: (held) => node.classList.toggle("held", held),
  };
}

function buildLobby(host: LiveRoom) {
  const { page, access } = host;
  const {
    party,
    endpoints,
    social,
    store,
    names,
    roomLevelKey,
    withFlags,
    createLevelPicker,
  } = page;
  const { code, solo } = host;
  // Lobby: the invitation and the riders on one side, the level and START on the other.
  const lobby = el("section", "", "ef-lobby"),
    lobbyMain = el("div", "", "ef-panel"),
    roster = createRoster({ emptyText: "No riders yet" }),
    start = button("START RACE", "fui-button-primary ef-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates.
  const sharedTv = createSharedTvOption({
    className: "ef-tv-option",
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
        withFlags(endpoints.appUrl(`?room=${code}&display=1`)),
        "_blank",
      ),
  });
  let inviteCard: HTMLElement | undefined;
  if (!solo && !party) {
    const invite = createInviteCard({
      code,
      link: endpoints.appUrl(`?room=${code}`),
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
    });
    inviteCard = invite.element;
    lobbyMain.append(invite.element);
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
  lobbyMain.append(el("h2", "RIDERS", "fui-lobby-title"), roster.element);
  start.onclick = () =>
    access.runtime.command({ type: "action", action: "start" });
  const levelPicker = createLevelPicker(true, (level) => {
    if (level === "random") return;
    store.setItem(roomLevelKey, String(level));
    access.runtime.command({
      type: "settings",
      settings: { ...access.settings, level },
    });
  });
  const countPicker = el("select");
  const orderPicker = el("select");
  const seriesOptions = el("div", "", "ef-series-options");
  for (const count of [3, 5, 10] as const) {
    const option = el("option", String(count));
    option.value = String(count);
    countPicker.append(option);
  }
  for (const [value, title] of [
    ["consecutive", "In order"],
    ["random", "Random"],
  ]) {
    const option = el("option", title);
    option.value = value!;
    orderPicker.append(option);
  }
  for (const [title, picker] of [
    ["Levels per match", countPicker],
    ["Race order", orderPicker],
  ] as const) {
    const label = el("label", "", "ef-level-picker");
    label.append(el("span", title), picker);
    seriesOptions.append(label);
  }
  countPicker.onchange = () =>
    access.runtime.command({
      type: "settings",
      settings: {
        ...access.settings,
        count: Number(countPicker.value) as Settings["count"],
      },
    });
  orderPicker.onchange = () =>
    access.runtime.command({
      type: "settings",
      settings: {
        ...access.settings,
        order: orderPicker.value as Settings["order"],
      },
    });
  const mapTitle = el("h2", "MAP", "fui-lobby-title");
  lobby.append(lobbyMain);

  return {
    lobby,
    roster,
    start,
    lobbyNote,
    sharedTv,
    inviteCard,
    nameEntry,
    levelPicker,
    countPicker,
    orderPicker,
    seriesOptions,
    mapTitle,
  };
}

function buildRace(host: LiveRoom, leave: () => void) {
  const { page, access } = host;
  const { store, names, unlockedLevel, levelTimesUrl, soloUrl } = page;
  // The race: the canvas, the table over it between two races, and the touch buttons.
  const stage = el("section", "", "ef-stage"),
    screen = el("div", "", "ef-screen"),
    canvas = el("canvas", "", "ef-canvas"),
    note = el("p", "", "ef-note");
  const card = el("section", "", "ef-card"),
    cardTitle = el("h2"),
    cardRows = el("ol", "", "ef-rows"),
    cardFoot = el("p", "", "ef-card-foot");
  card.append(cardTitle, cardRows, cardFoot);
  card.hidden = true;
  const rematch = () =>
      access.runtime.command({ type: "action", action: "rematch" }),
    toLobby = () => access.runtime.command({ type: "action", action: "lobby" });
  const nextMap = () => {
    const result = access.model?.result?.solo;
    if (!result?.finished || result.random || result.next > unlockedLevel())
      return;
    const { next } = result;
    // The next level, then a rematch: both fold on the same tick, in this order.
    access.runtime.command({
      type: "settings",
      settings: { ...access.settings, level: next },
    });
    access.runtime.command({ type: "action", action: "rematch" });
    store.setItem(names.level, String(next));
    history.replaceState(null, "", soloUrl(next));
  };
  /** The result's main button: NEXT MAP after a solo map ridden home, otherwise another go. */
  const mainAction = () =>
    access.model?.result?.solo?.finished && !access.model.result.solo.random
      ? nextMap()
      : rematch();
  // The result: the shared results screen over the page. A phone controller keeps its own two buttons.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: leave,
    backText: "Leave",
    onAction(id) {
      if (id === "retry-time") {
        if (access.shownMatch) levelRuns.retry(access.shownMatch);
      } else if (id === "menu") leave();
      else if (id === "next") nextMap();
      else if (id === "lobby") toLobby();
      else rematch();
    },
  });
  const liveResults = createLiveResults(results);
  // Every run this device rides home, solo or in a room, goes to its level's board.
  const levelRuns = createLevelRunUploads({
    token: signedInToken,
    async post(run, token) {
      const response = await fetch(levelTimesUrl(run.level), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(run),
      });
      if (!response.ok) throw new Error("Could not save time");
      const result: unknown = await response.json();
      if (!result || typeof result !== "object" || !("ranked" in result))
        throw new Error("Missing leaderboard result");
      return result.ranked === true;
    },
  });
  return {
    stage,
    screen,
    canvas,
    note,
    card,
    cardTitle,
    cardRows,
    cardFoot,
    rematch,
    toLobby,
    mainAction,
    results,
    liveResults,
    levelRuns,
  };
}

// The touch buttons, twice: under a phone's own race, and filling the phone for a shared screen.
function pads(controls: HeldControls, className: string) {
  const row = el("div", "", className),
    left = el("div", "", "ef-cluster ef-cluster-left"),
    right = el("div", "", "ef-cluster ef-cluster-right");
  const set = new PadSet(controls);
  for (const each of TOUCH_BUTTONS) {
    const node = el("div", each.label, `ef-pad ef-pad-${each.id}`);
    node.setAttribute("role", "button");
    node.setAttribute("aria-label", each.hint);
    set.add(
      bindButton(surface(node), each.bits, (bits) =>
        controls.hold(`${className}:${each.id}`, bits),
      ),
    );
    if (each.id === "gas" || each.id === "brake") right.append(node);
    else left.append(node);
  }
  row.append(left, right);
  return { row, set };
}

export function mountRoomUI(host: LiveRoom) {
  const { page, access } = host;
  const {
    party,
    endpoints,
    social,
    app,
    withFlags,
    GUIDE,
    QUICK_GUIDE,
    header,
    keyHelp,
  } = page;
  const { solo } = host;
  const leave = () => {
    if (party) return;
    access.runtime.stop();
    location.href = withFlags(endpoints.appUrl());
  };

  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a race is on the screen (a link that
  // is retrying is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "ef-status" }),
    live = createNotice({ className: "ef-live" }),
    problem = createNotice({ className: "ef-alert" });
  const say = (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      live.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
      live.show(text, "info");
    }
  };
  const controls = new HeldControls((bits) => access.runtime.input(bits));
  /** Lets go of every key, button and pad: a menu opened, or the page lost focus. */
  let letGoAll = () => controls.clear();
  const menu = createGameMenu({
    ...GUIDE,
    onLobby: () => access.runtime.command({ type: "action", action: "lobby" }),
    onLeave: leave,
    onOpenChange: (open) => {
      if (open) letGoAll();
      else if (access.model?.riding) main.focus({ preventScroll: true });
    },
  });
  const roundControls = createRoundControls(QUICK_GUIDE);
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a race is on.
  const top = header([live.element, menu.element]);
  createTopBar({
    music: ELASTO_SONGS,
    element: top,
    onOpenChange: (open) => {
      if (open) {
        letGoAll();
        access.gamepads.letGo();
        access.captured.clear();
      } else if (access.model?.riding) main.focus({ preventScroll: true });
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  const lobbyUI = buildLobby(host);
  const {
    lobby,
    roster,
    start,
    lobbyNote,
    sharedTv,
    inviteCard,
    nameEntry,
    levelPicker,
    seriesOptions,
    mapTitle,
  } = lobbyUI;
  const raceUI = buildRace(host, leave);
  const { stage, screen, canvas, note, card, rematch, toLobby, results } =
    raceUI;
  screen.append(canvas, card, roundControls.element);

  const touch = pads(controls, "ef-touch"),
    controllerPads = pads(controls, "ef-controller-pads");
  letGoAll = () => {
    touch.set.release();
    controllerPads.set.release();
    controls.clear();
  };
  stage.append(screen, note, touch.row);
  // A phone's live race is the whole screen, drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: () => letGoAll(),
  });

  const controller = el("section", "", "ef-controller"),
    controllerHead = el("header", "", "ef-controller-head"),
    controllerName = el("b"),
    controllerState = el("span");
  controllerHead.append(controllerName, controllerState);
  const controllerResult = el("div", "", "ef-actions ef-controller-result"),
    controllerRematch = button("REMATCH", "fui-button-primary"),
    controllerLobby = button("LOBBY");
  controllerRematch.onclick = rematch;
  controllerLobby.onclick = toLobby;
  controllerResult.append(controllerLobby, controllerRematch);
  controller.append(controllerHead, controllerResult, controllerPads.row);

  const connecting = el("p", "Connecting to the room…", "ef-connecting"),
    closed = el("section", "", "ef-panel ef-closed"),
    closedRetry = button("TRY AGAIN", "ef-retry"),
    closedBack = el(
      "a",
      "BACK TO ELASTO FUSE",
      "fui-button-primary ef-closed-back",
    );
  closedBack.href = withFlags(endpoints.appUrl());
  closedRetry.onclick = () => location.reload();
  const closedActions = el("div", "", "ef-actions");
  closedActions.append(closedRetry, closedBack);
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Try again, start a new one, or play solo.",
    ),
    closedActions,
  );
  closed.hidden = true;
  const main = el("main", "", "ef-room");
  // Resuming a ride returns keyboard input here, outside the header's own keyboard controls.
  main.tabIndex = -1;
  main.setAttribute("aria-label", "Elasto Fuse play area");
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
  if (party) app.replaceChildren(main);
  else app.replaceChildren(top, main);
  const roomLayout = createRoomLayout({
    autoSeat: !party,
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    slotColor,
    slotLabel: (slot) => `${slotName(slot)} · Slot ${slot + 1}`,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    ...(inviteCard ? { invite: inviteCard } : {}),
    roster,
    // ADD FRIEND on a rider's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: CAPACITY,
    join: nameEntry.form,
    // Seated already: any open seat is a move, and what the seat is (a team, a colour) follows it.
    ownSlot: () => access.ownSeat?.slot,
    onMove: (slot) => {
      if (access.ownSeat)
        access.runtime.command({
          type: "join",
          name: access.ownSeat.name,
          slot,
        });
    },
    settings: [keyHelp()],
    layout: "configuration",
    modes: [mapTitle, seriesOptions, levelPicker.element],
    actions: [lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the riders scroll under them.
    actionsInHeader: true,
    extras: [sharedTv.element],
    status: status.element,
    ...(solo ? { compact: true, heading: "Solo ride" } : { heading: "Room" }),
  });
  lobby.hidden = true;
  stage.hidden = true;
  controller.hidden = true;
  nameEntry.form.hidden = true;
  return {
    ...lobbyUI,
    ...raceUI,
    say,
    controls,
    menu,
    roundControls,
    modalOpen,
    touch,
    controllerPads,
    letGoAll,
    playScreen,
    controller,
    controllerName,
    controllerState,
    controllerResult,
    connecting,
    closed,
    main,
    roomLayout,
  };
}
export type RoomUI = ReturnType<typeof mountRoomUI>;
