import {
  requestedRoomSlot,
  button,
  createControllerRow,
  createGameMenu,
  createInviteCard,
  createRoomLayout,
  createNameEntry,
  createNotice,
  createPlayScreen,
  createResultsScreen,
  createRoster,
  createSharedTvOption,
  el,
} from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { seatName, type FuseheadsSettings } from "../game/index.js";
import {
  createInputs,
  controls,
  coopControls,
  goal,
  padBindings,
  touchControls,
} from "./controls.js";
import { createArena } from "../art/renderer.js";
import type { FuseheadsRuntime } from "./runtime.js";
import { social, store, names, app, link, packPicker, header } from "./page.js";
import type { RoomSession } from "./room-session.js";
import QRCode from "qrcode";

export type RoomScreen = ReturnType<typeof mountRoom>;

export function mountRoom(
  { localPair, code }: RoomSession,
  solo: boolean,
  runtime: () => FuseheadsRuntime,
  settings: () => FuseheadsSettings,
) {
  // ---- the page ----
  // The room's line is at the room's foot; during a match the same words are in the bar. `say` writes both, and
  // once the room is over nothing later replaces that.
  const status = createNotice({ className: "fuseheads-room-status" }),
    live = createNotice({ className: "fuseheads-status" }),
    pack = packPicker();
  let over = false;
  const say = (text: string, tone: "info" | "error", last = false) => {
    if (over) return;
    over = last;
    status.show(text, tone);
    live.show(text, tone);
  };
  const menu = createGameMenu({
    controls: localPair ? coopControls : controls,
    touchControls,
    goal,
    onLobby: () => runtime().command({ type: "action", action: "lobby" }),
    onLeave: () => {
      runtime().stop();
      location.href = link();
    },
    onOpenChange: (open) => {
      inputs.clear();
      if (!open && main.dataset.phase === "running")
        main.focus({ preventScroll: true });
    },
  });
  const top = header([live.element, menu.element], () => inputs.clear());

  // The shared room owns invitations, seats and the start action.
  const lobby = el("section", "", "fuseheads-lobby"),
    roster = createRoster({ emptyText: "Nobody has joined yet" }),
    start = button("START MATCH", "fui-button-primary fuseheads-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates, once the room has taken it.
  pack.select.onchange = () =>
    runtime().command({
      type: "settings",
      settings: {
        ...settings(),
        pack: pack.select.value === "bonus" ? "bonus" : "original",
      },
    });
  const sharedTv = createSharedTvOption({
    className: "fuseheads-tv-option",
    onChange: (display) => {
      const sent = runtime().command({
        type: "settings",
        settings: { ...settings(), display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(link({ room: code, display: "1" }), "_blank", "noopener"),
  });
  const inviteLink = link({ room: code });
  if (!solo) {
    const invite = createInviteCard({
      code,
      link: inviteLink,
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
      runtime().command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  lobby.append(roster.element);
  start.onclick = () => runtime().command({ type: "action", action: "start" });

  const table = el("section", "", "fuseheads-play");
  const canvas = el("canvas", "", "fuseheads-arena");
  canvas.width = 640;
  canvas.height = 480;
  canvas.setAttribute("aria-label", "Fuseheads playfield");
  const arena = createArena(canvas);
  const roundLine = el("p", "", "fuseheads-round");
  const inputs = createInputs(localPair, (mask, slot) =>
    runtime().play(mask, localPair ? slot : undefined),
  );
  const pad = createControllerRow({
    buttons: padBindings.map(({ bit, label }) => ({
      label,
      onPress: () => inputs.touch(bit, true),
      onRelease: () => inputs.touch(bit, false),
    })),
    className: "fui-controller fuseheads-pad",
  });
  const viewport = el("div", "", "fuseheads-viewport");
  viewport.append(canvas, pad.element);
  table.append(viewport, roundLine);
  const playScreen = createPlayScreen({
    stage: table,
    wide: true,
    onChange: () => inputs.clear(),
  });

  // The result of a match: the shared results screen over the page, on the TV and a phone controller too.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => {
      runtime().stop();
      location.href = link();
    },
    backText: "Leave",
    onAction: (id) =>
      runtime().command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const main = el("main", "", "fuseheads-room");
  main.tabIndex = -1;
  main.dataset.local = String(solo);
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
    capacity: 2,
    join: nameEntry.form,
    // Seated already: any open seat is a move.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat)
        runtime().command({ type: "join", name: ownSeat.name, slot });
    },
    friends: social.friends,
    settings: [pack.label],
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
    pack,
    say,
    menu,
    lobby,
    roster,
    start,
    lobbyNote,
    sharedTv,
    nameEntry,
    table,
    canvas,
    arena,
    roundLine,
    inputs,
    pad,
    playScreen,
    results,
    main,
    get over() {
      return over;
    },
    setOwnSeat(seat: typeof ownSeat) {
      ownSeat = seat;
    },
  };
}
export function bindKeys(
  { inputs, menu }: RoomScreen,
  canControl: () => boolean,
) {
  function key(event: KeyboardEvent) {
    const down = event.type === "keydown";
    if (
      !canControl() ||
      (down &&
        (menu.isOpen() ||
          playtestInputBlocked(document) ||
          document.querySelector("dialog[open]") ||
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLSelectElement))
    )
      return;
    if (inputs.key(event.code, down) || (down && event.code === "ArrowDown"))
      event.preventDefault();
  }
  document.addEventListener("keydown", key);
  document.addEventListener("keyup", key);
  window.addEventListener("blur", inputs.clear);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) inputs.clear();
  });
}
