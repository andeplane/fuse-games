import { createPlayScreen, createTopBar, fitPlayViewport } from "fuse-ui";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { requestedRoomSlot } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { partyResult, partySettings } from "./party.js";
import { createResultsHistory } from "fuse-ui/results-history";
import { historyReceipts } from "../online/history.js";
import "fuse-ui/social.css";
import {
  observeConfirmedPlay,
  startGameAnalytics,
  createPlayMetrics,
} from "fuse-ui/play-metrics";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "./style.css";
import QRCode from "qrcode";
import {
  PeerTransport,
  createEndpoints,
  createRoom,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import {
  MAX_PACKET_BYTES,
  createLeadClock,
  ticksAhead,
  uuid,
} from "fuse-netcode";
import {
  button,
  createAppPortal,
  createGameMenu,
  createHowToPlay,
  createInviteCard,
  createLandingCard,
  createNameEntry,
  createNotice,
  showInvalidRoomPage,
  createRoomLayout,
  createRoster,
  createLiveResults,
  createResultsScreen,
  createSharedTvOption,
  createRoundControls,
  el,
  enterSolo,
} from "fuse-ui";
import {
  DEFAULT_SETTINGS,
  LEFT,
  RIGHT,
  ROUND_SECONDS,
  WIN_TARGETS,
  botInput,
  type Settings,
} from "../engine/index.js";
import { freightGame, type View } from "../online/game.js";
import { seatName } from "../online/names.js";
import { FreightRuntime, type FreightCallbacks } from "../online/runtime.js";
import { blend, fraction } from "../render/interpolate.js";
import type { WorldView } from "../engine/index.js";
import {
  createCueLatch,
  createSmoother,
  forward,
  forwardInputs,
  memoBot,
} from "./forward.js";
import { createScene, effectKey, VIEW_H, VIEW_W } from "../render/scene.js";
import { seatColor } from "../render/palette.js";
import { resultBar, resultReport } from "./result-report.js";
import {
  RULES,
  createBays,
  createRulePanel,
  trainIcon,
  type Rule,
} from "../render/illustrations.js";
import type { MakeSurface } from "../render/sprites.js";
import {
  createAudio,
  loadPrefs,
  mutedByQuery,
  savePrefs,
  type Cue,
  type GameAudio,
  type Mood,
} from "./audio.js";
import { HeldControls } from "./controls.js";
import { present, type Card, type Model, type Viewer } from "./presenter.js";
import {
  NOT_OPEN,
  keys,
  roomFailure,
  safeStore,
  sessionFor,
} from "fuse-ui/room-session";

const controllerGuide = {
  controls: [
    { keys: "A / ←", action: "Hold to steer left relative to your train" },
    { keys: "D / →", action: "Hold to steer right" },
    {
      keys: "RELEASE BOTH",
      action: "Your train drives straight on its own",
    },
  ],
  touchControls: [
    {
      keys: "◀ LEFT / RIGHT ▶",
      action: "Hold to steer relative to your train",
    },
    {
      keys: "RELEASE BOTH",
      action: "Your train drives straight on its own",
    },
  ],
  goal: "Collect loose wagons, steal rivals' tails, and drive into a DELIVER dock to bank them. Deliver the most before the whistle.",
} as const;

/**
 * The page's glue: it reads the query, builds the screens from fuse-ui components and its own HUD, wires the runtime
 * to the transport, draws every animation frame from the runtime's frame timing and turns keys and touches into held
 * steering bits. The decisions live in the presenter, the renderer and the engine.
 */
const GAME = freightGame.id;
const assignment = partyGameSession(GAME);
const party = createPartyGame(assignment);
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
const query = new URLSearchParams(location.search);
const muted = mutedByQuery(location.search);
const autopilot = query.has("autopilot");
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
const drawAhead = query.get("lead") !== "off";
/** `?probe` publishes where this device's train was last drawn, for the press-to-picture measurement. */
const probe = query.has("probe");
const app = document.querySelector<HTMLElement>("#app")!;
const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** A link within the game that keeps this page's developer flags: `mute`, `autopilot`, `lead` and `probe`. */
const DEV_FLAGS = ["mute", "autopilot", "lead", "probe"] as const;
const withFlags = (path: string) => {
  const kept = DEV_FLAGS.filter((flag) => query.has(flag)).map((flag) =>
    query.get(flag) ? `${flag}=${encodeURIComponent(query.get(flag)!)}` : flag,
  );
  return kept.length
    ? `${path}${path.includes("?") ? "&" : "?"}${kept.join("&")}`
    : path;
};
const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
const coarse = () => matchMedia("(pointer: coarse)").matches;
const touchFirst = () =>
  matchMedia("(hover: none) and (pointer: coarse)").matches;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const make: MakeSurface = (width, height) => {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  return surface;
};

// ---- sound ----
const audio: GameAudio = createAudio(muted, loadPrefs(store, touchFirst()));
// iOS counts a touch's end, a click or a key as the gesture that may start sound, not a touch's pointerdown.
for (const type of [
  "pointerdown",
  "pointerup",
  "touchend",
  "click",
  "keydown",
] as const)
  document.addEventListener(type, () => audio.resume(), { passive: true });

/** Whether an element is on screen now, so an animation off it can skip its frame. */
function onScreen(element: Element): () => boolean {
  let visible = true;
  if (typeof IntersectionObserver !== "undefined")
    new IntersectionObserver((entries) => {
      for (const entry of entries) visible = entry.isIntersecting;
    }).observe(element);
  return () => visible && element.isConnected;
}

// ---- shared pieces ----
function logo(): HTMLElement {
  const brand = el("a", "", "ff-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(
    el("b", "FUSE", "ff-brand-fuse"),
    el("b", "FREIGHT", "ff-brand-freight"),
  );
  return brand;
}
function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "ff-top");
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, logo(), social.element(), ...extra);
  return createTopBar({
    element: bar,
    gameId: GAME,
    sound: {
      enabled: () => !audio.prefs.muted.music || !audio.prefs.muted.effects,
      forcedMute: audio.silenced,
      setEnabled: (on) => {
        if (audio.silenced) return;
        audio.setMuted("music", !on);
        audio.setMuted("effects", !on);
        savePrefs(store, audio.prefs);
        if (on) audio.resume();
      },
    },
  });
}

