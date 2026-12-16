import QRCode from "qrcode";
import {
  button,
  createGameMenu,
  createInviteCard,
  createNameEntry,
  createNotice,
  createPlayScreen,
  createRoomLayout,
  createResultsScreen,
  createRoster,
  el,
  requestedRoomSlot,
} from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import {
  store,
  names,
  app,
  header,
  attract,
  social,
  controlHints,
  keyboardHint,
  arenaDisplay,
  TOUCH,
  GOAL,
  url,
} from "./app-shell.js";
import { createArena } from "./arena.js";
import { seatName } from "../online/names.js";
import { HeldControls } from "./controls.js";
import type { RoomContext } from "./room-context.js";
import { createMatchSettings } from "./match-settings.js";
import { createLoadouts } from "./loadouts.js";
import { createPads } from "./touch-pad.js";

export function createRoomUi(ctx: RoomContext, keyboardHeld: Set<string>) {
  const { display, solo, code } = ctx;
  const status = createNotice({ className: "liero-status" });
  const controls = new HeldControls(
    (bits) => ctx.runtime.input(bits),
    () => performance.now(),
  );
  const menu = createGameMenu({
    controls: controlHints(),
    touchControls: TOUCH,
    goal: GOAL,
    onLobby: () => ctx.runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      ctx.runtime.stop();
      location.href = url();
    },
    onOpenChange: (open) => {
      if (open) controls.release();
    },
  });
  const changeWeapons = button("CHANGE WEAPONS", "fui-game-menu-action");
  changeWeapons.dataset.fuiMenuDismiss = "";
  changeWeapons.hidden = true;
  changeWeapons.onclick = () => {
    controls.release();
    menu.close();
    if (
      ctx.last?.world?.worms.find((worm) => worm.id === ctx.me)
        ?.weaponsReady === false ||
      ctx.runtime.beginLoadout()
    )
      openLiveLoadout();
  };
  menu.element
    .querySelector(".fui-game-menu-navigation")!
    .append(changeWeapons);
  const top = header(
    [menu.element],
    (open) => {
      if (open) controls.release();
      else if (ctx.last?.stage === "running")
        canvas.focus({ preventScroll: true });
    },
    () => {
      controls.release();
      keyboardHeld.clear();
      hints.textContent = keyboardHint();
    },
  );
  const main = el("main", "", "liero-room"),
    lobby = el("section", "", "liero-lobby");
  main.dataset.display = String(display);
  const roster = createRoster({
    emptyText: "Take a seat or invite friends",
    removeBot: {
      className: "liero-remove",
      onRemove: (id) =>
        ctx.runtime.command({ type: "bot", action: "remove", id }),
    },
  });
  const start = button("START MATCH", "fui-button-primary"),
    addBot = button("+ ADD BOT"),
    note = el("p", "", "fui-lobby-note");
  start.onclick = () =>
    ctx.runtime.command({ type: "action", action: "start" });
  addBot.onclick = () =>
    ctx.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  const nameEntry = createNameEntry({
    normalize: (value) => seatName(value) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (name) => store.setItem(names.name, name),
    buttonText: "JOIN",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      ctx.runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });

  const loadouts = createLoadouts(ctx, () =>
    canvas.focus({ preventScroll: true }),
  );
  const { liveLoadout, loadoutHome, openLiveLoadout } = loadouts;
  const options = createMatchSettings(ctx);
  const { settingsPanel } = options;
  const invite = !solo
    ? createInviteCard({
        code,
        link: url(`?room=${code}`),
        qr: (link) => QRCode.toDataURL(link, { margin: 1, width: 360 }),
      })
    : undefined;
  const tv = button("OPEN TV SCREEN");
  tv.onclick = () =>
    window.open(
      url(`?room=${code}&display=1`),
      "_blank",
      "popup,width=1280,height=800,noopener",
    );
  const play = el("section", "", "liero-play"),
    hud = el("div", "", "liero-hud"),
    score = el("div", "", "liero-scores");
  const round = el("strong"),
    weapon = el("span"),
    clock = el("span");
  hud.append(round, weapon, clock);
  const arenaWrap = el("div", "", "liero-arena"),
    canvas = el("canvas");
  canvas.setAttribute("aria-label", "Live neon cave deathmatch");
  canvas.tabIndex = 0;
  const overlay = el("div", "", "liero-overlay"),
    banner = el("h1"),
    message = el("p"),
    actions = el("div", "", "liero-actions");
  const chooseAgain = button("CHOOSE WEAPONS", "fui-button-primary");
  chooseAgain.onclick = openLiveLoadout;
  actions.append(chooseAgain);
  overlay.append(banner, message, actions);
  arenaWrap.append(canvas, overlay);
  const arena = createArena(canvas, arenaDisplay(solo)),
    hints = el("p", keyboardHint(), "liero-hints"),
    pad = el("div", "", "liero-pad");

  const { weaponButtons, weaponBar } = createPads(pad, controls, () =>
    canControl(),
  );
  const connection = el("div", "", "liero-connection");
  const lobbyStatus = el("div", "");
  connection.append(el("strong", code, "liero-code"), status.element);
  play.append(hud, score, arenaWrap, weaponBar, hints, pad);
  play.hidden = true;
  // A phone's live match is the whole screen, drawn turned when the phone is upright; the pads move under the thumbs.
  const playScreen = createPlayScreen({
    stage: play,
    wide: true,
    onChange: () => {
      controls.release();
      measureMinimapTop();
    },
  });
  const menuButton = top.querySelector(".fui-top-bar-toggle");
  let minimapTop = 0;
  const measureMinimapTop = () => {
    if (playScreen.mode() === "off" || !menuButton) {
      minimapTop = 0;
      return;
    }
    const box = menuButton.getBoundingClientRect();
    minimapTop =
      (playScreen.mode() === "turned"
        ? window.innerWidth - box.left
        : box.bottom) + 6;
  };
  window.addEventListener("resize", measureMinimapTop);
  main.append(connection, nameEntry.form, lobby, play, liveLoadout.dialog);
  const results = createResultsScreen({
    onAction: (action) =>
      ctx.runtime.command({
        type: "action",
        action: action === "rematch" ? "rematch" : "lobby",
      }),
    onBack: () => {
      ctx.runtime.stop();
      location.href = url();
    },
    backText: "Leave",
  });
  app.replaceChildren(top, main, results.element);
  createRoomLayout({
    element: lobby,
    invite: invite?.element,
    roster,
    capacity: 5,
    join: nameEntry.form,
    addAI: addBot,
    primaryAction: start,
    actionsInHeader: true,
    heading: solo ? "Solo match" : "Room",
    status: lobbyStatus,
    layout: "configuration",
    configuration: [loadoutHome],
    actions: [note, tv, start],
    settings: [settingsPanel],
    compact: solo,
    background: attract,
    ownSlot: () =>
      ctx.last?.seats.find((seat) => seat.id === ctx.me && !seat.watcher)?.slot,
    onMove: (slot) => {
      const seat = ctx.last?.seats.find((seat) => seat.id === ctx.me);
      if (seat) ctx.runtime.command({ type: "join", name: seat.name, slot });
    },
    playerName: () => social.playerName(undefined) ?? undefined,
    friends: social.friends,
  });
  const canControl = () =>
    !display &&
    ctx.last?.stage === "running" &&
    !!ctx.last.seats.find(
      (seat) => seat.id === ctx.me && !seat.watcher && seat.connected,
    ) &&
    ctx.last.world?.worms.find((worm) => worm.id === ctx.me)?.weaponsReady !==
      false &&
    !menu.isOpen() &&
    !document.querySelector("dialog[open]") &&
    !playtestInputBlocked(document);

  return {
    resultKey: "",
    scoreKey: "",
    status,
    controls,
    menu,
    changeWeapons,
    main,
    lobby,
    roster,
    start,
    addBot,
    note,
    nameEntry,
    loadouts,
    options,
    tv,
    play,
    score,
    round,
    weapon,
    clock,
    canvas,
    overlay,
    banner,
    message,
    actions,
    chooseAgain,
    arena,
    hints,
    pad,
    weaponBar,
    weaponButtons,
    connection,
    lobbyStatus,
    playScreen,
    get minimapTop() {
      return minimapTop;
    },
    measureMinimapTop,
    results,
    canControl,
  };
}
export type RoomUi = ReturnType<typeof createRoomUi>;
