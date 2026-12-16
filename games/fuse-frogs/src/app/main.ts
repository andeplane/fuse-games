import { createTopBar } from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { requestedRoomSlot } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import "fuse-ui/social.css";
import {
  observeConfirmedPlay,
  startGameAnalytics,
  createPlayMetrics,
} from "fuse-ui/play-metrics";
import {
  bindAudioInput,
  browserAudioDependencies,
  createAudioControl,
  createGameAudio,
} from "fuse-ui/game-audio";
import "fuse-ui/game-audio.css";
import { safeStorage } from "fuse-ui/safe-storage";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "../render/render.css";
import "./fuseFrogs.css";
import QRCode from "qrcode";
import {
  PeerTransport,
  createEndpoints,
  createRoom,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES, browserDependencies, uuid } from "fuse-netcode";
import {
  button,
  createAppPortal,
  createGameMenu,
  createInviteCard,
  createLandingCard,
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
  type HowToPlayOptions,
  enterSolo,
} from "fuse-ui";
import {
  DEFAULT_SETTINGS,
  TUNING,
  fuseFrogsGame,
  seatName,
  type FuseFrogsSettings,
  type FuseFrogsView,
  type Run,
} from "../game/index.js";
import { createBoardView } from "../render/board.js";
import { createHud } from "../render/hud.js";
import { layoutBoard } from "../render/layout.js";
import {
  presentFrogs,
  type BoardModel,
  type FrogsModel,
  type Viewer,
} from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { resultBar, resultReport } from "./result-report.js";
import { FuseFrogsRuntime, type FuseFrogsCallbacks } from "./runtime.js";
import { createPauseClock } from "./pause.js";
import { createBest, readBest } from "./best.js";
import { createFrogSounds } from "./sound.js";
import {
  NOT_OPEN,
  keys,
  roomFailure,
  safeStore,
  sessionFor,
} from "fuse-ui/room-session";

/**
 * The Fuse Frogs page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to the
 * transport, and every animation frame draws the boards from the view plus this device's predicted run. The decisions
 * live in the presenter, the reports and the session modules, which are unit-tested; this file puts them on the page.
 */
