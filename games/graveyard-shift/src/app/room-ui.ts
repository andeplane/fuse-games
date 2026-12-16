import { createGameMenu } from "fuse-ui";
import { requestedRoomSlot } from "fuse-ui";
import QRCode from "qrcode";
import {
  button,
  createRoomLayout,
  createInviteCard,
  createNameEntry,
  createNotice,
  createRoster,
  createResultsScreen,
  createSharedTvOption,
  el,
} from "fuse-ui";
import { seatName } from "../online/names.js";
import { createSeatAdmission } from "./session.js";
import { installControls } from "./controls.js";
import type { Page } from "./page.js";

export interface RoomOptions {
  solo: boolean;
  code: string;
  display: boolean;
}
export function buildRoom(
  page: Page,
  { solo, code }: RoomOptions,
  leave: () => void,
) {
  const {
    app,
    store,
    names,
    party,
    social,
    liveRoom,
    url,
    header,
    HOW_TO_PLAY,
    handbook,
    canvas,
  } = page;
  // The room's state is one line: at the room's foot while it waits, in the bar during a shift. What went wrong is
  // said apart from it, above the room. The room's code is on its invitation.
  const status = createNotice({ className: "gs-status" }),
    live = createNotice({ className: "gs-live" }),
    problem = createNotice({ className: "gs-alert" });
  // The room gone: nothing that arrives afterwards may take that off the screen.
  let over = false;
  const say = (text: string, tone: "info" | "error", last = false) => {
    if (over) return;
    over = last;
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
  // Leaving and reconnecting are the bar's menu's: the room has Back, a shift has only the bar. The shared game
  // menu gives the host Back to lobby during a shift and everyone Main menu, as in every game.
  const gameMenu = createGameMenu({
      ...HOW_TO_PLAY,
      onLobby: () =>
        liveRoom.runtime?.command({ type: "action", action: "lobby" }),
      onLeave: leave,
    }),
    retry = button("RECONNECT", "retry"),
    menu = el("div", "", "gs-menu");
  const coarse = () => matchMedia("(pointer: coarse)").matches;
  gameMenu.update({ canLobby: false, canLeave: !party, touch: coarse() });
  retry.onclick = () => location.reload();
  menu.append(gameMenu.element, retry);
  if (!party) app.append(header([live.element, menu], leave));
  const main = el("main", "", "room"),
    lobby = el("section", "", "lobby"),
    roster = createRoster({ emptyText: "Waiting for the night crew" }),
    add = button("+ ADD BOT"),
    ready = button("READY", "primary"),
    help = button("HOW TO PLAY");
  help.onclick = handbook;
  const lobbyNote = el(
      "p",
      "Every human hunter presses READY. Bots are always ready.",
      "fui-lobby-note",
    ),
    rules = el("p", "90 seconds. Two shrines. Only banked energy counts.");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates, once the room has taken it.
  const sharedTv = createSharedTvOption({
    className: "gs-tv-option",
    onChange: (display) => {
      const sent =
        liveRoom.runtime?.command({
          type: "settings",
          settings: { display },
        }) ?? false;
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(url(`?room=${code}&display=1`), "_blank", "noopener"),
  });
  add.onclick = () =>
    liveRoom.runtime?.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(add),
    });
  ready.onclick = () => liveRoom.runtime?.readyUp();
  if (!solo && !party) {
    const invite = createInviteCard({
      code,
      link: url(`?room=${code}`),
      qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 240 }),
    });
    lobby.append(invite.element);
  }
  const rememberedName = social.playerName(store.getItem(names.name)) ?? null;
  const admission = createSeatAdmission(rememberedName, (playerName) =>
    liveRoom.runtime?.command({
      type: "join",
      name: playerName,
      slot: requestedRoomSlot(name.form),
    }),
  );
  const name = createNameEntry({
    initial: rememberedName ?? "",
    normalize: (v) => seatName(v) ?? "",
    onInput: (v) => store.setItem(names.name, v),
    buttonText: "JOIN CREW",
    onSubmit: (v) => {
      store.setItem(names.name, v);
      admission.submit(v);
    },
  });
  const play = el("section", "", "play"),
    hud = el("div", "", "hud"),
    timer = el("strong", "01:30", "clock"),
    scores = el("div", "", "scores"),
    c = canvas(),
    hint = el("p", "Move · Vacuum · Carry · Contain", "hint"),
    pad = el("section", "", "pad"),
    personal = el("p", "", "personal");
  hud.append(scores, timer);
  play.append(hud, c, hint, personal, pad);
  const controls = installControls(page, c, play, pad);
  // The result: the shared results screen over the page, on the TV and a phone controller too.
  const results = createResultsScreen({
    document,
    onBack: leave,
    backText: "Leave",
    onAction: (id) => {
      if (id === "rematch") liveRoom.runtime?.readyUp();
      else liveRoom.runtime?.command({ type: "action", action: "lobby" });
    },
  });
  main.append(problem.element, name.form, lobby, play, results.element);
  ready.hidden = true;
  add.hidden = true;
  play.hidden = true;
  name.form.hidden = true;
  lobby.hidden = !!party;
  app.append(main);
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  createRoomLayout({
    autoSeat: !party,
    // Seated already: any open seat is a move, and the hunter's colour follows it.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        liveRoom.runtime?.command({ type: "join", name: ownSeat.name, slot });
    },
    primaryAction: ready,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    friends: social.friends,
    capacity: 5,
    join: name.form,
    addAI: add,
    settings: [rules, help],
    actions: [lobbyNote],
    actionsInHeader: true,
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo shift" }
      : { heading: "Room", extras: [sharedTv.element] }),
  });
  return {
    main,
    lobby,
    name,
    play,
    pad,
    personal,
    add,
    sharedTv,
    gameMenu,
    coarse,
    ready,
    results,
    roster,
    timer,
    scores,
    hint,
    c,
    controls,
    admission,
    say,
    rememberSeat(value: typeof ownSeat) {
      ownSeat = value;
    },
  };
}
export type RoomUI = ReturnType<typeof buildRoom>;