/** Canvases that animate while shown: the splash's depot, the rules panels and the lobby's bays. */
const animations = new Set<(now: number) => void>();
const animate = (now: number) => {
  for (const run of animations) run(now);
  requestAnimationFrame(animate);
};
requestAnimationFrame(animate);

function pictureCanvas(width: number, height: number, className: string) {
  const canvas = el("canvas", "", className) as HTMLCanvasElement;
  const ratio = Math.min(2, window.devicePixelRatio || 1) * 1.5;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const g = canvas.getContext("2d")!;
  return { canvas, g, ratio };
}

const RULE_TEXT: Record<Rule, [string, string]> = {
  steer: ["STEER", "The train drives itself. Steer left or right."],
  collect: ["COLLECT", "Drive over loose carts. They couple on at the back."],
  steal: [
    "STEAL",
    "Cross a rival's tail: every wagon behind the hit breaks loose.",
  ],
  deliver: [
    "DELIVER",
    "Drive into a dock. Every wagon you pull scores a point.",
  ],
};

/** The illustrated rules: four animated panels and the one line that decides the round. */
function howToPlay(): HTMLElement {
  const section = el("section", "", "ff-howto");
  const grid = el("div", "", "ff-howto-grid");
  RULES.forEach((rule, index) => {
    const card = el("article", "", "ff-rule");
    const { canvas, g, ratio } = pictureCanvas(240, 120, "ff-rule-canvas");
    const panel = createRulePanel(g, make, rule);
    const [title, body] = RULE_TEXT[rule];
    const head = el("header", "", "ff-rule-head");
    head.append(el("b", String(index + 1), "ff-rule-number"), el("h3", title));
    card.append(head, el("p", body), canvas);
    grid.append(card);
    const shown = onScreen(canvas);
    animations.add((now) => {
      if (!shown() || canvas.offsetParent === null) return;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      panel.draw(now);
    });
  });
  section.append(
    grid,
    el(
      "p",
      "🏆 MOST DELIVERED WAGONS WINS · 1–5 DRIVERS · BOTS FILL THE DEPOT",
      "ff-howto-foot",
    ),
  );
  return section;
}

function keyHelp(): HTMLElement {
  const list = el("dl", "", "ff-keys");
  for (const [keysText, what] of [
    ["A / ←", "Steer left"],
    ["D / →", "Steer right"],
    ["TOUCH", "Hold the big ◀ ▶ buttons"],
  ])
    list.append(el("dt", keysText), el("dd", what));
  return list;
}

// ---- the splash ----
function landing(): void {
  document.body.classList.add("ff-landing-page");
  audio.mood("menu");
  const splash = el("section", "", "ff-splash");
  const card = createLandingCard({
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE FREIGHT",
    howToPlay: [createHowToPlay(controllerGuide), howToPlay()],
    tagline:
      "Little trains, big plans. Collect loose carts, cut your rivals' tails and deliver before the whistle.",
    soloText: "PLAY SOLO VS BOTS",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = withFlags(endpoints.appUrl(`?room=${room.code}`));
    },
    onSolo: () => {
      menu.dispose();
      enterSolo(window, withFlags(endpoints.appUrl("?solo=1")), () =>
        room(true),
      );
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(endpoints.appUrl(`?room=${code}`));
    },
  });
  const back = el("a", "All games", "ff-back");
  back.href = import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const front = el("div", "", "ff-splash-front");
  front.append(card.element);
  splash.append(front);
  const menu = createGameMenu(controllerGuide);
  menu.update({ canLobby: false, touch: coarse() });
  app.replaceChildren(header([back, menu.element]), splash);
}