const GAME = fuseFrogsGame.id;
const query = new URLSearchParams(location.search);
const analytics = startGameAnalytics(GAME);
const reportPlay = createPlayMetrics(analytics.track, () => performance.now());
const endpoints = createEndpoints(
  {
    basePath: `${import.meta.env.BASE_URL}${GAME.replaceAll("-", "")}/`,
    apiOrigin: import.meta.env.VITE_API_ORIGIN,
  },
  location.origin,
);
const social = createGameSocial({
  gameId: GAME,
  base: import.meta.env.BASE_URL,
  apiOrigin: import.meta.env.VITE_API_ORIGIN,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
const store = safeStore(() => localStorage);
const names = keys(GAME);
const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** Seat colours, as the lobby and the results show them. */
const COLORS = ["#ffb43c", "#16e7ff", "#ff2e9d", "#b6ff4d", "#a78bfa"];
const app = document.querySelector<HTMLElement>("#app")!;
/** One sound bus for the page: the header's mute and the shared volumes apply, `?mute` keeps a preview silent. */
const audio = createGameAudio(
  browserAudioDependencies(safeStorage(() => localStorage)),
  { forceMute: query.has("mute") },
);
bindAudioInput(audio, document, window);
const audioControl = createAudioControl(document, audio);
const sounds = createFrogSounds(audio);
const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const reducedMotion = () => motionQuery?.matches ?? false;
const coarse = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

const TAGLINE =
  "Tap frogs until they all glow the same colour. Each swarm buys you more time.";
const GOAL =
  "Make every frog in the swarm glow the same colour before your clock runs out. Each swarm you clear deals a new one and adds time.";
const CONTROLS = [
  { keys: "Click a frog", action: "Flip its colour" },
  { keys: "Esc", action: "Pause alone, or open a room's menu" },
];
const TOUCH_CONTROLS = [
  { keys: "Tap a frog", action: "Flip its colour" },
  { keys: "Several fingers", action: "Tap several frogs at once" },
];
const RULES = [
  "A tap flips one frog between amber and cyan. Amber frogs have a dot on the back, cyan frogs a stripe.",
  "Either colour clears the swarm: flip the odd ones out.",
  `Your clock starts at ${TUNING.startMs / 1000} s. The first swarms add ${TUNING.bands[0]!.bonusMs / 1000} s each, later ones less.`,
  `The clock never holds more than ${TUNING.capMs / 1000} s.`,
  "Alone you can pause (Esc or the menu). Rooms never pause: everyone races the same swarms at once.",
];
const GUIDE: HowToPlayOptions = {
  goal: GOAL,
  controls: CONTROLS,
  touchControls: TOUCH_CONTROLS,
  rules: RULES,
  keycaps: false,
};

function header(
  extra: HTMLElement[] = [],
  onOpenChange?: (open: boolean) => void,
): HTMLElement {
  const bar = el("header", "", "frogs-top"),
    brand = el("a", "", "frogs-brand");
  brand.href = endpoints.appUrl();
  brand.append(el("span", "FUSE FROGS"), el("small", "A FUSE GAME"));
  // Every game opens the app portal top left; it lists the games that have a portal.json.
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(
    portal.element,
    brand,
    social.element(),
    audioControl.element,
    ...extra,
  );
  return createTopBar({
    element: bar,
    gameId: GAME,
    sound: audioControl.sound,
    ...(onOpenChange ? { onOpenChange } : {}),
  });
}

/** A link within the game that keeps this page's developer flags (`?mute`). */
const withFlags = (search: string) => {
  const flags = ["mute"].filter((flag) => query.has(flag));
  if (!flags.length) return endpoints.appUrl(search);
  return endpoints.appUrl(
    `${search}${search.includes("?") ? "&" : "?"}${flags.join("&")}`,
  );
};

function landing(): void {
  const card = createLandingCard({
    howToPlay: GUIDE,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE FROGS",
    tagline: TAGLINE,
    soloText: "PLAY",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = withFlags(`?room=${room.code}`);
    },
    onSolo: () => {
      enterSolo(window, withFlags("?solo=1"), () => room(true));
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(`?room=${code}`);
    },
  });
  const back = el("a", "All games", "frogs-back");
  back.href = import.meta.env.BASE_URL;
  app.replaceChildren(header([back]), card.element);
}

/** A player's chip in a room: name, swarms and a small time bar. */
function createChip() {
  const element = el("article", "", "frogs-chip"),
    name = el("strong", "", "frogs-chip-name"),
    swarms = el("b", "", "frogs-chip-swarms"),
    bar = el("span", "", "frogs-chip-bar"),
    fill = el("i");
  bar.append(fill);
  element.append(name, swarms, bar);
  return {
    element,
    update(model: BoardModel) {
      element.style.setProperty(
        "--frogs-seat",
        COLORS[model.slot % COLORS.length]!,
      );
      element.classList.toggle("you", model.you);
      element.classList.toggle("done", model.done);
      element.classList.toggle("warn", model.warn);
      element.classList.toggle("away", model.away);
      name.textContent = model.label;
      swarms.textContent = String(model.swarms);
      swarms.setAttribute("aria-label", `${model.swarms} swarms`);
      fill.style.width = `${(model.fill * 100).toFixed(1)}%`;
    },
  };
}

/** One player's card on the Shared TV: name, their clock and their board, small. */
function createTvCard() {
  const element = el("article", "", "frogs-tv-card"),
    name = el("strong", "", "frogs-tv-name"),
    hud = createHud(),
    board = createBoardView({ reducedMotion, now: () => performance.now() });
  board.element.classList.add("frogs-tv-board");
  element.append(name, hud.element, board.element);
  return {
    element,
    board,
    update(model: BoardModel) {
      element.style.setProperty(
        "--frogs-seat",
        COLORS[model.slot % COLORS.length]!,
      );
      element.classList.toggle("done", model.done);
      name.textContent = model.label;
      hud.update({
        remainingMs: model.remainingMs,
        capMs: TUNING.capMs,
        swarms: model.swarms,
        ...(model.bonus ? { bonus: model.bonus } : {}),
        warn: model.warn,
        reducedMotion: reducedMotion(),
        layout: "top",
      });
      board.render({
        board: model.run.board,
        count: model.run.count,
        bits: model.run.bits,
        shape: model.run.shape,
        layoutSeed: model.run.layoutSeed,
        interactive: false,
        small: true,
      });
    },
  };
}

function room(solo: boolean): void {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code", "frogs-error"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("frogs-display", display);
  const viewer: Viewer = {
    me: "",
    host: solo,
    solo,
    display,
    shared: false,
  };
  /** Alone, the room keeps this page's time, and that can stand still: a pause (Fusemania's clock). */
  const pauseClock = createPauseClock(() => performance.now());
  const best = createBest(store);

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
    onLobby: () => runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => {
      runtime.stop();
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
          runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD AI", "frogs-add-bot"),
    start = button("START", "fui-button-primary frogs-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  const sharedTv = createSharedTvOption({
    className: "frogs-tv-option",
    onChange: (display) => {
      const sent = runtime.command({
        type: "settings",
        settings: { ...roomSettings, display },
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
      runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  lobby.append(roster.element);
  addBot.onclick = () =>
    runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () => runtime.command({ type: "action", action: "start" });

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
      runtime.stop();
      location.href = withFlags("");
    },
    backText: solo ? "Back" : "Leave",
    onAction: (id) =>
      runtime.command({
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
      if (ownSeat) runtime.command({ type: "join", name: ownSeat.name, slot });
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

  // ---- the pause (solo only: a room is everybody's and never waits) ----
  let lastModel: FrogsModel | undefined;
  /** A run can be paused: alone, on, and this device still racing. */
  const pausable = () =>
    solo &&
    lastModel?.screen === "play" &&
    lastModel.live &&
    !!lastModel.own &&
    !lastModel.own.done;
  function pause() {
    if (pauseClock.paused || !pausable()) return;
    pauseClock.pause();
    draw();
  }
  resume.onclick = () => {
    if (menu.isOpen()) menu.close();
    pauseClock.resume();
    draw();
    stage.focus({ preventScroll: true });
  };

  // ---- drawing ----
  let frame: FuseFrogsView | undefined;
  let bestBefore: number | undefined = readBest(store);
  /** What the sounds last heard, so each plays once per change. */
  let heard = { match: "", swarms: 0, countdown: 0, second: 0, done: false };
  const listen = (model: FrogsModel, matchId: string) => {
    const own = model.own;
    if (matchId !== heard.match) {
      heard = {
        match: matchId,
        swarms: own?.swarms ?? 0,
        countdown: model.countdown,
        second: 0,
        done: own?.done ?? false,
      };
      return;
    }
    if (model.countdown !== heard.countdown) {
      if (model.countdown > 0) sounds.count();
      else if (model.live) sounds.go();
      heard.countdown = model.countdown;
    }
    if (!own || display) return;
    if (own.swarms > heard.swarms) sounds.clear(own.swarms);
    heard.swarms = own.swarms;
    const second = own.warn ? Math.ceil(own.remainingMs / 1000) : 0;
    if (second && second !== heard.second && !pauseClock.paused) sounds.warn();
    heard.second = second;
    if (own.done && !heard.done) sounds.over();
    heard.done = own.done;
  };
  let liveShown = false;
  /** The room ended: nothing draws or goes back into phone play mode after that. */
  let closed = false;
  function showStage(model: FrogsModel) {
    main.dataset.screen = model.screen;
    main.dataset.layout = model.layout;
    stage.dataset.layout = model.layout;
    const playing = model.screen === "play";
    stage.hidden = !playing;
    const stageLive = playing && model.live && !model.result;
    if (stageLive !== liveShown) {
      liveShown = stageLive;
      measureTop();
      document.documentElement.classList.toggle("frogs-live", stageLive);
    }
    playScreen.update(stageLive && !display && model.seated);
    const phone = playScreen.mode() !== "off";
    const rect = stage.getBoundingClientRect();
    const side = phone && rect.width > rect.height;
    stage.dataset.hud = side ? "side" : "top";
    return { playing, side };
  }

  function syncCountdown(model: FrogsModel, view: FuseFrogsView) {
    const paused = pauseClock.paused && pausable();
    pauseVeil.hidden = !paused;
    stage.classList.toggle("paused", paused);
    countdown.hidden = model.countdown === 0;
    countdown.textContent = model.countdown ? String(model.countdown) : "";
    roundControls.update({
      round: view.matchId,
      visible: model.countdown > 0,
      display,
      touch: viewer.shared || coarse(),
      spectator: display || !model.seated,
    });
    return paused;
  }

  function drawBoard(model: FrogsModel, side: boolean, paused: boolean) {
    // This device's board and clock.
    const ownModel = model.own;
    board.element.hidden = display || !ownModel;
    band.hidden = display;
    if (ownModel) {
      hud.update({
        remainingMs: ownModel.remainingMs,
        capMs: TUNING.capMs,
        swarms: ownModel.swarms,
        ...(ownModel.bonus ? { bonus: ownModel.bonus } : {}),
        warn: ownModel.warn,
        reducedMotion: reducedMotion(),
        layout: side ? "side" : "top",
      });
      board.render({
        board: ownModel.run.board,
        count: ownModel.run.count,
        bits: ownModel.run.bits,
        shape: ownModel.run.shape,
        layoutSeed: ownModel.run.layoutSeed,
        interactive: model.canTap && !paused,
      });
    }
  }

  function showRunState(model: FrogsModel, playing: boolean) {
    const ownModel = model.own;
    hud.element.hidden = !ownModel;
    veil.hidden = !ownModel?.done || !!model.result;
    veil.textContent = ownModel?.done
      ? `TIME! ${ownModel.swarms} ${ownModel.swarms === 1 ? "SWARM" : "SWARMS"}`
      : "";
    if (!ownModel && !display && playing && !model.result) {
      veil.hidden = false;
      veil.textContent = "WATCHING: you join the next run";
    }
  }

  function showOthers(model: FrogsModel) {
    // Everybody else, as chips; the controller phone shows its own board alone.
    const showChips = model.layout === "room" || model.layout === "watch";
    chips.hidden = !showChips || model.others.length === 0;
    if (showChips) {
      for (const [id, chip] of chipViews)
        if (!model.others.some((other) => other.id === id)) {
          chip.element.remove();
          chipViews.delete(id);
        }
      for (const other of model.others) {
        let chip = chipViews.get(other.id);
        if (!chip) {
          chip = createChip();
          chipViews.set(other.id, chip);
        }
        chips.append(chip.element);
        chip.update(other);
      }
    }
  }

  function showTvBoards(model: FrogsModel) {
    // The Shared TV: every board, small.
    tv.hidden = !display;
    if (display) {
      for (const [id, card] of tvCards)
        if (!model.boards.some((entry) => entry.id === id)) {
          card.board.destroy();
          card.element.remove();
          tvCards.delete(id);
        }
      tv.dataset.count = String(model.boards.length);
      for (const entry of model.boards) {
        let card = tvCards.get(entry.id);
        if (!card) {
          card = createTvCard();
          tvCards.set(entry.id, card);
          tv.append(card.element);
          card.board.resize();
        }
        card.update(entry);
      }
    }
  }

  function draw() {
    if (closed) return;
    if (!frame) return;
    const view = frame;
    const own: Run | undefined = display ? undefined : runtime.ownRun(view);
    if (solo && view.phase === "over") {
      const mine = view.players.find((player) => player.id === viewer.me);
      bestBefore = best.settle(view.matchId, mine?.swarms ?? 0);
    }
    const model = presentFrogs(
      view,
      viewer,
      own,
      runtime.gameMs(),
      solo ? bestBefore : undefined,
    );
    lastModel = model;
    listen(model, view.matchId);
    const { playing, side } = showStage(model);
    const paused = syncCountdown(model, view);
    drawBoard(model, side, paused);
    showRunState(model, playing);
    showOthers(model);
    showTvBoards(model);
    // The result.
    liveResults.render(model.result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (slot) => COLORS[slot % COLORS.length]!,
          friend,
        }),
      bar: resultBar,
    });
  }
  const loop = () => {
    if (closed) return;
    if (frame && frame.phase !== "lobby") draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.addEventListener("resize", () => {
    board.resize();
    for (const card of tvCards.values()) card.board.resize();
  });

  // ---- taps ----
  board.onTap((boardIndex, frog) => {
    if (
      !lastModel?.canTap ||
      pauseClock.paused ||
      menu.isOpen() ||
      topOpen ||
      playtestInputBlocked(document)
    )
      return;
    if (runtime.tap(boardIndex, frog)) {
      sounds.flip();
      draw();
    }
  });

  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display: role === "display",
    scope:
      session.kind === "room"
        ? { kind: "room", code, token: session.token }
        : { kind: "solo", signedIn: () => social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => viewer.me,
    confirmedTick: () => runtime.confirmedTick(),
  });
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  const callbacks: FuseFrogsCallbacks = {
    state(next, settings) {
      observeConfirmedPlay(
        reportPlay,
        next,
        () => runtime.confirmedFrame(),
        (view) => ({
          matchId: view.matchId,
          // One run is the round and the match. The countdown is not play; the TV and watchers are not seated.
          round: 1,
          roundActive: view.phase === "running" && !view.countdown,
          roundEnded: view.phase === "over",
          active: view.phase === "running",
          ended: view.phase === "over",
          playerCount: view.players.filter((seat) => seat.playing).length,
          botCount: view.players.filter((seat) => seat.bot && seat.playing)
            .length,
          seated:
            !display &&
            view.players.some((seat) => seat.id === viewer.me && seat.playing),
          mode: solo ? "solo" : settings.display ? "shared" : "online",
        }),
      );
      viewer.shared = settings.display;
      roomSettings = settings;
      frame = next;
      const model = presentFrogs(next, viewer, undefined, next.nowMs);
      ownSeat =
        next.phase === "lobby"
          ? next.players.find((seat) => seat.id === viewer.me)
          : undefined;
      menu.update({
        canLobby: viewer.host && !display && !solo && next.phase !== "lobby",
        display,
        touch: viewer.shared || coarse(),
        spectator: display || !model.seated,
      });
      // For the browser smoke and the stylesheet.
      main.dataset.phase = next.phase;
      // A page that loads into a room with a name remembered from before joins under it once; a name typed on this
      // page joins only through JOIN.
      if (model.askName && remembered && !joinSent) {
        joinSent = true;
        runtime.command({
          type: "join",
          slot: requestedRoomSlot(nameEntry.form),
          name: remembered,
        });
      }
      if (model.seated) joinSent = false;
      // Lobby.
      lobby.hidden = model.screen !== "lobby";
      nameEntry.form.hidden = !model.askName;
      roster.update(
        model.lobby.members.map((member) => ({
          ...member,
          removableBot: model.lobby.removable.includes(member.id),
          host: member.id === next.managerId,
          color: COLORS[(member.slot ?? 0) % COLORS.length]!,
        })),
      );
      addBot.hidden = !model.lobby.canAddBot;
      start.hidden = !model.lobby.showStart;
      start.disabled = !model.lobby.canStart;
      lobbyNote.textContent = model.lobby.note;
      lobbyNote.hidden = !model.lobby.note;
      sharedTv.update(
        viewer.shared,
        viewer.host && !display && !solo && model.screen === "lobby",
      );
      draw();
      reportReceipts(runtime.roomState());
    },
    event() {
      // Everything shown comes from the view: a rollback can undo a flip after its event was emitted.
    },
    status(text) {
      const shown = roomFailure(text);
      say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      viewer.me = id;
      viewer.host = host;
    },
    ended() {
      closed = true;
      playScreen.destroy();
      document.documentElement.classList.remove("frogs-live");
      say("Room ended", "error", true);
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          const text = roomFailure(String(body.error ?? ""));
          if (text === NOT_OPEN) {
            status.show(text, "error");
            live.show(text, "error");
          }
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  /** The room's settings as the last frame had them: the Shared TV tick changes one of them and keeps the rest. */
  let roomSettings: FuseFrogsSettings = {
    ...DEFAULT_SETTINGS,
    display: shared,
  };
  const runtime = new FuseFrogsRuntime(
    code,
    roomSettings,
    callbacks,
    session.kind === "room"
      ? {
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (events) =>
                new PeerTransport(code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: display,
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
          // Alone, the room keeps this page's time, and that can stand still.
          dependencies: { ...browserDependencies, now: pauseClock.now },
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      menu.dispose();
      board.destroy();
    },
    reload: () => location.reload(),
  });
  // Nobody is watching the frogs: a solo run waits for RESUME.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
  window.addEventListener("pagehide", () => pause());
  // Escape during a run opens the shared top bar's game menu (the bar listens for it); alone that is the pause.
  // A pinch or a double tap must never zoom the frogs away from under the fingers.
  for (const type of ["gesturestart", "gesturechange", "dblclick"])
    stage.addEventListener(type, (event) => event.preventDefault());
  stage.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length > 1) event.preventDefault();
    },
    { passive: false },
  );
  stage.addEventListener("contextmenu", (event) => event.preventDefault());

  // For smokes and debugging: this device's predicted run and where its frogs are on screen.
  Object.assign(window, {
    __fuseFrogs: {
      phase: () => frame?.phase,
      ownRun: () => (frame ? runtime.ownRun(frame) : undefined),
      paused: () => pauseClock.paused,
      remainingMs: () => lastModel?.own?.remainingMs,
      frogs(): { x: number; y: number; r: number; cyan: boolean }[] {
        const run = frame ? runtime.ownRun(frame) : undefined;
        if (!run) return [];
        const box = board.element.getBoundingClientRect();
        return layoutBoard({
          count: run.count,
          shape: run.shape,
          layoutSeed: run.layoutSeed,
          width: Math.round(board.element.clientWidth),
          height: Math.round(board.element.clientHeight),
        }).frogs.map((frog, index) => ({
          x: box.left + frog.x,
          y: box.top + frog.y,
          r: frog.r,
          cyan: ((run.bits >> index) & 1) === 1,
        }));
      },
    },
  });
  runtime.start();
}

if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
