import { createPlayScreen, createTopBar } from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createGameMenu,
  createInviteCard,
  createNameEntry,
  createNotice,
  createRoomLayout,
  createRoster,
  createLiveResults,
  createResultsScreen,
  createSharedTvOption,
  createRoundControls,
  el,
} from "fuse-ui";
import {
  COMBAT_MODES,
  DOWN,
  FIRE,
  LEFT,
  LIFT_MODES,
  RIGHT,
  UP,
  WIN_TARGETS,
  type Settings,
} from "../engine/index.js";
import { seatName } from "../online/names.js";
import { HeldControls } from "./controls.js";
import type { FlightRoom } from "./room.js";

/** A button that holds `bits` while a pointer is down on it. */
function holdButton(
  label: string,
  className: string,
  bits: number,
  controls: HeldControls,
): HTMLButtonElement {
  const pad = button(label, className);
  const source = `pad:${className}:${label}`;
  const down = (event: PointerEvent) => {
    if (playtestInputBlocked(document)) return;
    event.preventDefault();
    try {
      // Keeps the press while the thumb slides off the pad; a pointer the browser no longer tracks cannot be captured.
      pad.setPointerCapture(event.pointerId);
    } catch {
      /* the press still holds until pointerup */
    }
    pad.classList.add("held");
    controls.hold(source, bits);
  };
  const up = () => {
    pad.classList.remove("held");
    controls.hold(source, 0);
  };
  pad.addEventListener("pointerdown", down);
  pad.addEventListener("pointerup", up);
  pad.addEventListener("pointercancel", up);
  pad.addEventListener("lostpointercapture", up);
  pad.addEventListener("contextmenu", (event) => event.preventDefault());
  return pad;
}