/** A button that holds `bits` while a pointer is down on it. */
function holdButton(
  label: string,
  className: string,
  bits: number,
  controls: HeldControls,
): HTMLButtonElement {
  const pad = button(label, className);
  const source = `pad:${className}:${label}`;
  let captured = false;
  const down = (event: PointerEvent) => {
    if (playtestInputBlocked(document)) return;
    event.preventDefault();
    try {
      // Keeps the press while the thumb slides off the pad; a pointer the browser no longer tracks cannot be captured.
      pad.setPointerCapture(event.pointerId);
      captured = true;
    } catch {
      // Uncaptured, the press ends when the thumb leaves the pad, since its pointerup may land elsewhere.
      captured = false;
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
  pad.addEventListener("pointerleave", () => {
    if (!captured) up();
  });
  pad.addEventListener("contextmenu", (event) => event.preventDefault());
  return pad;
}

function room(solo: boolean): void {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    showInvalidRoomPage(app, header(), withFlags(endpoints.appUrl()));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("ff-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  const history = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code: session.code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => viewer.me,
    now: () => performance.now(),
  });
  const leaveRoom = () => {
    if (party) return;
    controls.clear();
    history.close(
      () => {
        const state = runtime.roomState();
        return {
          receipts: state ? historyReceipts(state) : [],
          confirmedTick: runtime.confirmedFrame()?.logTick ?? -1,
        };
      },
      () => {
        runtime.stop();
        location.href = withFlags(endpoints.appUrl());
      },
    );
  };
  const icons = [0, 1, 2, 3, 4].map((slot) =>
    (trainIcon(make, slot) as HTMLCanvasElement).toDataURL(),
  );
  const icon = (slot: number) => {
    const image = el("img", "", "ff-icon") as HTMLImageElement;
    image.src = icons[slot] ?? icons[0]!;
    image.alt = "";
    return image;
  };

  // ---- the page ----
  // How the room is doing sits at the lobby's foot, and beside the menu while a match is on the screen (a link that
  // is retrying or a driver who lags is said there, as it always was); what went wrong is said above the room.
  const status = createNotice({ className: "ff-status" }),
    live = createNotice({ className: "ff-live" }),
    problem = createNotice({ className: "ff-alert" });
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
  // Returning to the lobby ends play for everyone, so keep an explicit second action.
  const lobbyConfirm = el("dialog", "", "ff-lobby-confirm");
  const cancelLobby = button("CANCEL"),
    endMatch = button("BACK TO LOBBY", "fui-button-primary");
  cancelLobby.onclick = () => lobbyConfirm.close();
  endMatch.onclick = () => {
    lobbyConfirm.close();
    runtime.command({ type: "action", action: "lobby" });
  };
  lobbyConfirm.append(
    el("h2", "END THIS MATCH?"),
    el("p", "Returning to the lobby ends the current match for everyone."),
    cancelLobby,
    endMatch,
  );
  const menu = createGameMenu({
    ...controllerGuide,
    onLobby: () => lobbyConfirm.showModal(),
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
    element: top,
    onOpenChange: (open) => {
      if (open) {
        releaseAll();
        captured.clear();
      }
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  // Lobby.
  const lobby = el("section", "", "ff-lobby"),
    lobbyMain = el("div", "", "ff-lobby-main"),
    lobbySide = el("aside", "", "ff-lobby-side"),
    roster = createRoster({
      emptyText: "No drivers yet",
      removeBot: {
        className: "ff-remove",
        onRemove: (id) =>
          runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    addBot = button("+ ADD BOT", "ff-add-bot"),
    start = button("START THE TRAINS ▶", "fui-button-primary ff-start"),
    lobbyNote = el("p", "", "fui-lobby-note");
  // Shared TV is the room's choice, made in the room: the host turns it on here and opens the screen beside it.
  // The choice is remembered for the next room this device creates.
  const sharedTv = createSharedTvOption({
    className: "ff-tv-option",
    onChange: (display) => {
      const sent = runtime.command({
        type: "settings",
        settings: { ...settings, display },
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
  const bays = pictureCanvas(480, 190, "ff-bays");
  const bayPainter = createBays(bays.g, make);
  let bayState: { slot: number; taken: boolean; you: boolean }[] = [
    0, 1, 2, 3, 4,
  ].map((slot) => ({ slot, taken: false, you: false }));
  const baysShown = onScreen(bays.canvas);
  animations.add((now) => {
    if (lobby.hidden || !baysShown()) return;
    bays.g.setTransform(bays.ratio, 0, 0, bays.ratio, 0, 0);
    bayPainter.draw(bayState, now);
  });
  lobbyMain.append(bays.canvas);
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
      runtime.command({
        type: "join",
        name,
        slot: requestedRoomSlot(nameEntry.form),
      });
    },
  });
  const rosterBox = el("div", "", "ff-roster");
  rosterBox.append(
    el("h2", "DRIVERS", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  lobbySide.append(rosterBox);
  addBot.onclick = () =>
    runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  start.onclick = () => runtime.command({ type: "action", action: "start" });

  // Depot rules: the host's to change.
  let settings: Settings = { ...DEFAULT_SETTINGS };
  const rules = el("div", "", "ff-rules");
  const choice = <K extends keyof Settings>(
    key: K,
    label: string,
    options: readonly [Settings[K], string][],
  ) => {
    const row = el("label", "", "ff-rule-setting"),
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
      // Kept at once, so a second change before the next frame builds on this one rather than undoing it.
      settings = { ...settings, [key]: picked[0] };
      runtime.command({ type: "settings", settings });
    };
    row.append(el("span", label), select);
    rules.append(row);
    return (value: Settings[K], editable: boolean) => {
      if (select.value !== String(value)) select.value = String(value);
      select.disabled = !editable;
    };
  };
  const showWins = choice(
    "wins",
    "ROUND WINS TO WIN",
    WIN_TARGETS.map((wins) => [wins, String(wins)] as const),
  );
  const showSeconds = choice(
    "seconds",
    "ROUND LENGTH",
    ROUND_SECONDS.map((seconds) => [seconds, `${seconds} seconds`] as const),
  );
  const lobbyActions = el("div", "", "ff-lobby-actions");
  lobbyActions.append(start);
  const depotRules = el("div", "", "ff-depot-rules");
  depotRules.append(
    el("h2", "DEPOT RULES", "fui-lobby-title"),
    rules,
    lobbyNote,
    lobbyActions,
    keyHelp(),
  );
  depotRules.hidden = display;
  lobbySide.append(depotRules);
  lobby.append(lobbyMain, lobbySide);
  const lobbyRules = howToPlay();
  lobbyRules.prepend(el("h2", "HOW TO PLAY", "ff-howto-title"));
  lobbyRules.classList.add("ff-howto-lobby");
  lobbyRules.hidden = true;

  // The depot: canvas, HUD, banner, scoreboard and the result card on one 16:9 screen.
  const stage = el("section", "", "ff-stage"),
    screen = el("div", "", "ff-screen"),
    canvas = el("canvas", "", "ff-canvas") as HTMLCanvasElement,
    hud = el("div", "", "ff-hud"),
    cardsLeft = el("div", "", "ff-cards"),
    cardsRight = el("div", "", "ff-cards ff-cards-right"),
    clock = el("div", "", "ff-clock"),
    clockValue = el("b", "01:15"),
    callout = el("span", "", "ff-callout"),
    roundLine = el("small", "", "ff-round"),
    banner = el("div", "", "ff-banner"),
    bannerTitle = el("strong"),
    bannerDetail = el("span"),
    board = el("section", "", "ff-board"),
    boardTitle = el("h2"),
    boardRows = el("ol"),
    boardNext = el("p", "", "ff-board-next"),
    note = el("div", "", "ff-note"),
    hint = el("div", "", "ff-hint");
  clock.append(clockValue, callout);
  banner.append(bannerTitle, bannerDetail);
  board.append(el("small", "ROUND OVER"), boardTitle, boardRows, boardNext);
  hint.append(
    el("span", "◀ LEFT", "ff-hint-key"),
    el("span", "The train drives itself", "ff-hint-text"),
    el("span", "RIGHT ▶", "ff-hint-key"),
  );
  hud.append(
    cardsLeft,
    clock,
    cardsRight,
    roundLine,
    banner,
    board,
    note,
    hint,
  );
  // The result: the shared results screen over the page. A phone controller keeps its own card.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: leaveRoom,
    backText: "Leave",
    onAction: (id) =>
      runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  screen.append(canvas, hud);

  // Touch buttons under or over the depot, and the phone controller for a shared screen.
  const controls = new HeldControls((bits) => runtime.input(bits));
  const touch = el("div", "", "ff-touch");
  touch.append(
    holdButton("◀", "ff-pad ff-pad-left", LEFT, controls),
    holdButton("▶", "ff-pad ff-pad-right", RIGHT, controls),
  );
  stage.append(screen, touch);
  // A phone's live match is the whole screen; the 16:9 depot is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: () => controls.clear(),
  });

  const controller = el("section", "", "ff-controller"),
    controllerHead = el("header", "", "ff-controller-head"),
    controllerName = el("b"),
    controllerState = el("span"),
    controllerBody = el("div", "", "ff-controller-body");
  const controllerIcon = el("span", "", "ff-controller-icon");
  controllerHead.append(controllerIcon, controllerName, controllerState);
  controllerBody.append(
    holdButton("◀ LEFT", "ff-pad ff-pad-left ff-pad-big", LEFT, controls),
    holdButton("RIGHT ▶", "ff-pad ff-pad-right ff-pad-big", RIGHT, controls),
  );
  const controllerResult = el("section", "", "ff-controller-result"),
    controllerResultTitle = el("h2"),
    controllerResultWaiting = el("p"),
    controllerResultActions = el("div", "", "ff-lobby-actions"),
    controllerRematch = button("REMATCH", "fui-button-primary"),
    controllerLobby = button("LOBBY");
  controllerRematch.onclick = () =>
    runtime.command({ type: "action", action: "rematch" });
  controllerLobby.onclick = () =>
    runtime.command({ type: "action", action: "lobby" });
  controllerResultActions.append(controllerLobby, controllerRematch);
  controllerResult.append(
    el("small", "MATCH OVER"),
    controllerResultTitle,
    controllerResultWaiting,
    controllerResultActions,
  );
  controllerResult.hidden = true;
  controller.append(controllerHead, controllerResult, controllerBody);

  // Until the first frame nothing of the room shows, so a room that turns out not to exist never offers its controls.
  const connecting = el("p", "Connecting to the depot…", "ff-connecting"),
    closed = el("section", "", "ff-closed"),
    closedBack = el(
      "a",
      "BACK TO FUSE FREIGHT",
      "fui-button-primary ff-closed-back",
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
  const main = el("main", "", "ff-room");
  // The name form stands above every screen: a newcomer mid-match picks a name and drives from the next round.
  main.append(
    problem.element,
    connecting,
    closed,
    nameEntry.form,
    lobby,
    lobbyRules,
    stage,
    controller,
    results.element,
  );
  screen.append(roundControls.element);
  app.replaceChildren(top, main, lobbyConfirm);
  if (party) top.remove();
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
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
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat) runtime.command({ type: "join", name: ownSeat.name, slot });
    },
    addAI: addBot,
    settings: [rules, lobbyRules],
    actions: [lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the drivers scroll under them.
    actionsInHeader: true,
    extras: [sharedTv.element],
    status: status.element,
    ...(solo
      ? { compact: true, heading: "Solo vs bots" }
      : { heading: "Room" }),
  });
  lobby.hidden = true;
  lobbyRules.hidden = true;
  stage.hidden = true;
  controller.hidden = true;
  nameEntry.form.hidden = true;
  let over = false;

  // ---- drawing ----
  const g = canvas.getContext("2d")!;
  const scene = createScene(g, make);
  let scale = 1;
  let gutterX = 0,
    gutterY = 0;
  const fit = () => {
    // The canvas's own layout size: a phone's play screen can draw it turned, which a screen box would have swapped.
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (playScreen.mode() === "off") {
      scale = canvas.width / VIEW_W;
      gutterX = gutterY = 0;
    } else {
      const fit = fitPlayViewport(canvas.width, canvas.height, VIEW_W, VIEW_H);
      scale = fit.scale;
      gutterX = fit.x / scale;
      gutterY = fit.y / scale;
    }
  };
  new ResizeObserver(fit).observe(screen);
  let model: Model | undefined;
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawBot = memoBot(botInput),
    latch = createCueLatch();
  /** What to draw now: the forward run when the newest frame is the room's newest world, otherwise the two frames blended. */
  const picture = (now: number): WorldView | undefined => {
    const timing = runtime.frameTiming();
    const newer = timing?.newer.world;
    if (!timing || !newer) return undefined;
    const state = runtime.roomState();
    if (
      !drawAhead ||
      state?.stage !== "running" ||
      !state.world ||
      state.world.step !== newer.step
    )
      return blend(
        timing.older?.world,
        newer,
        fraction(timing.older?.tick, timing.newer.tick, timing.tick),
      );
    const ahead = leadClock(ticksAhead(timing), timing.newer.logTick, now);
    return latch(
      smoother.apply(
        forward(
          state.world,
          ahead,
          forwardInputs(
            state,
            runtime.self,
            runtime.heldNow,
            // A bot answers the world it sees, and what this device holds changes that world ahead of the fold.
            drawBot((timing.revision ?? 0) * 64 + runtime.heldNow),
          ),
        ),
        timing.revision ?? 0,
        newer.step,
        { ...state.held },
        now,
        runtime.self,
      ),
    );
  };
  animations.add((now) => {
    const world = stage.hidden ? undefined : picture(now);
    if (!world) return;
    if (probe) {
      const mine = world.trains.find((t) => t.id === viewer.me);
      Reflect.set(window, "__fuseFreightProbe", {
        at: performance.now(),
        step: world.step,
        hx: mine?.hx,
        hy: mine?.hy,
      });
    }
    g.setTransform(scale, 0, 0, scale, gutterX * scale, gutterY * scale);
    scene.draw({
      gutterX,
      gutterY,
      world,
      me: viewer.me,
      labels: model?.labels ?? new Map(),
      now,
      reducedMotion,
    });
  });

  // ---- the HUD ----
  const cards = new Map<string, Record<string, HTMLElement>>();
  function cardForDriver(c: Card) {
    let card = cards.get(c.id);
    if (!card) {
      const root = el("article", "", "ff-card");
      card = {
        root,
        icon: icon(c.slot),
        tag: el("b", "", "ff-card-tag"),
        name: el("span", "", "ff-card-name"),
        score: el("b", "", "ff-card-score"),
        carry: el("span", "", "ff-card-carry"),
        wins: el("span", "", "ff-card-wins"),
      };
      const label = el("span", "", "ff-card-label");
      label.append(card.tag!, card.name!);
      const numbers = el("span", "", "ff-card-numbers");
      numbers.append(card.score!, card.carry!);
      root.append(card.icon!, label, numbers, card.wins!);
      cards.set(c.id, card);
    }
    return card;
  }

  function trackCargo(c: Card, root: HTMLElement) {
    // Wagons gone without a delivery were stolen: the card flashes, so the victim notices from anywhere.
    const was = pulled.get(c.id);
    if (was && c.carrying < was.carrying && c.score === was.score) {
      root.classList.remove("robbed");
      void root.offsetWidth;
      root.classList.add("robbed");
    }
    pulled.set(c.id, { carrying: c.carrying, score: c.score });
  }

  const renderCards = (list: Card[]) => {
    for (const [id, card] of cards)
      if (!list.some((c) => c.id === id)) {
        card.root!.remove();
        cards.delete(id);
      }
    list.forEach((c, index) => {
      const card = cardForDriver(c);
      const root = card.root!;
      // Up to three cards on each side of the clock, in seat order.
      const side = index < Math.ceil(list.length / 2) ? cardsLeft : cardsRight;
      if (root.parentElement !== side) side.append(root);
      root.style.setProperty("--c", seatColor(c.slot));
      root.style.order = String(c.slot);
      root.dataset.state = c.state;
      root.classList.toggle("you", c.you);
      root.classList.toggle("away", c.away);
      root.classList.toggle("full", c.full);
      root.classList.toggle("lead", c.place === 1 && c.score > 0);
      setText(card.tag!, c.you ? "YOU" : c.tag);
      setText(card.name!, c.name);
      setText(card.score!, String(c.score).padStart(2, "0"));
      setText(
        card.carry!,
        c.full ? "FULL" : c.carrying ? `+${c.carrying}` : "",
      );
      setText(card.wins!, c.wins ? "♛".repeat(Math.min(3, c.wins)) : "");
      trackCargo(c, root);
    });
  };
  const pulled = new Map<string, { carrying: number; score: number }>();
  let cardRound = "";

  function showRoomScreen(next: Model, view: View) {
    ownSeat = next.lobby.members.find((member) => member.you);
    connecting.hidden = true;
    main.dataset.screen = next.screen;
    main.dataset.stage = view.stage;
    lobby.hidden = next.screen !== "lobby";
    lobbyRules.hidden = next.screen !== "lobby" || display;
    stage.hidden = next.screen !== "play";
    // The match fills a phone from its first countdown to its last round; the results and the lobby are tapped.
    playScreen.update(
      next.screen === "play" &&
        !display &&
        !next.result &&
        (view.stage === "running" || view.stage === "between"),
    );
    controller.hidden = next.screen !== "controller";
    nameEntry.form.hidden = !!party || !next.askName;
  }

  function showLobbySettings(next: Model, view: View) {
    // Lobby.
    roster.update(
      next.lobby.members.map((member) => ({
        id: member.id,
        removableBot: next.lobby.removable.includes(member.id),
        slot: member.slot,
        // Alone with the bots there is nobody to tell apart from: the seat reads "You", not "You (you)".
        name: member.you && !solo ? `${member.name} (you)` : member.name,
        color: seatColor(member.slot),
        status: member.bot
          ? "AI DRIVER"
          : member.connected
            ? `P${member.slot + 1} ✓`
            : "OFFLINE",
      })),
    );
    bayState = [0, 1, 2, 3, 4].map((slot) => {
      const member = next.lobby.members.find((m) => m.slot === slot);
      return { slot, taken: !!member, you: member?.you ?? false };
    });
    addBot.hidden = !next.lobby.canAddBot;
    start.hidden = !next.lobby.showStart;
    start.disabled = !next.lobby.canStart;
    setText(lobbyNote, next.lobby.note);
    lobbyNote.hidden = !next.lobby.note;
    sharedTv.update(view.settings.display, viewer.host && !display && !solo);
    showWins(view.settings.wins, next.lobby.editable);
    showSeconds(view.settings.seconds, next.lobby.editable);
  }

  function syncControlsGuide(next: Model, view: View) {
    const touchGuide = coarse() || next.screen === "controller";
    menu.update({
      canLobby: !party && viewer.host && view.stage !== "lobby" && !display,
      canLeave: !party,
      touch: touchGuide,
      spectator: display || !next.seated,
      display,
    });
    roundControls.update({
      round: view.round,
      visible: next.controlsVisible,
      touch: touchGuide,
      spectator: display || !next.seated,
      display,
    });
    const guideParent = next.screen === "controller" ? controller : screen;
    if (roundControls.element.parentElement !== guideParent)
      guideParent.append(roundControls.element);
    if (view.stage === "lobby" && lobbyConfirm.open) lobbyConfirm.close();
  }

  function showTrainHud(next: Model, view: View) {
    // HUD.
    // A new round empties every train: that is not a theft.
    const round = `${view.matchId}:${view.round}:${view.world?.seed ?? ""}`;
    if (round !== cardRound) pulled.clear();
    cardRound = round;
    renderCards(next.cards);
    setText(clockValue, next.time);
    clock.classList.toggle("urgent", next.urgent);
    setText(callout, next.callout);
    callout.hidden = !next.callout;
    setText(roundLine, next.round);
    banner.hidden = !next.banner;
    if (next.banner) {
      setText(bannerTitle, next.banner.title);
      setText(bannerDetail, next.banner.detail);
      bannerDetail.hidden = !next.banner.detail;
      banner.dataset.tone = next.banner.tone;
    }
  }

  function showScoreboard(next: Model) {
    board.hidden = !next.board;
    if (next.board) {
      setText(boardTitle, next.board.title);
      setText(boardNext, next.board.next);
      const key = JSON.stringify(next.board.rows);
      if (boardRows.dataset.rows !== key) {
        boardRows.dataset.rows = key;
        boardRows.replaceChildren(
          ...next.board.rows.map((row) => {
            const item = el("li", "");
            item.style.setProperty("--c", seatColor(row.slot));
            item.append(
              el("b", String(row.place), "ff-board-place"),
              icon(row.slot),
              el("span", row.name, "ff-board-name"),
              el("b", String(row.score), "ff-board-score"),
              el("small", row.detail),
            );
            return item;
          }),
        );
      }
    }
  }

  function showSteeringControls(next: Model, view: View) {
    setText(note, next.note);
    note.hidden = !next.note;
    hint.hidden =
      !(next.driving || view.world?.phase === "countdown") || display;
    // Touch buttons: on touch screens, while this device drives.
    touch.hidden = !(coarse() && next.driving && !display);
  }

  function showPhoneController(next: Model) {
    // The phone controller.
    const mine = next.cards.find((c) => c.you);
    if (mine) {
      controller.style.setProperty("--c", seatColor(mine.slot));
      if (controllerIcon.dataset.slot !== String(mine.slot)) {
        controllerIcon.dataset.slot = String(mine.slot);
        controllerIcon.replaceChildren(icon(mine.slot));
      }
      setText(controllerName, `${mine.tag} · ${mine.name}`);
      setText(
        controllerState,
        next.banner?.title ??
          (next.board
            ? next.board.next
            : mine.state === "out"
              ? "NEXT ROUND"
              : `${mine.score} DELIVERED${mine.carrying ? ` · +${mine.carrying}` : ""}${mine.full ? " · FULL" : ""}`),
      );
    }
    controllerResult.hidden = !next.result;
    controllerBody.hidden = !!next.result;
    if (next.result) {
      setText(controllerResultTitle, next.result.title);
      setText(controllerResultWaiting, next.result.waiting);
      controllerResultWaiting.hidden = !next.result.waiting;
      controllerResultActions.hidden = !next.result.host;
    }
  }

  function showRoundResults(next: Model) {
    // Result.
    const result = next.result;
    liveResults.render(next.screen === "controller" ? undefined : result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, { color: seatColor, friend }),
      bar: resultBar,
    });
  }

  function render(next: Model, view: View) {
    if (over) return;
    model = next;
    if (party && (view.stage !== "running" || view.round !== 1)) {
      stage.hidden = controller.hidden = true;
      playScreen.update(false);
      connecting.hidden = false;
      setText(
        connecting,
        view.stage === "lobby" ? "Joining the Cup…" : "Confirming the round…",
      );
      return;
    }
    showRoomScreen(next, view);
    showLobbySettings(next, view);
    syncControlsGuide(next, view);
    showTrainHud(next, view);
    showScoreboard(next);
    showSteeringControls(next, view);
    showPhoneController(next);
    showRoundResults(next);
  }

  // ---- sounds ----
  const heard = new Set<string>();
  let lastBanner = "",
    lastSeed = -1,
    lastFull = false,
    lastPhase = "",
    first = true;
  function syncArrival(view: View, next: Model) {
    // A page that arrives mid-round (a reload, a late join) starts from what it sees, without a fanfare for it.
    const arriving = first;
    first = false;
    if (arriving && view.world) {
      lastSeed = view.world.seed;
      for (const fx of view.world.fx) heard.add(effectKey(fx));
      lastPhase = `${view.round}:${view.world.phase}`;
      lastBanner = next.banner?.title ?? "";
      lastFull = next.cards.find((c) => c.you)?.full ?? false;
    }
  }

  function syncRoundMusic(view: View, next: Model) {
    const mood: Mood =
      view.stage === "running" && view.world?.phase === "play"
        ? next.urgent
          ? "final"
          : "round"
        : "menu";
    audio.mood(mood);
  }

  function playTrainEffects(world: NonNullable<View["world"]>) {
    if (world.seed !== lastSeed) {
      lastSeed = world.seed;
      heard.clear();
      for (const fx of world.fx) heard.add(effectKey(fx));
    }
    // Keyed by what happened, not by id: a rollback that renumbers effects does not replay their sounds.
    for (const fx of world.fx)
      if (!heard.has(effectKey(fx))) {
        heard.add(effectKey(fx));
        // A driver's device pings for its own cargo and wall knocks only; the shared screen and watchers, which
        // drive nothing, hear every train's pick-ups. Cuts, deliveries and bumps always sound; new carts never do.
        const own = world.trains.find((t) => t.id === viewer.me)?.slot;
        if (fx.kind === "spawn") continue;
        if (fx.kind === "collect" && own !== undefined && fx.slot !== own)
          continue;
        if (fx.kind === "wall" && fx.slot !== own) continue;
        audio.play(fx.kind as Cue);
      }
    if (heard.size > 2000) heard.clear();
  }

  function playRoundCues(
    world: NonNullable<View["world"]>,
    view: View,
    next: Model,
  ) {
    const full = next.cards.find((c) => c.you)?.full ?? false;
    if (full && !lastFull) audio.play("full");
    lastFull = full;
    const phase = `${view.round}:${world.phase}`;
    if (phase !== lastPhase) {
      if (world.phase === "outro") audio.play("whistle");
      lastPhase = phase;
    }
    const title = next.banner?.title ?? "";
    if (title !== lastBanner) {
      if (["3", "2", "1"].includes(title)) audio.play("count");
      else if (title === "GO!") audio.play("go");
      else if (title.includes("SECONDS LEFT")) audio.play("final");
      else if (title.includes("WINS") || title.startsWith("SHARED"))
        audio.play("win");
      lastBanner = title;
    }
  }

  function listen(view: View, next: Model) {
    syncArrival(view, next);
    syncRoundMusic(view, next);
    const world = view.world;
    if (!world) return;
    playTrainEffects(world);
    playRoundCues(world, view, next);
  }

  // ---- the runtime ----
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  function joinRememberedSeat(next: Model) {
    // The host is seated like anyone else who has a name: opening a room is taking its first seat.
    if (!party && next.askName && remembered && !joinSent) {
      joinSent = true;
      runtime.command({
        type: "join",
        slot: requestedRoomSlot(nameEntry.form),
        name: remembered,
      });
    }
    if (next.seated) joinSent = false;
  }

  function driveAutopilot() {
    // For smokes and demos: `?autopilot` drives this device's train with the AI's answer, through the same
    // held-controls path a player's keys take.
    const room = autopilot ? runtime.roomState() : undefined,
      mine = room?.world?.trains.find((t) => t.id === viewer.me);
    if (room?.world && mine && room.stage === "running")
      controls.hold("autopilot", botInput(room.world, mine));
  }

  const callbacks: FreightCallbacks = {
    state(frame, roomSettings) {
      const confirmed = runtime.confirmedFrame();
      const cupResult = party && partyResult(confirmed);
      party?.tick(runtime, cupResult);
      // A draw may advance the native game while another device is catching up.
      if (party && frame.round > 1)
        return render(present(frame, viewer), frame);
      if (!display && !party && confirmed)
        history.observe(historyReceipts(confirmed), confirmed.logTick);
      observeConfirmedPlay(
        reportPlay,
        frame,
        () => confirmed,
        (frame) => ({
          matchId: frame.matchId,
          roundActive: frame.world?.phase === "play",
          roundEnded: frame.stage === "between" || frame.stage === "over",
          active: frame.stage === "running",
          ended: party ? !!cupResult : frame.stage === "over",
          round: frame.round,
          playerCount: frame.seats.filter((seat) => !seat.watcher).length,
          botCount: frame.seats.filter((seat) => seat.bot).length,
          seated: frame.seats.some(
            (seat) => seat.id === viewer.me && !seat.watcher,
          ),
          mode: solo ? "solo" : roomSettings.display ? "shared" : "online",
        }),
      );
      settings = roomSettings;
      const next = present(frame, viewer);
      main.dataset.round = String(frame.round);
      joinRememberedSeat(next);
      render(next, frame);
      listen(frame, next);
      driveAutopilot();
      runtime.flush();
      main.dataset.driving = String(next.driving);
      main.dataset.phase = frame.world?.phase ?? "";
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
      party?.error("You lost your seat in Fuse Freight.");
      say("The host removed you from the room", "error");
    },
    ended() {
      if (party) return party.error("The Fuse Freight room closed.");
      say("Room ended", "error");
      over = true;
      controls.clear();
      playScreen.destroy();
      for (const part of [
        connecting,
        nameEntry.form,
        lobby,
        lobbyRules,
        stage,
        controller,
      ])
        part.hidden = true;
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
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  const runtime = new FreightRuntime(
    code,
    assignment
      ? partySettings(assignment.pick.preset, assignment.shared)
      : { ...DEFAULT_SETTINGS, display: shared },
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
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      history.dispose();
      stopPlaytestInput();
    },
    reload: () => location.reload(),
  });

  // Keys: while this device drives, ours are swallowed so arrows never scroll or move a focused control; otherwise a
  // focused button, field or select keeps its own keys (REMATCH, START and the name form work from the keyboard).
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !model?.driving);
  const captured = new Set<string>();
  document.addEventListener("keydown", (event) => {
    if (
      menu.isOpen() ||
      modalOpen() ||
      lobbyConfirm.open ||
      typing(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    // A repeat presses nothing new, but a held game key must stay swallowed
    // or the page scrolls and a focused button fires under the player.
    if (event.repeat) {
      if (captured.has(event.code)) event.preventDefault();
      return;
    }
    if (controls.press(event.code)) {
      captured.add(event.code);
      event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => {
    controls.release(event.code);
    if (captured.delete(event.code)) event.preventDefault();
  });
  // Letting go of everything also unlights the pads, whose pointerup may never come.
  const releaseAll = () => {
    controls.clear();
    for (const pad of document.querySelectorAll(".ff-pad.held"))
      pad.classList.remove("held");
  };
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: releaseAll,
  });
  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAll();
  });
  runtime.start();
}

if (assignment) room(false);
else if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
