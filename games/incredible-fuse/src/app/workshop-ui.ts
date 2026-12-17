import QRCode from "qrcode";
import {
  button,
  createGameMenu,
  createInviteCard,
  createNameEntry,
  createNotice,
  createPlayScreen,
  createResultsScreen,
  createRoomLayout,
  createRoster,
  createSharedTvOption,
  el,
  requestedRoomSlot,
} from "fuse-ui";
import {
  CAPACITY,
  seatName,
  type IncredibleFuseSettings,
} from "../game/index.js";
import { FREE_WORKSHOP } from "../game/machine.js";
import { createAttract } from "./attract.js";
import { createBench } from "./bench.js";
import { downloadWorkshop } from "./local-workshop.js";
import type { IncredibleFuseRuntime } from "./runtime.js";
import type { Session } from "./session.js";
import {
  app,
  endpoints,
  header,
  help,
  names,
  pageUrl,
  puzzleChoice,
  social,
  store,
} from "./workshop-page.js";

export interface Workshop {
  session: Extract<Session, { kind: "room" | "solo" }>;
  code: string;
  display: boolean;
  solo: boolean;
  settings: IncredibleFuseSettings;
  ownSeat: { slot: number; name: string } | undefined;
  me: string;
  readonly runtime: IncredibleFuseRuntime;
}

function makeStage(room: Workshop) {
  const { solo } = room;
  const main = el("main", "", "machine-room");
  const lobby = el("section", "", "machine-lobby");
  const stage = el("section", "", "machine-stage");
  stage.hidden = true;
  const bench = createBench({
    frames: window,
    now: () => performance.now(),
    onCommand: (command) => room.runtime.play(command),
  });
  stage.append(bench.element);
  // A phone's live puzzle is the whole screen: the 8:5 bench is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: () => bench.cancel(),
  });
  const save = button("Save machine", "fui-button");
  save.hidden = true;
  save.onclick = () => {
    const machine = room.runtime.roomState()?.machine;
    if (solo && machine?.puzzle === FREE_WORKSHOP) downloadWorkshop(machine);
  };
  if (solo) stage.append(save);
  const completion = el("dialog", "", "machine-completion");
  completion.setAttribute("aria-label", "Puzzle complete");
  const inspectResult = button("Puzzle complete · View result", "fui-button");
  inspectResult.hidden = true;
  inspectResult.onclick = () => completion.showModal();
  stage.append(inspectResult);
  const results = createResultsScreen({
    document,
    onBack: () => completion.close(),
    backText: "View machine",
    onAction: (id) => {
      if (id === "next") {
        // Apply the selection before the rematch on the same tick. Keeping
        // this document alive also keeps the radio playing through results.
        const puzzleIndex = room.settings.puzzleIndex + 1;
        if (
          solo &&
          room.runtime.command({
            type: "settings",
            settings: { ...room.settings, puzzleIndex },
          }) &&
          room.runtime.command({ type: "action", action: "rematch" })
        )
          history.replaceState(
            null,
            "",
            pageUrl({ solo: "1", puzzle: String(puzzleIndex) }),
          );
        return;
      }
      room.runtime.command({
        type: "action",
        action: id === "replay" ? "rematch" : "lobby",
      });
    },
  });
  results.element.removeAttribute("role");
  completion.append(results.element);
  completion.addEventListener("close", () => {
    if (!inspectResult.hidden) inspectResult.focus();
  });
  return {
    main,
    lobby,
    stage,
    bench,
    playScreen,
    save,
    completion,
    inspectResult,
    results,
  };
}

function makeLobby(room: Workshop) {
  const { solo, code } = room;
  const roster = createRoster({ emptyText: "Waiting for builders" });
  const choice = puzzleChoice(room.settings.puzzleIndex);
  choice.select.onchange = () => {
    if (
      !room.runtime.command({
        type: "settings",
        settings: {
          ...room.settings,
          puzzleIndex: choice.select.selectedIndex,
        },
      })
    )
      choice.update(room.settings.puzzleIndex);
  };
  const start = button("Start puzzle", "fui-button-primary");
  start.onclick = () =>
    room.runtime.command({ type: "action", action: "start" });
  const name = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    onSubmit: (value) => {
      store.setItem(names.name, value);
      room.runtime.command({
        type: "join",
        name: value,
        slot: requestedRoomSlot(name.form),
      });
    },
  });
  name.form.hidden = true;
  const shared = createSharedTvOption({
    onChange: (display) => {
      const sent = room.runtime.command({
        type: "settings",
        settings: { ...room.settings, display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(pageUrl({ room: code, display: "1" }), "_blank", "noopener"),
  });
  const invite = solo
    ? undefined
    : createInviteCard({
        code,
        link: endpoints.appUrl("?room=" + code),
        qr: (text) => QRCode.toDataURL(text, { width: 360, margin: 1 }),
      });
  return { roster, choice, start, name, shared, invite };
}

export function mountWorkshop(room: Workshop) {
  const { solo } = room;
  const live = createNotice({ className: "machine-live" });
  const status = createNotice();
  const leave = () => {
    room.runtime.stop();
    location.href = pageUrl();
  };
  const menu = createGameMenu({
    ...help,
    onLobby: () => room.runtime.command({ type: "action", action: "lobby" }),
    onLeave: leave,
  });
  const screen = makeStage(room);
  const { main, lobby, stage, completion } = screen;
  const seats = makeLobby(room);
  const { roster, choice, start, name, shared, invite } = seats;
  if (!solo) stage.prepend(live.element);
  main.append(name.form, lobby, stage, completion);
  app.replaceChildren(header([menu.element]), main);
  const layout = createRoomLayout({
    element: lobby,
    roster,
    capacity: CAPACITY,
    compact: solo,
    join: name.form,
    friends: social.friends,
    background: createAttract,
    mainMenuHref: pageUrl(),
    heading: solo ? "Solo workshop" : "Workshop room",
    ownSlot: () => room.ownSeat?.slot,
    onMove: (slot) => {
      if (room.ownSeat)
        room.runtime.command({ type: "join", slot, name: room.ownSeat.name });
    },
    playerName: () => social.playerName(store.getItem(names.name)) ?? undefined,
    primaryAction: start,
    actionsInHeader: true,
    invite: invite?.element,
    extras: solo ? [] : [shared.element],
    layout: "configuration",
    configuration: [choice.element],
    status: status.element,
  });
  return { ...screen, ...seats, menu, status, live, layout };
}
export type WorkshopUI = ReturnType<typeof mountWorkshop>;