function buildLobby(host: FlightRoom) {
  const { page, access, code, solo } = host;
  const {
    party,
    endpoints,
    social,
    store,
    names,
    chosenAvatar,
    withFlags,
    keyHelp,
  } = page;
  // Lobby.
  const lobby = el("section", "", "fc-lobby"),
    lobbyMain = el("div", "", "fc-lobby-main"),
    lobbySide = el("aside", "", "fc-lobby-side"),
    roster = createRoster({
      emptyText: "No pilots yet",
      removeBot: {
        className: "fc-remove",
        onRemove: (id) =>
          access.runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "fc-add-bot"),
    start = button("TAKE OFF", "fui-button-primary fc-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates.
  const sharedTv = createSharedTvOption({
    className: "fc-tv-option",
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
  if (!solo && !party) {
    const invite = createInviteCard({
      code,
      link: endpoints.appUrl(`?room=${code}`),
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
    });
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
        slot: requestedRoomSlot(nameEntry.form),
        name,
        avatarId: chosenAvatar(),
      });
    },
  });
  lobbyMain.append(
    el("h2", "PILOTS", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  addBot.onclick = () =>
    access.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () =>
    access.runtime.command({ type: "action", action: "start" });

  // Flight rules: the host's to change.
  const rules = el("div", "", "fc-rules");
  const choice = <K extends keyof Settings>(
    key: K,
    label: string,
    options: readonly [Settings[K], string][],
  ) => {
    const row = el("label", "", "fc-rule"),
      select = el("select");
    select.name = key;
    for (const [value, text] of options) {
      const option = el("option", text);
      option.value = String(value);
      select.append(option);
    }
    select.onchange = () => {
      const picked = options.find(([value]) => String(value) === select.value);
      if (!picked) return;
      access.runtime.command({
        type: "settings",
        settings: { ...access.settings, [key]: picked[0] },
      });
    };
    row.append(el("span", label), select);
    rules.append(row);
    return (value: Settings[K], editable: boolean) => {
      if (select.value !== String(value)) select.value = String(value);
      select.disabled = !editable;
    };
  };
  const liftText = {
    classic: "Classic: hold to climb",
    thrust: "DEV trial: W/S thrust",
  };
  const combatText = {
    all: "Shots + bumps",
    shoot: "Shots only",
    bump: "Bumps only",
    off: "No combat",
  };
  const showLift = choice(
    "lift",
    "CONTROLS",
    LIFT_MODES.map((mode) => [mode, liftText[mode]] as const),
  );
  const showCombat = choice(
    "combat",
    "NUDGES",
    COMBAT_MODES.map((mode) => [mode, combatText[mode]] as const),
  );
  const showPowerUps = choice("powerUps", "POWER-UPS", [
    [true, "On"],
    [false, "Off"],
  ]);
  const showWins = choice(
    "wins",
    "CROWNS TO WIN",
    WIN_TARGETS.map((wins) => [wins, String(wins)] as const),
  );
  const lobbyActions = el("div", "", "fc-lobby-actions");
  lobbyActions.append(start);
  lobbySide.append(
    el("h2", "FLIGHT RULES", "fui-lobby-title"),
    rules,
    el(
      "p",
      "The W/S trial is a developer experiment: W flies up, S flies down, and the chopper hovers when neither is held.",
      "fc-dev-note",
    ),
    lobbyNote,
    lobbyActions,
    keyHelp(),
  );
  lobby.append(lobbyMain, lobbySide);

  return {
    lobby,
    lobbySide,
    roster,
    addBot,
    start,
    lobbyNote,
    sharedTv,
    nameEntry,
    rules,
    showLift,
    showCombat,
    showPowerUps,
    showWins,
  };
}
function buildStage(host: FlightRoom) {
  const { page, access, leaveRoom } = host;
  const { logo } = page;
  // The cave: canvas, HUD, banner and the result card on one 16:9 screen.
  const stage = el("section", "", "fc-stage"),
    screen = el("div", "", "fc-screen"),
    canvas = el("canvas", "", "fc-canvas") as HTMLCanvasElement,
    hud = el("div", "", "fc-hud"),
    cardsRow = el("div", "", "fc-cards"),
    time = el("div", "", "fc-time"),
    timeValue = el("b", "00:00.0"),
    progress = el("i"),
    roundLine = el("small", "", "fc-round"),
    legend = el("div", "", "fc-legend"),
    banner = el("div", "", "fc-banner"),
    bannerTitle = el("strong"),
    bannerDetail = el("span"),
    note = el("div", "", "fc-note");
  const bar = el("span", "", "fc-progress");
  bar.append(progress);
  time.append(el("small", "TIME"), timeValue, bar);
  legend.append(el("h3", "RACE TO SURVIVE!"));
  const legendList = el("ul");
  for (const [icon, text] of [
    ["scroll", "SCROLLS RIGHT"],
    ["crush", "AVOID THE CRUSH ZONE"],
    ["power", "PICK UP POWER-UPS"],
    ["hit", "HIT RIVALS"],
    ["exit", "REACH THE EXIT"],
  ]) {
    const item = el("li", "");
    item.append(el("i", "", `fc-icon fc-icon-${icon}`), el("span", text));
    legendList.append(item);
  }
  legend.append(legendList);
  banner.append(bannerTitle, bannerDetail);
  const hudLogo = logo();
  hudLogo.classList.add("fc-hud-logo");
  hud.append(hudLogo, cardsRow, time, roundLine, legend, banner, note);
  // The result: the shared results screen over the page, on a phone controller too.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: leaveRoom,
    backText: "Leave",
    onAction: (id) =>
      access.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  screen.append(canvas, hud);

  return {
    stage,
    screen,
    canvas,
    cardsRow,
    timeValue,
    progress,
    roundLine,
    legend,
    banner,
    bannerTitle,
    bannerDetail,
    note,
    results,
    liveResults,
  };
}
function mountControls(
  host: FlightRoom,
  { stage, screen }: ReturnType<typeof buildStage>,
) {
  const { access } = host;
  // Touch pads over the screen, and the phone controller for a shared screen.
  const controls = new HeldControls((bits) => access.runtime.input(bits));
  const touch = el("div", "", "fc-touch"),
    touchLeft = el("div", "", "fc-touch-side"),
    touchRight = el("div", "", "fc-touch-side fc-touch-right");
  const pads = (into: HTMLElement[], big: boolean) => {
    const [left, right] = into;
    const liftPad = holdButton(
        big ? "HOLD TO CLIMB" : "LIFT",
        "fc-pad fc-pad-lift",
        UP,
        controls,
      ),
      divePad = holdButton("DIVE", "fc-pad fc-pad-dive", DOWN, controls);
    left!.append(
      holdButton("◀", "fc-pad fc-pad-left", LEFT, controls),
      holdButton("▶", "fc-pad fc-pad-right", RIGHT, controls),
    );
    right!.append(
      holdButton("FIRE", "fc-pad fc-pad-fire", FIRE, controls),
      divePad,
      liftPad,
    );
    return { liftPad, divePad };
  };
  const touchPads = pads([touchLeft, touchRight], false);
  touch.append(touchLeft, touchRight);
  stage.append(screen, touch);
  // A phone's live match is the whole screen; the 16:9 cave is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: () => controls.clear(),
  });

  const controller = el("section", "", "fc-controller"),
    controllerHead = el("header", "", "fc-controller-head"),
    controllerName = el("b"),
    controllerState = el("span"),
    controllerLeft = el("div", "", "fc-controller-side"),
    controllerRight = el("div", "", "fc-controller-side fc-controller-right");
  controllerHead.append(
    el("span", "", "fc-helmet"),
    controllerName,
    controllerState,
  );
  const controllerPads = pads([controllerLeft, controllerRight], true);
  const controllerBody = el("div", "", "fc-controller-body");
  controllerBody.append(controllerLeft, controllerRight);
  controller.append(controllerHead, controllerBody);

  return {
    controls,
    touch,
    touchPads,
    playScreen,
    controller,
    controllerName,
    controllerState,
    controllerPads,
  };
}

export function mountRoom(host: FlightRoom) {
  const { page, access, solo, leaveRoom } = host;
  const {
    party,
    endpoints,
    social,
    pilotPicker,
    app,
    withFlags,
    controllerGuide,
    header,
  } = page;
  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a match is on the screen (a link that
  // is retrying or a pilot who lags is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "fc-status" }),
    live = createNotice({ className: "fc-live" }),
    problem = createNotice({ className: "fc-alert" });
  problem.element.setAttribute("role", "alert");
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
  const menu = createGameMenu({
    ...controllerGuide,
    onLobby: () => access.runtime.command({ type: "action", action: "lobby" }),
    onLeave: leaveRoom,
    onOpenChange: (open) => {
      if (open) controls.clear();
    },
  });
  const roundControls = createRoundControls(controllerGuide);
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a match is on.
  const top = header([live.element, menu.element]);
  createTopBar({
    music: false,
    element: top,
    onOpenChange: (open) => {
      if (open) {
        controls.clear();
        access.captured.clear();
      } else if (
        access.model?.flying &&
        top.contains(document.activeElement) &&
        !document.querySelector("dialog[open]")
      )
        main.focus({ preventScroll: true });
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  const lobbyUI = buildLobby(host);
  const flight = buildStage(host);
  const pads = mountControls(host, flight);
  const {
    lobby,
    roster,
    addBot,
    start,
    lobbyNote,
    sharedTv,
    nameEntry,
    rules,
  } = lobbyUI;
  const { stage, screen, results } = flight;
  const { controls, controller } = pads;
  // Until the first frame nothing of the room shows, so a room that turns out not to exist never offers its controls.
  const connecting = el("p", "Connecting to the room…", "fc-connecting"),
    closed = el("section", "", "fc-closed"),
    closedBack = el(
      "a",
      "BACK TO FUSE CHOPPERS",
      "fui-button-primary fc-closed-back",
    );
  closedBack.href = withFlags(endpoints.appUrl());
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Start a new one, or play solo.",
    ),
    closedBack,
  );
  closed.hidden = true;
  const main = el("main", "", "fc-room");
  main.tabIndex = -1;
  // The name form stands above every screen: a newcomer mid-match picks a name and flies from the next round.
  screen.append(roundControls.element);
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
  app.replaceChildren(top, main);
  if (party) top.remove();
  createRoomLayout({
    autoSeat: !party,
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: 5,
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
    appearance: [pilotPicker()],
    addAI: addBot,
    settings: [rules],
    actions: [lobbyNote],
    // Back, Settings and TAKE OFF lead the room and stay there; the invitation and the pilots scroll under them.
    actionsInHeader: true,
    extras: [sharedTv.element],
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo vs bots" }
      : { heading: "Room" }),
  });
  lobby.hidden = true;
  stage.hidden = true;
  controller.hidden = true;
  nameEntry.form.hidden = true;

  return {
    ...lobbyUI,
    ...flight,
    ...pads,
    status,
    live,
    problem,
    say,
    menu,
    roundControls,
    modalOpen,
    connecting,
    closed,
    main,
  };
}
export type FlightUI = ReturnType<typeof mountRoom>;
