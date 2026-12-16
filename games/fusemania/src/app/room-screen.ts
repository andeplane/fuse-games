import { requestedRoomSlot } from "fuse-ui";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { identityToken } from "fuse-ui/browser-account";
import { type ClockedSong } from "fuse-ui/game-audio";
import QRCode from "qrcode";
import { installRoomLifecycle } from "fuse-network-fe";
import {
  button,
  createGameMenu,
  createInviteCard,
  createRoomLayout,
  createNameEntry,
  createNotice,
  createRoster,
  createResultsScreen,
  createRoundControls,
  createPlayScreen,
  createTopBar,
  menuKeys,
  el,
} from "fuse-ui";
import {
  BATTLE_MODE,
  CAPACITY,
  COLUMNS,
  RULES,
  type Library,
  type Steps,
  type WorldView,
} from "../engine/index.js";
import { SESSION_LENGTHS, type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import { type FusemaniaCallbacks } from "../online/runtime.js";
import { slotColor } from "../render/palette.js";
import { createScene } from "../render/scene.js";
import { SONGS_DATA } from "../songs.js";
import { browserCanvas } from "./attract.js";
import { cuesBetween } from "./audio.js";
import { partySongResult } from "./party.js";
import { songShape } from "./song-fx.js";
import { COLUMN_ACTIONS, actionOf, keyLabel } from "./prefs.js";
import { createPlayOptions, speedLabel } from "./options.js";
import { createLobbyAction, createLobbyBar } from "./lobby-bar.js";
import { present, type Model } from "./presenter.js";
import { NOT_OPEN, roomFailure } from "./session.js";
import { createLatencyProbe, latencyText } from "./latency.js";
import { createFrameLead } from "./frame-lead.js";
import type { TimingLab } from "./timing-lab.js";
import { measureBias } from "./timing-bias.js";
import { createSongClock } from "./song-clock.js";
import { SONG_LOAD_TRIES } from "./song-load.js";
import { createSongHold } from "./song-hold.js";
import { RESUME_MS, createPauseClock, resumeCount } from "./pause.js";
import {
  SPEED_KEYS,
  createFlash,
  createHostWatch,
  createPlayMenu,
  stepSpeed,
} from "./play-menu.js";
import { createRunLogger } from "./run-log.js";
import { createSongLinkButton, songLink } from "./song-link.js";
import { RankedRun } from "./ranked-run.js";
import { scoreSource } from "../song-scores.js";
import {
  GAME,
  endpoints,
  scoreRequest,
  social,
  store,
  names,
  debugTiming,
  pairedClock,
  app,
  audio,
  sfx,
  prefs,
  withFlags,
  setText,
  coarse,
  PAGE_KEYS,
  modifierHeld,
  updatePrefs,
} from "./page-services.js";
import { guide, quickGuide, header, settingsPanel } from "./page-header.js";
import {
  localSong,
  type Choice,
  songs,
  randomSong,
  createPreview,
  libraryPicker,
} from "./song-catalog.js";
import { connectionMessages, sessionBlock } from "./room-status.js";
import { resultUpdates } from "./room-results.js";
import { prepareRoom, connectRoom, type Room } from "./room-connection.js";
import { roomHistory, observeSong, chooseSeat } from "./room-tracking.js";
import { createReportCard, resultTiming, reportGraph } from "./run-card.js";

const MS_PER_SECOND = 1000;
const EVENT_WINDOW_MS = 500;
const LATENCY_REFRESH_MS = 500;
const SILENT_RESTART_WINDOW_MS = 30_000;
const MENU_REOPEN_DELAY_MS = 100;

function showInvitation({ code, solo, party }: Room, lobbyMain: HTMLElement) {
  if (solo || party) return;
  const invite = createInviteCard({
    code,
    link: endpoints.appUrl(`?room=${code}`),
    qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
  });
  lobbyMain.append(invite.element);
  return invite.element;
}
function preventStageZoom(stage: HTMLElement, controller: HTMLElement) {
  // A pinch or a double tap must never zoom the arrows away from under the thumbs.
  for (const type of ["gesturestart", "gesturechange", "dblclick"])
    for (const part of [stage, controller])
      part.addEventListener(type, (event) => event.preventDefault());
}
function showLatency(screen: HTMLElement) {
  const latencyBox = new URLSearchParams(location.search).has("latency")
    ? el("pre", "", "fm-latency")
    : undefined;
  if (latencyBox) screen.append(latencyBox);
  return latencyBox;
}
function roundStarting(view: View) {
  return view.stage === "running" && !!view.world && view.world.ms < 0;
}

function readyForSong(model: Model | undefined, song: string) {
  if (!model || model.screen === "lobby") return false;
  return model.screen !== "play" || songs.settled(song);
}
export function enterRoom(
  mode: "solo" | "room",
  library: Library,
  first?: Choice,
  preview = createPreview(library),
): void {
  const connection = prepareRoom(mode, library, first);
  if (!connection) return;
  const { code, solo, display, viewer, party, choice } = connection;
  const leave = () => {
    history.close(historySnapshot, () => {
      runtime.stop();
      location.href = withFlags(endpoints.appUrl());
    });
  };

  // ---- the page ----
  // The quiet states sit at the lobby's foot; what went wrong is said over whatever the page shows.
  const status = createNotice({ className: "fm-status" }),
    problem = createNotice({ className: "fm-alert" });
  problem.element.setAttribute("role", "alert");
  const say = (text: string, tone: "info" | "error") => {
    if (tone === "error") {
      status.clear();
      problem.show(text, "error");
    } else {
      problem.clear();
      status.show(text, "info");
    }
  };
  /** Lets go of every key and pad: a menu opened, or the page lost focus. */
  let letGoAll = () => {};
  // ---- a solo song can be paused: its room clock is this one, and it stops ----
  const pauseClock = createPauseClock(() => performance.now());
  /** Stops a solo song that is playing, and takes the pause away without a count-in. */
  let pause = () => {},
    unpause = (_leaving = false) => {};
  /** When a menu last closed: the Escape that closed it is not also a pause key. */
  let menuClosedAt = Number.NEGATIVE_INFINITY;
  const menuMoved = (open: boolean) => {
    if (open) {
      letGoAll();
      pause();
    } else menuClosedAt = performance.now();
  };
  const menu = createGameMenu({
    ...guide(),
    onLobby: () => {
      unpause(true);
      runtime.command({ type: "action", action: "lobby" });
    },
    onLeave: leave,
    onOpenChange: menuMoved,
  });
  const roundControls = createRoundControls(quickGuide());
  // The room's code is on its invitation and its state at the lobby's foot: the bar holds neither.
  const top = party ? undefined : header([menu.element], () => panel);
  if (top)
    createTopBar({
      music: false,
      element: top,
      onOpenChange: menuMoved,
    });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  // Lobby: the invitation and the players on one side, the song select and START on the other.
  let settings = choice;
  const lobby = el("section", "", "fm-lobby"),
    lobbyMain = el("div", "", "fm-panel"),
    roster = createRoster({
      emptyText: "No players yet",
      removeBot: {
        className: "fm-remove",
        label: "Remove AI rival",
        onRemove: (id) =>
          runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD AI RIVAL", "fm-add-bot"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    tvLink = button("OPEN TV SCREEN", "fui-button fm-tv"),
    tvOption = el("div", "", "fui-room-extra fm-tv-option"),
    tvLabel = el("label"),
    tvToggle = el("input");
  // The host's choice for this room, made in the room: phones become the controllers of one shared screen.
  tvToggle.type = "checkbox";
  tvLabel.append(tvToggle, el("span", "Shared TV: phones are the controllers"));
  tvOption.append(tvLabel, tvLink);
  tvOption.hidden = true;
  tvToggle.onchange = () => {
    const sent = runtime.command({
      type: "settings",
      settings: { ...settings, display: tvToggle.checked },
    });
    // Refused (the room is not up yet, or this is no longer the host): the box goes back to what the room has.
    if (sent) store.setItem(names.shared, tvToggle.checked ? "1" : "0");
    else tvToggle.checked = settings.display;
  };
  const inviteCard = showInvitation(connection, lobbyMain);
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
  lobbyMain.append(
    el("h2", "PLAYERS", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  addBot.onclick = () =>
    runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  const lobbyAction = createLobbyAction(
    document,
    () => runtime.command({ type: "action", action: "start" }),
    (ready) => runtime.setLobbyReady(ready),
  );
  lobbyNote.setAttribute("role", "status");
  tvLink.onclick = () =>
    window.open(
      withFlags(endpoints.appUrl(`?room=${code}&display=1`)),
      "_blank",
    );
  // Beside the song select: every player's own speed, and the host's random song and session.
  const options = createPlayOptions({
    document,
    ...(solo ? {} : { lengths: SESSION_LENGTHS }),
    onSpeed: (speed) => {
      sfx.blip();
      setSpeed(speed);
    },
    onRandomSong: () => {
      const song = randomSong(library, settings.song);
      if (!song) return;
      sfx.blip();
      runtime.command({ type: "settings", settings: { ...settings, song } });
    },
    onSongs: (songs) => {
      store.setItem(names.songs, String(songs));
      runtime.command({ type: "settings", settings: { ...settings, songs } });
    },
    onOrder: (random) => {
      store.setItem(names.order, random ? "random" : "host");
      runtime.command({ type: "settings", settings: { ...settings, random } });
    },
  });
  // A link to the room's song, for a friend to try alone. A player's own file has none: it is on this device only.
  /** The level this player's select shows: their own pick, as the room last drew it. */
  let shownChart = choice.chart;
  const share = createSongLinkButton({
    document,
    link: () =>
      localSong(settings.song)
        ? undefined
        : songLink(endpoints.appUrl, settings.song, shownChart),
  });
  const picker = libraryPicker(library, {
    onSong: (song) => {
      sfx.blip();
      runtime.command({ type: "settings", settings: { ...settings, song } });
    },
    onChart: (chart) => {
      sfx.blip();
      store.setItem(names.chart, String(chart));
      runtime.pick(chart);
      // The host's chart is also what a seat without a choice of its own plays, the AI rivals included.
      if (viewer.host)
        runtime.command({ type: "settings", settings: { ...settings, chart } });
    },
    onMode: (mode) =>
      runtime.command({ type: "settings", settings: { ...settings, mode } }),
    tools: [options.random, share.element],
    onPlay: () => {
      if (viewer.host) lobbyAction.element.click();
    },
  });
  const showOptions = () =>
    options.update({
      speed: prefs.speed,
      host: viewer.host,
      songs: settings.songs,
      random: settings.random,
    });
  /** This device's own scroll speed, kept: from the lobby, the menu over a song, or the speed keys. */
  const setSpeed = (speed: number) => {
    updatePrefs({ ...prefs, speed });
    panel.refresh();
    showOptions();
    playMenu.speed(speed);
  };
  const lobbySession = sessionBlock();
  // OPTIONS, Settings and START across the room's top; the speeds are behind OPTIONS, never a row in the lobby.
  const lobbyBar = createLobbyBar({
    document,
    picker: picker.element,
    options: options.element,
    session: lobbySession.element,
  });
  lobby.append(lobbyMain);
  const panel = settingsPanel(() => {
    showOptions();
    playMenu.speed(prefs.speed);
  });
  lobbyBar.menu.element.hidden = display;

  // The song: the canvas, the result over it, the touch pads under it.
  const stage = el("section", "", "fm-stage"),
    screen = el("div", "", "fm-screen"),
    canvas = el("canvas", "", "fm-canvas"),
    note = el("p", "", "fm-note"),
    unlock = el("p", "TAP OR PRESS A KEY FOR SOUND", "fm-unlock"),
    songHold = createSongHold(document),
    holdNote = songHold.element,
    loadFailed = button("THE SONG DID NOT LOAD · RETRY", "fm-unlock fm-retry");
  // The result: the shared results screen, with this device's own run (judgments, timing graph) as a section of it.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => leave(),
    backText: "Leave",
    onAction: (id) => {
      if (id === "menu") leave();
      else if (id === "primary") resultPrimary();
      else runtime.command({ type: "action", action: "lobby" });
    },
  });
  const resultPrimary = () => {
    const action = model?.result?.primary.action;
    if (action) runtime.command({ type: "action", action });
  };
  const card = createReportCard();
  const rankedStatus = el("p", "", "fm-ranked-status"),
    rankedRetry = button("RETRY SAVING SCORE");
  rankedStatus.setAttribute("role", "status");
  rankedRetry.hidden = true;
  const refreshRankedStatus = () => {
    setText(rankedStatus, rankedRun.status);
    rankedRetry.hidden = !rankedRun.canRetry;
  };
  const rankedRun = new RankedRun({
    token: identityToken,
    version: async (song) => {
      const source = SONGS_DATA.find((source) => source.id === song);
      if (!source) throw new Error("Custom songs are unranked");
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(scoreSource(RULES, source.ssc, source.id)),
      );
      return Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    },
    post: scoreRequest,
    inputs: () => runtime.scoreInputs(),
    changed: refreshRankedStatus,
  });
  rankedRetry.onclick = () => rankedRun.retry();
  // The menu over a song: a pause alone, a player's own menu in a room (`play-menu.ts`).
  const playMenu = createPlayMenu({
    document,
    onResume: () => resume(),
    onRestart: () => restartSong(),
    onSelect: () => {
      unpause(true);
      runtime.command({ type: "action", action: "lobby" });
    },
    onLeave: leave,
    onSpeed: (speed) => {
      sfx.blip();
      setSpeed(speed);
    },
  });
  const pauseButton = button("II", "fm-pause-button");
  pauseButton.setAttribute("aria-label", solo ? "Pause" : "Menu");
  pauseButton.hidden = true;
  /** The speed that was just set, or what the host just did, for a moment over the page. */
  const flash = createFlash(document),
    hostWatch = createHostWatch();
  unlock.hidden = loadFailed.hidden = holdNote.hidden = true;
  loadFailed.onclick = () => songs.retry();
  screen.append(
    canvas,
    unlock,
    holdNote,
    loadFailed,
    pauseButton,
    playMenu.element,
    roundControls.element,
  );

  // ---- keys and pads: every one is stamped with the song time this device heard it at ----
  /** What holds each column down right now: key codes and pads. */
  const held: Set<string>[] = Array.from(
    { length: COLUMNS },
    () => new Set<string>(),
  );
  const songClock = createSongClock({
    now: () => performance.now(),
    audio: () => audio.clock(),
    extraLatencyMs: () => prefs.audioMs,
    pairing: () => pairedClock,
  });
  const probe = createLatencyProbe();
  const frameLead = createFrameLead();
  /** The timing panel beside the game, on a `?debugtiming` page once its code has arrived. */
  let lab: TimingLab | undefined,
    labGone = false;
  /** A browser's stamp is used when it is one: not zero, and within half a second of now. */
  function inputTime(at: number) {
    const now = performance.now();
    const used = at > 0 && Math.abs(at - now) < EVENT_WINDOW_MS;
    const ms = songClock.songMs(used ? at : now) - prefs.offsetMs;
    return { now, ms, used };
  }
  const press = (column: number, source: string, at: number) => {
    if (pauseClock.paused || playMenu.isOpen) return;
    const { now, ms, used } = inputTime(at);
    probe.press(source.startsWith("fm-") ? "touch" : "key", at, now, used);
    // A second finger on a column that is already down is a new step: up and down again at the same instant.
    if (held[column]!.size) runtime.key(column, false, ms);
    held[column]!.add(source);
    const logged = runtime.key(column, true, ms);
    lab?.press({
      source: source.startsWith("fm-") ? "touch" : "key",
      column,
      stamp: at,
      handled: now,
      used,
      songMs: ms,
      ...(logged && runtime.lastSlackMs !== undefined
        ? { slackMs: runtime.lastSlackMs }
        : {}),
    });
  };
  const lift = (column: number, source: string, at: number) => {
    if (!held[column]!.delete(source) || held[column]!.size) return;
    runtime.key(column, false, inputTime(at).ms);
  };
  const throwItem = (at: number) => {
    if (!pauseClock.paused && !playMenu.isOpen)
      runtime.useItem(inputTime(at).ms);
  };
  const pads = (className: string) => {
    const row = el("div", "", className);
    [0, 1, 2, 3].forEach((column) => {
      // A drawn arrow: the arrow characters come from different fonts on a phone and do not match.
      const node = el("div", "", `fm-pad fm-pad-${column}`);
      node.append(el("span", "", "fm-pad-arrow"));
      node.setAttribute("role", "button");
      node.setAttribute("aria-label", `${COLUMN_ACTIONS[column]} arrow`);
      node.addEventListener("contextmenu", (event) => event.preventDefault());
      node.addEventListener("pointerdown", (event) => {
        if (playtestInputBlocked(document)) return;
        event.preventDefault();
        node.setPointerCapture(event.pointerId);
        node.classList.add("held");
        press(
          column,
          `${className}:${column}:${event.pointerId}`,
          event.timeStamp,
        );
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
        node.addEventListener(type, (event) => {
          const id = (event as PointerEvent).pointerId;
          lift(column, `${className}:${column}:${id}`, event.timeStamp);
          if (!held[column]!.size) node.classList.remove("held");
        });
      row.append(node);
    });
    const item = el("div", "ITEM", "fm-pad fm-pad-item");
    item.setAttribute("role", "button");
    item.setAttribute("aria-label", "Throw your power-up");
    item.addEventListener("contextmenu", (event) => event.preventDefault());
    item.addEventListener("pointerdown", (event) => {
      if (playtestInputBlocked(document)) return;
      event.preventDefault();
      throwItem(event.timeStamp);
    });
    row.append(item);
    return { row, item };
  };
  const touch = pads("fm-touch"),
    controllerPads = pads("fm-controller-pads");
  letGoAll = () => {
    for (const set of held) set.clear();
    for (const node of document.querySelectorAll(".fm-pad.held"))
      node.classList.remove("held");
    runtime.letGo(inputTime(0).ms);
  };
  stage.append(screen, note, touch.row);
  // A phone's live song is the whole screen, the lanes reflowing to whichever way it is held.
  const playScreen = createPlayScreen({ stage, onChange: () => letGoAll() });
  const menuButton = top?.querySelector(".fui-top-bar-toggle");
  const touchLandscape = matchMedia("(orientation: landscape)");
  let sideInset = 0;
  let topInset = 0;
  const leftPad = touch.row.querySelector(".fm-pad-0");
  const rightPad = touch.row.querySelector(".fm-pad-3");
  const titleInsets = { left: 0, right: 0 };
  function measurePlayHud() {
    sideInset = topInset = titleInsets.left = titleInsets.right = 0;
    if (playScreen.mode() === "off") return;
    const field = canvas.getBoundingClientRect();
    const menuBox = menuButton?.getBoundingClientRect();
    const pauseBox = pauseButton.hidden
      ? undefined
      : pauseButton.getBoundingClientRect();
    if (menuBox) titleInsets.right = Math.max(0, field.right - menuBox.left);
    if (pauseBox) titleInsets.left = Math.max(0, pauseBox.right - field.left);
    if (!touchLandscape.matches)
      topInset = Math.max(
        0,
        Math.max(menuBox?.bottom ?? 0, pauseBox?.bottom ?? 0) - field.top,
      );
    if (touchLandscape.matches && !touch.row.hidden && leftPad && rightPad)
      sideInset =
        8 +
        Math.max(
          leftPad.getBoundingClientRect().right - field.left,
          field.right - rightPad.getBoundingClientRect().left,
        );
  }

  const controller = el("section", "", "fm-controller"),
    controllerHead = el("header", "", "fm-controller-head"),
    controllerName = el("b"),
    controllerState = el("span");
  controllerHead.append(controllerName, controllerState);
  const controllerResult = el("div", "", "fm-actions fm-controller-result"),
    controllerRematch = button("PLAY AGAIN", "fui-button-primary"),
    controllerLobby = button("SONG SELECT", "fui-button");
  controllerRematch.onclick = resultPrimary;
  controllerLobby.onclick = () =>
    runtime.command({ type: "action", action: "lobby" });
  controllerResult.append(controllerLobby, controllerRematch);
  controller.append(controllerHead, controllerResult, controllerPads.row);

  const { connecting, closed } = connectionMessages();
  const main = el("main", "", "fm-room");
  main.append(
    problem.element,
    flash.element,
    connecting,
    closed,
    nameEntry.form,
    lobby,
    stage,
    controller,
    results.element,
  );
  if (top) app.replaceChildren(top, main);
  else app.replaceChildren(main);
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  const roomLayout = createRoomLayout({
    layout: "configuration",
    autoSeat: !party,
    primaryAction: lobbyAction.element,
    playerName: () => social.playerName(undefined) ?? undefined,
    slotColor,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    ...(inviteCard ? { invite: inviteCard } : {}),
    roster,
    // ADD FRIEND on a player's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    capacity: CAPACITY,
    join: nameEntry.form,
    // Seated already: any open seat is a move, and the lane's colour follows the seat.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat) runtime.command({ type: "join", name: ownSeat.name, slot });
    },
    addAI: addBot,
    settings: [options.room],
    headerActions: lobbyBar.headerActions,
    modes: lobbyBar.modes,
    actions: [lobbyNote],
    extras: [tvOption],
    status: status.element,
    // Alone, the room is the song select, as the menu's own: no invitation and no row of empty seats.
    ...(solo
      ? { compact: true, heading: "Single player" }
      : { heading: "Room" }),
  });
  lobby.hidden = true;
  stage.hidden = true;
  controller.hidden = true;
  nameEntry.form.hidden = true;
  let over = false;

  // ---- drawing: the room's newest world, this device's own keys played ahead to what it hears, once per frame ----
  const scene = createScene(canvas, {
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    createCanvas: browserCanvas,
  });
  let model: Model | undefined;
  /** The song being played, decoded for the audio clock, once this device has it. */
  const songOf = (id: string): ClockedSong | undefined => songs.song(id);
  let stepsKey = "",
    steps: Steps[] = [];
  const stepsOf = (view: WorldView): readonly Steps[] => {
    const key = `${view.song}:${view.players.map((each) => each.chart).join()}`;
    if (key !== stepsKey) {
      stepsKey = key;
      steps = view.players.flatMap(
        (each) => library.steps(view.song, each.chart) ?? [],
      );
    }
    return steps;
  };
  let before: WorldView | undefined;
  // ---- timing: this device's own hit errors, and what they say about its input offset ----
  const { collector, judgeTiming, clearTiming } = resultTiming(card);
  // ---- the run as the result graphs it: every step's offset, the misses and the combo ----
  const runLogger = createRunLogger();
  let reportDue = false;
  const { drawGraph, showReport, clearGraph } = reportGraph(card);
  // ---- the pause ----
  /** The song time the picture stands at while paused, and when RESUME's count-in ends (0: none is running). */
  /** A paused song was given up: it stays silent and still until the room has left it. */
  let leavingSong = false;
  let pausedMs = 0,
    resumeAt = 0;
  const pausable = () =>
    solo && !!model?.playing && runtime.songMs() !== undefined;
  /** A room's song has a menu, not a pause: the song is everybody's and goes on behind it. */
  const menuable = () =>
    !party &&
    !solo &&
    !display &&
    model?.screen === "play" &&
    lastStage === "running";
  /** Whether the open room menu is the host's: the room can change hands under it. */
  let menuHost = false;
  const openRoomMenu = () => {
    // A restart that is on its way is not asked for twice.
    if (playMenu.isOpen || !menuable() || restarting) return;
    letGoAll();
    menuHost = viewer.host;
    playMenu.open({
      kind: menuHost ? "host" : "guest",
      title: model?.title ?? "",
      speed: prefs.speed,
    });
  };
  pause = () => {
    if (pauseClock.paused || !pausable()) return;
    letGoAll();
    // Before the song clock has the room's position it reads 0: the room's own is the one to stand at.
    pausedMs = songClock.songMs() || (runtime.songMs() ?? 0);
    pauseClock.pause();
    // The song stops where it is; RESUME starts it again on the room's clock.
    songClock.stop();
    resumeAt = 0;
    playMenu.open({
      kind: "solo",
      title: model?.title ?? "",
      speed: prefs.speed,
    });
  };
  unpause = (leaving = false) => {
    leavingSong = leaving && pauseClock.paused;
    resumeAt = 0;
    playMenu.close();
    pauseClock.resume();
  };
  /** Counts in, so the hands are back on the keys when the arrows move again. */
  const resume = () => {
    // A room's song never stopped: its menu just closes.
    if (!pauseClock.paused) return playMenu.close();
    if (resumeAt) return;
    resumeAt = performance.now() + RESUME_MS;
    playMenu.count(resumeCount(RESUME_MS));
  };
  // Arrows walk a result's buttons, Enter presses the one in focus: no mouse needed. The menu over a song has its own.
  menuKeys(results.actions, { enabled: () => !model?.playing });
  /** Escape and the II button: a pause alone, the room's menu with others. */
  const openMenu = () => (solo ? pause() : openRoomMenu());
  pauseButton.onclick = openMenu;
  /** One step slower or faster, from the keys while a song plays: said on screen, and kept. */
  const nudgeSpeed = (direction: -1 | 1) => {
    const speed = stepSpeed(prefs.speed, direction);
    if (speed !== prefs.speed) {
      sfx.blip();
      setSpeed(speed);
    }
    flash.show(`SPEED ${speedLabel(speed)}`, performance.now());
  };
  const latencyBox = showLatency(screen);
  const latencyContext = () => {
    const bias = measureBias(collector.hits()),
      detail = audio.clock()?.latencies?.();
    return {
      baseMs:
        detail?.base === undefined ? undefined : detail.base * MS_PER_SECOND,
      outputMs:
        detail?.output === undefined
          ? undefined
          : detail.output * MS_PER_SECOND,
      driftMs: songClock.drift,
      audible: songClock.audible,
      offsetMs: prefs.offsetMs,
      hits: bias,
    };
  };
  let latencyShown = 0;
  /** A solo song that began before the browser let sound out starts over once it does. */
  let restarting = false,
    startedSilent = false,
    heardEpoch = -1;
  const restartSong = () => {
    unpause(true);
    // START is refused while the match runs: it is sent once the room is back at the song select.
    // Refused itself (this is no longer the host), nothing is waited for.
    restarting = runtime.command({ type: "action", action: "lobby" });
  };
  function sampleSongClock() {
    songClock.sample();
    const mapping = songClock.mapping();
    if (mapping) probe.clock(mapping.reading, mapping.smoothed);
    if (mapping?.pairedMs !== undefined) probe.pair(mapping.pairedMs);
  }

  function syncPauseMenu(now: number) {
    const paused = pauseClock.paused;
    if (paused && !pausable()) unpause();
    else if (paused && resumeAt) {
      if (now >= resumeAt) unpause();
      else playMenu.count(resumeCount(resumeAt - now));
    }
    refreshRoomMenu();
    flash.frame(performance.now());
  }
  function refreshRoomMenu() {
    // A room's menu goes with its song: the song ended, or the host took the room elsewhere.
    if (!solo && playMenu.isOpen && !menuable()) playMenu.close();
    // The room changed hands under the menu: it shows what this player may do now.
    if (!solo && playMenu.isOpen && menuHost !== viewer.host) {
      playMenu.close();
      openRoomMenu();
    }
  }

  function syncRestart(state: ReturnType<typeof runtime.roomState>) {
    pauseButton.hidden =
      playMenu.isOpen || !(pausable() || menuable()) || !coarse() || display;
    if (restarting && state?.stage === "lobby") {
      restarting = false;
      // Should START be refused, the song select it was hidden behind is there again.
      lobby.hidden = model?.screen !== "lobby";
      runtime.command({ type: "action", action: "start" });
    }
  }

  function showSongHold(model: Model, waiting: boolean, songId: string) {
    holdNote.hidden = !waiting || model.screen !== "play";
    if (waiting && !holdNote.hidden)
      songHold.update(
        model.waiting,
        songs.settled(songId),
        songs.progress(songId),
      );
  }

  function showAudioAvailability(
    model: Model,
    playback: { waiting: boolean; running: boolean },
  ) {
    const { waiting, running } = playback;
    const silent =
      running &&
      model.screen === "play" &&
      !audio.forcedMute &&
      !audio.prefs.muted &&
      audio.clock()?.running === false;
    unlock.hidden = !silent || !!waiting;
    loadFailed.hidden =
      silent || !running || !!waiting || songs.failures() < SONG_LOAD_TRIES;
    return silent;
  }

  function syncSilentStart(playback: {
    silent: boolean;
    running: boolean;
    epoch: number;
    worldMs: number;
  }) {
    const { silent, running, epoch, worldMs } = playback;
    if (!silent && running && audio.clock()?.running) heardEpoch = epoch;
    if (silent && solo && heardEpoch !== epoch) startedSilent = true;
    else if (startedSilent && running) {
      startedSilent = false;
      if (worldMs < SILENT_RESTART_WINDOW_MS) {
        // START is refused while the match runs: it is sent once the room is back at the song select.
        runtime.command({ type: "action", action: "lobby" });
        restarting = true;
      }
    }
  }

  function playStepCues(view: WorldView, local: number) {
    for (const player of local === -1 ? view.players : [view.players[local]!]) {
      for (const cue of cuesBetween(before?.players[player.slot], player)) {
        sfx.play(cue);
        if (local !== -1 && (cue === "struck" || cue === "mine"))
          navigator.vibrate?.(40);
      }
    }
    before = view;
  }

  function recordLocalRun(
    mine: WorldView["players"][number],
    sample: {
      running: boolean;
      epoch: number;
      heard: number;
      endMs: number;
      finished: boolean;
    },
  ) {
    const { running, epoch, heard, finished, endMs } = sample;
    if (running && songClock.audible)
      collector.observe(mine, `${epoch}:${prefs.offsetMs}`);
    runLogger.observe(mine, String(epoch), heard - prefs.offsetMs);
    // The frame after the song ended has its last steps in it: that is the run the result graphs.
    if (reportDue && finished) {
      reportDue = false;
      const log = runLogger.log();
      showReport(
        {
          steps: [...log.steps],
          misses: [...log.misses],
          combo: [...log.combo],
          unplaced: log.unplaced,
        },
        endMs,
      );
    }
  }

  function screenTrack(
    world:
      NonNullable<ReturnType<typeof runtime.roomState>>["world"] | undefined,
    roomMs: number | undefined,
  ): ClockedSong | undefined {
    // A phone that is a controller makes no music: the shared screen does.
    return world && roomMs !== undefined && model?.screen === "play"
      ? songOf(world.song)
      : undefined;
  }
  function syncPlayback(now: number) {
    const state = runtime.roomState();
    const roomMs = runtime.songMs();
    const world = state?.world;
    const song = screenTrack(world, roomMs);
    // A started song waits for every device's audio: this one says when it is done getting it, or needs none (a
    // phone that is a pad makes no music).
    const held = runtime.held();
    if (held && world && readyForSong(model, world.song)) runtime.ready();
    syncPauseMenu(now);
    // A paused song is silent and stays where it stood: it is not followed until the clock runs again.
    if (leavingSong && state?.stage !== "running") leavingSong = false;
    const still = pauseClock.paused || leavingSong;
    // Held, the song is silent at its first moment; it starts when the room lets it go.
    if (!still) songClock.follow(roomMs, held ? undefined : song);
    syncRestart(state);
    return { state, roomMs, world, song, held, still };
  }

  function samplePerformance(
    view: WorldView,
    sample: {
      local: number;
      running: boolean;
      epoch: number;
      heard: number;
      state: ReturnType<typeof runtime.roomState>;
      song: ClockedSong | undefined;
    },
  ) {
    const { local, running, epoch, heard, state, song } = sample;
    playStepCues(view, local);
    // Only what was played by ear counts: a silent page or a phone used as a pad plays to another clock.
    const mine = local === -1 ? undefined : view.players[local];
    if (mine && !mine.bot)
      recordLocalRun(mine, {
        running,
        epoch,
        heard,
        endMs: view.endMs,
        finished: state?.stage === "over",
      });
    const timing = library.timing(view.song);
    // Fade and Ping-pong change this device's own song, for the rider playing on it. A shared screen plays one song
    // for everybody in the room, so there it is left alone.
    if (song) {
      const shape = mine
        ? songShape(
            mine.effects,
            heard,
            timing?.beatAt(heard / MS_PER_SECOND) ?? 0,
          )
        : undefined;
      song.shape(shape?.level ?? 1, shape?.pan ?? 0);
    }
    return { mine, timing };
  }

  function playbackTime(
    now: number,
    {
      running,
      still,
      worldMs,
    }: { running: boolean; still: boolean; worldMs: number },
  ) {
    if (!running) return worldMs;
    return still ? pausedMs : songClock.songMs(now);
  }
  function frame(now: number) {
    // Asked first, so one bad frame cannot stop the drawing for good.
    if (!over) requestAnimationFrame(frame);
    const began = performance.now();
    probe.frameStart(now, began);
    frameLead.frame(now);
    sampleSongClock();
    const { state, roomMs, world, song, held, still } = syncPlayback(now);
    if (!model || model.screen === "lobby" || !world) {
      before = undefined;
      unlock.hidden = loadFailed.hidden = holdNote.hidden = true;
      return;
    }
    showSongHold(model, held, world.song);
    const running = roomMs !== undefined;
    const silent = showAudioAvailability(model, { waiting: held, running });
    // Sound that has been heard in this match and stops for a moment (a tab left and returned to) restarts nothing.
    const epoch = state?.epoch ?? -1;
    syncSilentStart({ silent, running, epoch, worldMs: world.ms });
    const heard = playbackTime(now, { running, still, worldMs: world.ms });
    const view = runtime.picture(heard - prefs.offsetMs);
    if (!view) return;
    const local = model.localSlot;
    const { mine, timing } = samplePerformance(view, {
      local,
      running,
      epoch,
      heard,
      state,
      song,
    });
    if (stage.hidden) return;
    // The frame is seen a refresh after it starts: the arrows are drawn where the sound will be then.
    const drawn = heard + frameLead.ms + prefs.visualMs;
    const beat = timing?.beatAt(drawn / MS_PER_SECOND) ?? 0;
    scene.draw(view, {
      songMs: drawn,
      beat,
      bpm: timing?.bpmAt(beat) ?? 120,
      steps: stepsOf(view),
      names: model.names,
      local,
      speed: prefs.speed,
      down: prefs.down,
      title: model.title,
      chartNames: model.chartNames,
      totals: model.totals,
      totalSongs: model.totalSongs,
      itemKey: coarse() ? "ITEM" : keyLabel(prefs.keys.item[0] ?? ""),
      sideInset,
      topInset,
      titleInsets,
    });
    const done = performance.now();
    probe.frameEnd(done);
    lab?.frame(began, done, {
      mine: mine && !mine.bot ? mine : undefined,
      running,
      audible: songClock.audible,
      epoch,
      song: view.song,
      title: model.title,
    });
    refreshLatency(done);
  }
  function refreshLatency(done: number) {
    if (latencyBox && done - latencyShown > LATENCY_REFRESH_MS) {
      latencyShown = done;
      latencyBox.textContent = latencyText(probe.report(), latencyContext());
    }
  }
  requestAnimationFrame(frame);
  if (debugTiming)
    void import("./timing-lab.js").then(({ createTimingLab }) => {
      if (labGone) return;
      lab = createTimingLab({
        mode: "game",
        doc: document,
        win: window,
        audio,
        songClock,
        probe,
        frameLead,
        prefs: () => prefs,
        setPrefs(next) {
          updatePrefs(next);
          panel.refresh();
        },
        latencyContext,
        openScreen() {
          location.href = withFlags(endpoints.appUrl("?timing"));
        },
        now: () => performance.now(),
      });
      document.body.append(lab.element);
    });
  // For smokes and for a player's bug report: where the sound, the room and the picture are, read from the console.
  Object.assign(window, {
    fusemania: {
      clock: () => ({
        audible: songClock.audible,
        driftMs: songClock.drift,
        heardMs: songClock.songMs(),
        roomMs: runtime.songMs(),
        latencyMs: (audio.clock()?.latency() ?? 0) * MS_PER_SECOND,
        loaded: songs.settled(runtime.roomState()?.world?.song ?? ""),
        held: runtime.held(),
      }),
      view: () => runtime.picture(songClock.songMs() - prefs.offsetMs),
      /** Press-to-handler and press-to-frame percentiles, the audio clock's figures and this run's hit errors. */
      latency: () => ({ ...probe.report(), ...latencyContext() }),
      latencyText: () => latencyText(probe.report(), latencyContext()),
      /** A `?debugtiming` page's whole session: what the panel shows, and its log as JSON lines. */
      timing: () => lab?.snapshot(),
      timingLog: () => lab?.logText() ?? "",
      /** This device's own notes in the song being played: `[ms, column, kind]`. */
      notes: () => {
        const world = runtime.roomState()?.world;
        const mine = world?.players.find((each) => each.id === viewer.me);
        const chart = world && mine && library.steps(world.song, mine.chart);
        return (chart?.notes ?? []).map((note) => [
          note.ms,
          note.column,
          note.kind,
        ]);
      },
    },
  });

  const renderLobby = (next: Model, view: View) => {
    const room = next.lobby;
    roster.update(
      room.members.map((member) => ({
        id: member.id,
        removableBot: room.removable.includes(member.id),
        slot: member.slot,
        // Alone there is nobody to tell apart from.
        name: member.you && !solo ? `${member.name} (you)` : member.name,
        color: slotColor(member.slot),
        status: !member.connected
          ? "OFFLINE"
          : member.bot
            ? `AI · ${member.chart}`
            : member.ready
              ? `READY · ${member.chart}`
              : member.chart,
      })),
    );
    addBot.hidden = !room.canAddBot;
    lobbyAction.update(room.action);
    lobbySession.update(room.session);
    showOptions();
    setText(lobbyNote, room.note);
    lobbyNote.hidden = !room.note;
    tvOption.hidden = !(viewer.host && !display && !solo);
    if (tvToggle.checked !== view.settings.display)
      tvToggle.checked = view.settings.display;
    tvLink.hidden = !view.settings.display;
    shownChart = next.chart;
    picker.update({
      song: view.settings.song,
      chart: next.chart,
      mode: view.settings.mode,
      host: room.editable,
    });
    roomLayout.update(room.members.length, CAPACITY);
  };

  const showSongResults = resultUpdates({
    results,
    controllerResult,
    controllerRematch,
    controllerLobby,
    rankedStatus,
    rankedRetry,
    card,
    drawGraph,
  });
  let lastStage = "";
  function showRoomScreen(next: Model, view: View) {
    connecting.hidden = true;
    main.dataset.screen = next.screen;
    main.dataset.stage = view.stage;
    main.dataset.song = view.world?.song ?? view.settings.song;
    main.dataset.playing = String(next.playing);
    // A restart passes through the song select for a moment: it is not shown.
    lobby.hidden = next.screen !== "lobby" || restarting;
    if (lobby.hidden) lobbyBar.menu.close();
    stage.hidden = next.screen !== "play";
    controller.hidden = next.screen !== "controller";
    nameEntry.form.hidden = !next.askName;
  }

  function syncSongPreview(next: Model, view: View) {
    // The song select's music plays in the lobby only; a match's song is the audio clock's.
    if (next.screen === "lobby" && !display && !restarting) {
      preview.show(view.settings.song);
    } else preview.stop();
    if (view.stage === "over" && lastStage === "running" && next.result)
      sfx.fanfare(
        !next.result.rows.some((row) => row.you && /^[CD]$/.test(row.grade)),
      );
  }

  function syncTimingReport(view: View) {
    if (
      !party &&
      view.stage === "over" &&
      lastStage === "running" &&
      view.world
    ) {
      judgeTiming(view.world.song);
      reportDue = true;
    } else if (view.stage !== "over") {
      clearTiming();
      reportDue = false;
      clearGraph();
    }
  }

  function syncStage(next: Model, view: View) {
    // A calibration or a key capture left open takes every key: it ends when the room moves on.
    if (view.stage !== lastStage) panel.cancel();
    lastStage = view.stage;
    // Whoever is not the host is told why their song stopped or began again.
    const hostDid = hostWatch(view.stage, performance.now());
    if (hostDid && !solo && !viewer.host && !display)
      flash.show(hostDid, performance.now());
    // A restart still prepares the lobby, in case the next start is refused.
    if (next.screen === "lobby") renderLobby(next, view);
  }

  function syncControlsGuide(next: Model, view: View) {
    const touchGuide = coarse() || next.screen === "controller";
    const watching = display || (view.stage !== "lobby" && !next.playing);
    menu.update({
      canLobby: viewer.host && view.stage !== "lobby" && !display,
      touch: touchGuide,
      spectator: watching && view.stage === "running",
      display,
      controls: guide().controls,
    });
    roundControls.update({
      round: view.matchId,
      visible: roundStarting(view),
      touch: touchGuide,
      spectator: watching,
      display,
      controls: guide().controls,
    });
    const guideParent = next.screen === "controller" ? controller : screen;
    if (roundControls.element.parentElement !== guideParent)
      guideParent.append(roundControls.element);
  }

  function showSongControls(next: Model, view: View) {
    // The song.
    setText(note, next.note);
    note.hidden = !next.note;
    // Only while the song runs: the results are tapped, not played.
    const live =
      next.screen === "play" && next.playing && !display && !next.result;
    playScreen.update(live);
    const touchOn = coarse() && live;
    touch.row.hidden = !touchOn;
    const battle = view.play.mode === BATTLE_MODE;
    touch.item.hidden = controllerPads.item.hidden = !battle;
    main.dataset.touch = String(touchOn);
    measurePlayHud();
    scene.resize();
  }

  function showPhoneController(next: Model) {
    // The phone controller.
    if (next.localSlot !== -1) {
      controller.style.setProperty("--c", slotColor(next.localSlot));
      setText(controllerName, next.names[next.localSlot] ?? "");
    }
    setText(controllerState, next.status);
  }

  function render(next: Model, view: View) {
    if (over) return;
    model = next;
    ownSeat = view.seats.find((seat) => seat.id === viewer.me && !seat.watcher);
    if (party && next.screen === "lobby") {
      connecting.hidden = false;
      stage.hidden = controller.hidden = true;
      return;
    }
    showRoomScreen(next, view);
    syncSongPreview(next, view);
    syncTimingReport(view);
    syncStage(next, view);
    syncControlsGuide(next, view);
    showSongControls(next, view);
    showPhoneController(next);
    showSongResults(next, !!party);
  }

  // ---- the runtime ----
  const { history, historySnapshot, observeScores } = roomHistory(
    connection,
    () => runtime,
    rankedRun,
    refreshRankedStatus,
  );
  const seat = chooseSeat(connection, nameEntry.form);
  const callbacks: FusemaniaCallbacks = {
    state(frame, roomSettings) {
      const mode = observeSong(frame, roomSettings, connection, runtime);
      settings = roomSettings;
      const next = present(library, frame, viewer, observeScores(frame, mode));
      if (party) {
        runtime.acceptPartySong(display);
        party.tick(runtime, partySongResult(runtime));
        render(next, frame);
        return;
      }
      seat(next, runtime);
      render(next, frame);
      const snapshot = historySnapshot();
      history.observe(snapshot.receipts, snapshot.confirmedTick);
    },
    event() {
      // Everything shown comes from the view: a rollback can change an outcome after its event.
    },
    status(text) {
      const shown = roomFailure(text);
      say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      viewer.me = id;
      viewer.host = host;
    },
    kicked() {
      party?.error("Your seat was removed from the song.");
      say("The host removed you from the room", "error");
    },
    ended() {
      lobbyBar.menu.close();
      say("Room ended", "error");
      over = true;
      playScreen.destroy();
      songClock.stop();
      preview.stop();
      for (const part of [connecting, nameEntry.form, lobby, stage, controller])
        part.hidden = true;
      if (party) return party.error("The song room closed.");
      closed.hidden = false;
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          if (roomFailure(String(body.error ?? "")) === NOT_OPEN)
            say(NOT_OPEN, "error");
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
  const runtime = connectRoom(connection, callbacks, pauseClock);
  installRoomLifecycle(window, {
    stop: () => {
      history.dispose();
      runtime.stop();
    },
    destroy: () => {
      stopPlaytestInput();
      menu.dispose();
      playMenu.dispose();
      lobbyBar.menu.dispose();
      panel.dispose();
      songClock.stop();
      scene.destroy();
      lab?.dispose();
      lab = undefined;
      labGone = true;
    },
    reload: () => location.reload(),
  });
  window.addEventListener("resize", () => {
    measurePlayHud();
    scene.resize();
    drawGraph();
  });

  // Keys: while this device plays, ours are swallowed so Space never scrolls or presses a focused button.
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !model?.playing);
  const captured = new Set<string>();
  function handlePauseKey(event: KeyboardEvent) {
    // Escape pauses a solo song and takes the pause away again, and opens and closes a room's menu over its song;
    // the Escape that closed another menu does neither.
    if (
      event.code === "Escape" &&
      (playMenu.isOpen || pausable() || menuable())
    ) {
      event.preventDefault();
      if (
        event.repeat ||
        performance.now() - menuClosedAt < MENU_REOPEN_DELAY_MS
      )
        return true;
      if (playMenu.isOpen) resume();
      else openMenu();
      return true;
    }
    return false;
  }

  function pickerFocus(target: EventTarget | null) {
    return (
      !typing(target) ||
      (target instanceof HTMLButtonElement && picker.element.contains(target))
    );
  }
  function playAgain(event: KeyboardEvent) {
    // A result that offers another go takes Enter as its main button, without the mouse.
    if (
      model?.result?.host &&
      event.code === "Enter" &&
      !(event.target instanceof HTMLButtonElement)
    ) {
      event.preventDefault();
      resultPrimary();
      return true;
    }
    return false;
  }
  function handleSelectionKey(event: KeyboardEvent) {
    if (party || event.repeat) return;
    if (playAgain(event)) return;
    if (
      model?.screen === "lobby" &&
      // The speeds are open over the select: their keys are not the carousel's.
      lobbyBar.menu.panel.hidden &&
      // A cover, an arrow or a chip that was just clicked keeps the focus: the carousel's keys still turn it.
      pickerFocus(event.target) &&
      picker.element.offsetParent !== null &&
      !PAGE_KEYS.has(event.code) &&
      picker.key(event.code)
    )
      event.preventDefault();
  }

  function handleSongKey(event: KeyboardEvent) {
    if (typing(event.target)) return;
    const action = actionOf(prefs, event.code);
    // − and + change this device's speed in the middle of a song, unless the player made them step keys.
    const nudge = action ? undefined : SPEED_KEYS[event.code];
    if (nudge) {
      event.preventDefault();
      // One step a press: a held key does not run through every speed.
      if (!event.repeat) nudgeSpeed(nudge);
      return;
    }
    if (!action) return;
    event.preventDefault();
    captured.add(event.code);
    if (event.repeat) return;
    if (action === "item") throwItem(event.timeStamp);
    else press(COLUMN_ACTIONS.indexOf(action), event.code, event.timeStamp);
  }

  document.addEventListener("keydown", (event) => {
    if (menu.isOpen() || modalOpen() || panel.busy || modifierHeld(event))
      return;
    if (handlePauseKey(event)) return;
    // A paused song takes no steps, nor does one under its menu; the buttons keep Enter, Space and Tab.
    if (pauseClock.paused || playMenu.isOpen) return;
    if (!model?.playing) return handleSelectionKey(event);
    handleSongKey(event);
  });
  document.addEventListener("keyup", (event) => {
    for (let column = 0; column < COLUMNS; column++)
      lift(column, event.code, event.timeStamp);
    if (captured.delete(event.code)) event.preventDefault();
  });
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: () => letGoAll(),
  });
  window.addEventListener("blur", () => letGoAll());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      letGoAll();
      panel.cancel();
      // Nobody is watching the arrows: a solo song waits.
      pause();
    }
  });
  preventStageZoom(stage, controller);
  runtime.start();
}
