import {
  cyberfuseGame,
  seatName,
  type CyberfuseSettings,
} from "../game/index.js";
import QRCode from "qrcode";
import {
  button,
  createInviteCard,
  createRoomLayout,
  createNameEntry,
  createNotice,
  createResultsScreen,
  createRoster,
  createSharedTvOption,
  requestedRoomSlot,
  el,
} from "fuse-ui";
import { type createPlayMetrics } from "fuse-ui/play-metrics";
import type { createGameSocial } from "fuse-ui/social";
import type { GameAudio } from "fuse-ui/game-audio";
import type { createEndpoints } from "fuse-network-fe";
import { createArena } from "./arena.js";
import { guide } from "./controls.js";
import { createDifficulty } from "./difficulty.js";
import { createBriefing } from "./briefing.js";
import type { Store, keys } from "./session.js";
import type { CyberfuseRuntime } from "./runtime.js";
interface RoomEnvironment {
  audio: GameAudio;
  home: (qs?: string) => string;
  app: HTMLElement;
  store: Store;
  names: ReturnType<typeof keys>;
  endpoints: ReturnType<typeof createEndpoints>;
  social: ReturnType<typeof createGameSocial>;
  header: (
    extra: HTMLElement[],
    onOpenChange: (open: boolean) => void,
  ) => HTMLElement;
  background: (
    host: HTMLElement,
  ) => Promise<ReturnType<typeof import("./attract.js").createAttract>>;
  reportPlay: ReturnType<typeof createPlayMetrics>;
}

export interface RoomContext extends RoomEnvironment {
  readonly runtime: CyberfuseRuntime;
  settings: CyberfuseSettings;
  solo: boolean;
  code: string;
  display: boolean;
  couch: boolean;
  me: string;
  manager: boolean;
  phase: string;
  ownSeat?: { name: string; slot: number };
}

export function setupRoom(context: RoomContext) {
  const { app, home, store, names, social, endpoints, header, background } =
    context;
  const { code, settings, solo, couch } = context;
  const main = el("main", "", "cyberfuse-room"),
    lobby = el("section", "", "cyberfuse-lobby"),
    arena = el("section", "", "cf-arena"),
    canvas = el("canvas");
  arena.hidden = true;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "Cyberfuse mission");
  const status = createNotice(),
    live = createNotice({ className: "cyberfuse-status" });
  const say = (s: string, tone: "info" | "error" = "info") => {
    status.show(s, tone);
    live.show(s, tone);
  };
  const mission = createArena(arena, canvas, context);
  const { menu, playScreen } = mission;
  const start = button("Start mission", "fui-button-primary"),
    addBot = button("+ Add bot"),
    note = el("p", "", "fui-lobby-note");
  const roster = createRoster({ emptyText: "Take a seat to join the squad" });
  const namesForm = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    buttonText: "Join",
    onInput: (value) => store.setItem(names.name, value),
    onSubmit: (name) =>
      context.runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(namesForm.form),
      }),
  });
  const shared = createSharedTvOption({
    onChange: (display) => {
      const sent = context.runtime.command({
        type: "settings",
        settings: { ...context.settings, display },
      });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(home("?room=" + code + "&display=1"), "_blank", "noopener"),
  });
  const change = (next: CyberfuseSettings) => {
    context.runtime.command({ type: "settings", settings: next });
  };
  const difficulty = createDifficulty(settings, change);
  const equip = (ids: number[]) => {
    context.runtime.equip(ids);
  };
  const briefing = createBriefing(settings, store, change, equip),
    betweenBrief = createBriefing(settings, store, change, equip);
  const secondKit = couch
    ? createBriefing(settings, store, change, (ids) => {
        const id = context.runtime.localPlayerIds[1];
        if (id) context.runtime.localEquip(id, ids);
      })
    : undefined;
  const secondBetween = couch
    ? createBriefing(settings, store, change, (ids) => {
        const id = context.runtime.localPlayerIds[1];
        if (id) context.runtime.localEquip(id, ids);
      })
    : undefined;
  const between = el("section", "", "cf-between"),
    next = button("Deploy", "fui-button-primary");
  const endTitle = el("h2", "Mission complete"),
    accessCode = el("p", "", "cf-password");
  between.append(
    endTitle,
    accessCode,
    betweenBrief.element,
    ...(secondBetween ? [secondBetween.element] : []),
    next,
  );
  between.hidden = true;
  next.onclick = () => context.runtime.nextMission();
  const results = createResultsScreen({
    document,
    onBack: () => {
      context.runtime.stop();
      location.href = home();
    },
    backText: "Leave",
    onAction: (id) =>
      context.runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  start.onclick = () =>
    context.runtime.command({ type: "action", action: "start" });
  addBot.onclick = () =>
    context.runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  const invite = !solo
    ? createInviteCard({
        code,
        link: endpoints.appUrl("?room=" + code),
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      })
    : undefined;
  main.append(namesForm.form, lobby, arena, between, results.element);
  app.replaceChildren(
    header([live.element, menu.element], mission.topChanged),
    main,
  );
  createRoomLayout({
    element: lobby,
    roster,
    capacity: cyberfuseGame.seating.capacity,
    join: namesForm.form,
    primaryAction: start,
    background,
    addAI: addBot,
    ...(invite ? { invite: invite.element } : {}),
    layout: "configuration",
    configuration: [
      briefing.element,
      ...(secondKit ? [secondKit.element] : []),
    ],
    actions: [note],
    actionsInHeader: true,
    status: status.element,
    extras: solo ? [] : [shared.element],
    friends: social.friends,
    playerName: () => social.playerName(undefined) ?? undefined,
    ownSlot: () => context.ownSeat?.slot,
    onMove: (slot) => {
      if (context.ownSeat)
        context.runtime.command({
          type: "join",
          name: context.ownSeat.name,
          slot,
        });
    },
    settings: [difficulty.element, el("p", guide.goal)],
    compact: solo,
    heading: solo ? "Solo mission" : "Room",
  });

  return Object.assign(context, {
    main,
    lobby,
    arena,
    playScreen,
    mission,
    menu,
    start,
    addBot,
    note,
    roster,
    namesForm,
    shared,
    difficulty,
    briefing,
    secondKit,
    secondBetween,
    between,
    betweenBrief,
    endTitle,
    accessCode,
    next,
    results,
    say,
    joining: false,
    lastResult: "",
    lastLobby: "",
    remembered: undefined as ReturnType<typeof seatName>,
  });
}
export type RoomView = ReturnType<typeof setupRoom>;
