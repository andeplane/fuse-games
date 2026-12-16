import { GamepadInput, browserGamepads } from "fuse-ui/gamepad";
import {
  createPlayScreen,
  createTopBar,
  fitPlayViewport,
  localPoint,
  enterSolo,
} from "fuse-ui";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { requestedRoomSlot } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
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
  createControllerRow,
  createGameMenu,
  createInviteCard,
  createHowToPlay,
  createLandingCard,
  createNameEntry,
  createNotice,
  showInvalidRoomPage,
  createPhoneLayout,
  createPicker,
  createLiveResults,
  createResultsScreen,
  createRoomLayout,
  createRoster,
  createRoundControls,
  createSharedTvOption,
  el,
} from "fuse-ui";
import {
  HERO_KINDS,
  botInput,
  type HeroKind,
  type WorldView,
} from "../engine/index.js";
import { VIEW_H, VIEW_W } from "../engine/view-kit.js";
import { axeGame, type View } from "../online/game.js";
import { DEFAULT_HERO, isHero, seatName } from "../online/names.js";
import { AxeRuntime, type AxeCallbacks } from "../online/runtime.js";
import { createResultsHistory } from "fuse-ui/results-history";
import { createScene } from "../render/scene.js";
import { SEAT_COLORS } from "../render/seat-colors.js";
import type { MakeSurface } from "../render/surface.js";
import { AxeAudio } from "./audio/director.js";
import { WebAudioBackend } from "./audio/web-backend.js";
import { HeldControls } from "./controls.js";
import {
  AXE_CONTROLS,
  AXE_TOUCH_CONTROLS,
  AXE_GOAL,
  showAxeRoundControls,
} from "./control-guide.js";
import { PendingPick, SoloOpening } from "./flow.js";
import { gamepadBits } from "./gamepad.js";
import { drawn } from "./interpolate.js";
import {
  createSmoother,
  forward,
  forwardInputs,
  loggedBits,
  memoBot,
} from "./forward.js";
import { DPad, directionName, padButtons, releasePads } from "./pad.js";
import {
  HEROES,
  TEXT,
  partyLabel,
  pixelScale,
  present,
  type Card,
  type Model,
  type Viewer,
} from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import {
  NOT_OPEN,
  keys,
  roomFailure,
  safeStore,
  sessionFor,
} from "./session.js";

/**
 * The page's glue: it reads the query, builds the screens from fuse-ui components, wires the runtime to the
 * transport, draws every animation frame into the native 320 × 180 canvas and scales it up by whole numbers, and turns
 * keys, touches and gamepads into held control bits. The decisions live in the presenter, the pads, the scene and the
 * engine.
 */
const GAME = axeGame.id;
const analytics = startGameAnalytics(GAME);
const reportPlay = createPlayMetrics(analytics.track, () => performance.now());
/** The renderer's surfaces in the browser: a canvas and its 2D context, smoothing off, `putImageData` the fast path. */
const canvasSurface: MakeSurface<HTMLCanvasElement> = (width, height) => {
  const image = el("canvas");
  [image.width, image.height] = [width, height];
  const paint = image.getContext("2d")!;
  paint.imageSmoothingEnabled = false;
  const putPixels = (rgba: Uint8ClampedArray<ArrayBuffer>) =>
    paint.putImageData(new ImageData(rgba, width, height), 0, 0);
  return { image, paint, putPixels };
};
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
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
const drawAhead = query.get("lead") !== "off",
  /** `?probe` publishes where this device's hero was last drawn, for `scripts/lead-press-latency.ts`. */
  probe = query.has("probe");
const app = document.querySelector<HTMLElement>("#app")!;
const secret = () => uuid().replaceAll("-", "") + uuid().replaceAll("-", "");
/** A link within the game that keeps this page's `mute` flag. */
const withFlags = (path: string) =>
  query.has("mute") ? `${path}${path.includes("?") ? "&" : "?"}mute` : path;
const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
/** The hero this browser picked last: what it joins with, never what the screen says a seat plays. */
const storedHero = (): HeroKind => {
  const hero = store.getItem(names.hero);
  return isHero(hero) ? hero : DEFAULT_HERO;
};

function header(extra: HTMLElement[] = []): HTMLElement {
  const bar = el("header", "", "fa-top"),
    brand = el("a", "", "fa-brand");
  brand.href = withFlags(endpoints.appUrl());
  brand.append(el("b", "FUSE"), el("b", "AXE"));
  const portal = createAppPortal({
    document,
    current: GAME,
    base: import.meta.env.BASE_URL,
    search: location.search,
  });
  bar.append(portal.element, brand, social.element(), ...extra);
  return createTopBar({
    element: bar,
    gameId: GAME,
    sound: {
      forcedMute: query.has("mute"),
      enabled: () =>
        store.getItem(names.music) !== "0" ||
        store.getItem(names.effects) !== "0",
      setEnabled: (on) => {
        if (query.has("mute")) return;
        store.setItem(names.music, on ? "1" : "0");
        store.setItem(names.effects, on ? "1" : "0");
      },
    },
  });
}
function keyHelp(): HTMLElement {
  return createHowToPlay({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
  });
}
/** A hero's badge: its initial on its colour, until the sprites arrive. */
function badge(hero: string): HTMLElement {
  const info = isHero(hero) ? HEROES[hero] : undefined,
    mark = el("span", info?.name[0] ?? "?", "fa-badge");
  if (info) mark.style.setProperty("--hero", info.color);
  return mark;
}

function landing(): void {
  const menu = createGameMenu({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
  });
  menu.update({
    canLobby: false,
    canLeave: false,
    touch: matchMedia("(pointer: coarse)").matches,
  });
  const card = createLandingCard({
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE AXE",
    howToPlay: {
      controls: AXE_CONTROLS,
      touchControls: AXE_TOUCH_CONTROLS,
      goal: AXE_GOAL,
    },
    tagline:
      "Three heroes take the road east to the Dark Keep. Cleave through Vorhal's raiders alone or with up to four friends.",
    soloText: "PLAY SOLO",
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
  const back = el("a", "All games", "fa-back");
  back.href = import.meta.env.BASE_URL + (query.has("mute") ? "?mute" : "");
  app.replaceChildren(header([back, menu.element]), card.element);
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
    display = session.kind === "room" && session.role === "display",
    joinLink = endpoints.appUrl(`?room=${code}`);
  const coarse = matchMedia("(pointer: coarse)"),
    portrait = matchMedia("(orientation: portrait)");
  const viewer: Viewer = {
    me: "",
    host: solo,
    solo,
    display,
    touch: coarse.matches,
  };
  // The TV: the game as large as it goes, with the room's QR code in the header for a latecomer's phone.
  document.body.classList.toggle("fa-display", display);
  // Keys, touches and gamepads hold bits here; the runtime logs their changes while this device plays a hero.
  const controls = new HeldControls((bits) => runtime.input(bits));

  // ---- the page ----
  // The room's state is one line: at the lobby's foot while the room waits, beside the menu while a run is on.
  // What went wrong is said apart from it, above the room, so a failure is never a quiet line at the foot.
  const status = createNotice({ className: "fa-status" }),
    live = createNotice({ className: "fa-live" }),
    problem = createNotice({ className: "fa-alert" }),
    tvInvite = el("div", "", "fa-tv-invite"),
    tvQr = el("img", "", "fa-tv-qr");
  tvQr.alt = `QR code to join room ${code}`;
  tvInvite.append(tvQr, el("span", "SCAN TO JOIN"));
  if (display)
    void QRCode.toDataURL(joinLink, { margin: 1, width: 160 }).then(
      (url) => {
        tvQr.src = url;
      },
      // Without a code the header says nothing of it; the room's code beside it is still there to type.
      () => tvInvite.remove(),
    );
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
  // The host can take the room back to the lobby, and its hero picker, from a run.
  const menu = createGameMenu({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
    onLobby: () => runtime.command({ type: "action", action: "lobby" }),
    onLeave: () => leaveRoom(),
    onOpenChange: (open) => {
      letGo();
      if (
        !open &&
        !model?.askName &&
        (model?.screen === "play" || model?.screen === "controller")
      ) {
        // Menu closure returns keys to the run, including J/Z on its continue card.
        // A focused MENU button would reopen the menu on Enter instead.
        main.focus({ preventScroll: true });
      }
    },
  });
  const roundControls = createRoundControls({
    controls: AXE_CONTROLS,
    touchControls: AXE_TOUCH_CONTROLS,
    goal: AXE_GOAL,
  });
  // Sound: this browser's MUSIC and EFFECTS choices, kept; `?mute` silences the page and leaves them alone.
  const muted = query.has("mute"),
    audio = new AxeAudio(new WebAudioBackend(true), store, names, muted);
  // Browsers hold audio until a gesture; every gesture retries, since a phone can suspend it again later.
  for (const type of ["pointerdown", "keydown", "touchend"] as const)
    window.addEventListener(type, () => audio.unlock(), {
      capture: true,
      passive: true,
    });
  // The room's code is on its invitation, and in the lobby its state is at the lobby's foot: the bar holds the
  // state only while a run is on.
  const top = header([live.element, tvInvite, menu.element]);

  createTopBar({
    element: top,
    sound: {
      enabled: () => audio.music || audio.effects,
      forcedMute: muted,
      setEnabled: (on) => {
        audio.setMusic(on);
        audio.setEffects(on);
        if (on) audio.unlock();
      },
    },
    onOpenChange: (open) => {
      if (open) letGo();
    },
  });
  const modalOpen = () =>
    playtestInputBlocked(document) ||
    Boolean(document.querySelector("dialog[open]"));

  // The lobby: who is here and which hero each plays; this device's pick, and the host's START.
  const lobby = el("section", "", "fa-lobby"),
    lobbyMain = el("div", "", "fa-panel"),
    lobbySide = el("aside", "", "fa-panel fa-side"),
    roster = createRoster({
      emptyText: "No heroes yet",
      avatar: badge,
      removeBot: {
        className: "fa-remove",
        onRemove: (id) =>
          runtime.command({ type: "bot", action: "remove", id }),
      },
    }),
    blurb = el("p", "", "fa-blurb"),
    lobbyNote = el("p", "", "fui-lobby-note"),
    addBot = button("+ BOT", "fa-add-bot"),
    start = button("START", "fui-button-primary fa-start");
  const picker = createPicker<HeroKind>({
    legend: "CHOOSE YOUR HERO",
    choices: HERO_KINDS.map((id) => ({ id, label: HEROES[id].name })),
    selected: storedHero(),
    dataKey: "hero",
    art: badge,
    onPick(hero) {
      store.setItem(names.hero, hero);
      // Seated, the room decides: the pick shows until the seat's hero answers, then the seat's hero shows, whether
      // or not this pick landed.
      if (model?.seated && runtime.pick(hero)) pending.pick(hero, tick);
    },
  });
  if (!solo)
    lobbyMain.append(
      createInviteCard({
        code,
        link: joinLink,
        qr: (text) => QRCode.toDataURL(text, { margin: 1, width: 360 }),
      }).element,
    );
  // Shared TV is the room's choice, made in the room: the game on a TV (this room's `?display=1` page), every
  // seat's phone its controller. The choice is kept only once the room has taken it, and this browser offers it to
  // the next room it creates.
  const sharedTv = createSharedTvOption({
    className: "fa-tv-option",
    onChange: (display) => {
      const sent = runtime.command({ type: "settings", settings: { display } });
      if (sent) store.setItem(names.shared, display ? "1" : "0");
      return sent;
    },
    onOpenScreen: () =>
      window.open(
        withFlags(endpoints.appUrl(`?room=${code}&display=1`)),
        "_blank",
      ),
  });
  // The host seats bot companions (solo too), each playing its seat's hero, and removes them before setting out.
  addBot.onclick = () =>
    runtime.command({
      type: "bot",
      action: "add",
      slot: requestedRoomSlot(addBot),
    });
  lobbyMain.append(
    el("h2", "HEROES", "fui-lobby-title"),
    roster.element,
    addBot,
  );
  lobbySide.append(picker.element, blurb, lobbyNote, start, keyHelp());
  lobby.append(lobbyMain, lobbySide);
  start.onclick = () => runtime.command({ type: "action", action: "start" });

  // The game: the native frame, scaled by whole numbers and letterboxed; its HUD names the party.
  const stage = el("section", "", "fa-stage"),
    screen = el("div", "", "fa-screen"),
    canvas = el("canvas", "", "fa-canvas"),
    note = el("p", "", "fa-note");
  // The stage flow's card over the game: a cleared stage's tally, camp's caption, the continue countdown.
  const card = el("div", "", "fa-card"),
    cardTitle = el("h2", "", "fa-card-title"),
    cardLine = el("p", "", "fa-card-line"),
    cardClock = el("strong", "", "fa-card-clock"),
    cardHint = el("p", "", "fa-card-hint"),
    tally = el("table", "", "fa-tally"),
    actions = el("div", "", "fa-card-actions"),
    continueButton = button(
      TEXT.continueButton,
      "fui-button-primary fa-continue",
    );
  actions.append(continueButton);
  card.append(cardTitle, cardLine, cardHint, cardClock, tally, actions);
  card.hidden = true;
  continueButton.onclick = () => runtime.continueRun();
  // The run's end: the shared results screen over the page, on a phone's controller and the shared screen too.
  const results = createResultsScreen({
    document,
    // The screen covers the page's own bar: whoever is not the host still has a way out of the room.
    onBack: () => leaveRoom(),
    backText: "Leave",
    onAction: (id) =>
      runtime.command({
        type: "action",
        action: id === "rematch" ? "rematch" : "lobby",
      }),
  });
  const liveResults = createLiveResults(results);
  // The HUD draws the party in pixels; the canvas says it in words.
  canvas.setAttribute("role", "img");
  // The pads: an 8-way d-pad a thumb slides on, and ATTACK, JUMP and MAGIC. One set, over the game's corners on a
  // touch screen whose hero fights, or filling a shared screen's phone (`placePads`).
  const dpadPad = el("div", "", "fa-dpad"),
    touch = el("div", "", "fa-touch");
  dpadPad.setAttribute("role", "group");
  dpadPad.setAttribute(
    "aria-label",
    "Move: slide to steer, double-tap left or right to run",
  );
  for (const side of ["up", "down", "left", "right"])
    dpadPad.append(el("i", "", `fa-dpad-${side}`));
  const dpad = new DPad(
    dpadPad,
    (bits) => {
      if ((menu.isOpen() || modalOpen()) && bits !== 0) return;
      controls.hold("dpad", bits);
      dpadPad.dataset.dir = directionName(bits);
    },
    undefined,
    // An upright phone draws the stage turned: the thumb is placed along the pad's own axes.
    (x, y) => localPoint(dpadPad, x, y),
  );
  // A lift that lands off the pad (a thumb that slid off, a pad that moved) still ends its press.
  for (const type of ["pointerup", "pointercancel"] as const)
    window.addEventListener(type, (event) => dpad.lift(event.pointerId));
  const fightPads = createControllerRow({
    buttons: padButtons((source, bits) => {
      if (!menu.isOpen() && !modalOpen()) controls.hold(source, bits);
    }),
    className: "fui-controller fa-buttons",
  }).element;
  touch.append(dpadPad, fightPads);
  screen.append(canvas, touch, card);
  stage.append(screen, note);

  // A shared screen's phone: its seat in the seat's colour, then the d-pad, the stage flow's card and the buttons.
  const controller = el("section", "", "fa-controller"),
    controllerHead = el("header", "", "fa-controller-head"),
    controllerBadge = el("span", "", "fa-badge"),
    controllerName = el("b"),
    controllerHero = el("span"),
    controllerBody = el("div", "", "fa-controller-body"),
    controllerCenter = el("div", "", "fa-controller-center"),
    controllerNote = el("p", "", "fa-controller-note");
  controllerHead.append(controllerBadge, controllerName, controllerHero);
  controllerCenter.append(controllerNote);
  controller.append(controllerHead, controllerBody);
  // The pads let go of everything they hold when they move (the d-pad's thumb and every button), whether or not the
  // browser tells the pad in its new place that the thumb lifts. Hiding them is the phone layout's `clearControls`.
  const letGoPads = () =>
    releasePads(dpad, (source, bits) => controls.hold(source, bits));
  const placePads = (onController: boolean) => {
    if (dpadPad.parentElement === (onController ? controllerBody : touch))
      return;
    letGoPads();
    if (onController)
      controllerBody.append(dpadPad, controllerCenter, fightPads);
    else touch.append(dpadPad, fightPads);
  };

  // Until the first frame nothing of the room shows, so a room that turns out not to exist never offers its controls.
  const connecting = el("p", "Connecting to the room…", "fa-connecting"),
    closed = el("section", "", "fa-panel fa-closed"),
    closedBack = el("a", "BACK TO FUSE AXE", "fui-button-primary");
  closedBack.href = withFlags(endpoints.appUrl());
  closed.append(
    el("h2", "ROOM CLOSED", "fui-lobby-title"),
    el(
      "p",
      "This room has ended, or it never existed. Start a new one, or play solo.",
    ),
    closedBack,
  );
  // The name form stands above every screen: a newcomer mid-run picks a name and plays from the next run.
  const nameEntry = createNameEntry({
    normalize: (raw) => seatName(raw) ?? "",
    initial: social.playerName(store.getItem(names.name)) ?? "",
    onInput: (value) => store.setItem(names.name, value),
    buttonText: "JOIN",
    onSubmit: (name) => {
      store.setItem(names.name, name);
      runtime.command({
        type: "join",
        slot: requestedRoomSlot(nameEntry.form),
        name,
        avatarId: storedHero(),
      });
    },
  });
  const main = el("main", "", "fa-room");
  main.tabIndex = -1;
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
  app.replaceChildren(top, main, roundControls.element);
  /** This device's own seat in the lobby, as the last frame had it. */
  let ownSeat: { name: string; slot: number } | undefined;
  createRoomLayout({
    // Seated already: any open seat is a move. The hero is the player's own pick, and goes along.
    ownSlot: () => ownSeat?.slot,
    onMove: (slot) => {
      if (ownSeat) runtime.command({ type: "join", name: ownSeat.name, slot });
    },
    primaryAction: start,
    playerName: () => social.playerName(undefined) ?? undefined,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    element: lobby,
    roster,
    capacity: 5,
    join: nameEntry.form,
    // ADD FRIEND on a hero's row and INVITE FRIENDS under Copy link: the shared room's, in every game.
    friends: social.friends,
    addAI: addBot,
    settings: [picker.element, blurb],
    actions: [lobbyNote],
    // Back, Settings and START lead the room and stay there; the invitation and the heroes scroll under them.
    actionsInHeader: true,
    extras: [sharedTv.element],
    status: status.element,
    ...(solo ? { compact: true, heading: "Solo run" } : { heading: "Room" }),
  });
  // SoloOpening holds the first few frames. Keep the transferred scene
  // visible while waiting for the hero picker, with its controls inactive.
  lobby.hidden = !solo;
  lobby.inert = solo;
  connecting.hidden = solo;
  start.hidden = true;
  for (const part of [closed, nameEntry.form, stage, controller, tvInvite])
    part.hidden = true;
  // A gamepad has no events: the frame loop polls it, and the pad in use holds its bits like a key.
  const gamepads = new GamepadInput(
    browserGamepads(navigator),
    gamepadBits,
    (bits) => controls.hold("gamepad", bits),
  );
  const letGo = () => {
    controls.clear();
    letGoPads();
    gamepads.letGo();
  };
  // A phone's live run is the whole screen; the 16:9 picture is drawn turned when the phone is upright.
  // The round's controls card rides on the stage while it is the screen, so it turns with it.
  const playScreen = createPlayScreen({
    stage,
    wide: true,
    onChange: (mode) => {
      letGo();
      (mode === "off" ? app : stage).append(roundControls.element);
    },
  });
  // A phone in play shows the pads' hints as each stage begins. The game's own menu stays where the shared bar put
  // it, in the bar's menu, on a phone as on a desktop: moved out, it lay over the bar's buttons and the room's Back.
  const phone = createPhoneLayout({
    root: app,
    clearControls: letGo,
    hints: ["SLIDE TO WALK · DOUBLE-TAP TO RUN", "ATTACK · JUMP · MAGIC"],
  });
  // Both phone and desktop use the same menu; the phone layout still owns sizing and pad hints.
  phone.toggle.hidden = true;
  let phase = { phase: "", live: false, results: false };
  const layOut = (resized: boolean) => {
    if (!model) return;
    document.body.classList.toggle("fa-phone", model.phone);
    phone.update(
      { active: model.phone, portrait: portrait.matches },
      phase,
      resized,
      model.screen === "controller",
    );
  };
  window.addEventListener("resize", () => layOut(true));
  let over = false;
  let model: Model | undefined;
  // The log tick of the newest frame, and the hero this device has picked that the seat has not yet answered.
  let tick = 0;
  const pending = new PendingPick();

  // ---- drawing ----
  const pixels = el("canvas");
  pixels.width = VIEW_W;
  pixels.height = VIEW_H;
  const native = pixels.getContext("2d")!,
    g = canvas.getContext("2d")!,
    scene = createScene(canvasSurface);
  let gutterX = 0,
    gutterY = 0;
  const clip = () => {
    native.save();
    native.beginPath();
    native.rect(0, 0, VIEW_W, VIEW_H);
    native.clip();
  };
  const restore = () => native.restore();
  const fit = () => {
    // The screen's own area (a border is not drawable), in device pixels.
    const ratio = window.devicePixelRatio || 1,
      scale = pixelScale(
        screen.clientWidth * ratio,
        screen.clientHeight * ratio,
      );
    canvas.width = VIEW_W * scale;
    canvas.height = VIEW_H * scale;
    const mobile = playScreen.mode() !== "off";
    const width = screen.clientWidth,
      height = screen.clientHeight;
    if (mobile && width && height) {
      const phone = fitPlayViewport(width, height, VIEW_W, VIEW_H);
      gutterX = Math.ceil(phone.x / phone.scale);
      gutterY = Math.ceil(phone.y / phone.scale);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    } else gutterX = gutterY = 0;
    pixels.width = VIEW_W + 2 * gutterX;
    pixels.height = VIEW_H + 2 * gutterY;
    canvas.style.width = `${canvas.width / ratio}px`;
    canvas.style.height = `${canvas.height / ratio}px`;
  };
  new ResizeObserver(fit).observe(screen);
  // ---- the newest folded world played forward to the clock, once per animation frame ----
  const smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawBot = memoBot(botInput);
  /** What to draw now: the forward run while heroes can be steered, otherwise the two newest frames blended. */
  const picture = (now: number): WorldView | null => {
    const timing = runtime.frameTiming(),
      state = runtime.roomState(),
      newer = timing?.newer,
      world = state?.world;
    if (
      !drawAhead ||
      !timing ||
      !newer?.world ||
      !state ||
      !world ||
      !(
        state.stage === "running" ||
        (state.stage === "between" && world.camp)
      ) ||
      newer.matchId !== state.matchId ||
      newer.round !== state.round ||
      newer.world.camp !== world.camp ||
      newer.world.step !== world.step
    )
      return drawn(timing);
    const revision = timing.revision ?? 0;
    return smoother.apply(
      forward(
        world,
        leadClock(ticksAhead(timing), newer.logTick, now),
        forwardInputs(
          state,
          runtime.self,
          runtime.heldNow,
          drawBot(`${state.matchId}:${state.round}:${world.camp}:${revision}`),
        ),
      ),
      `${state.matchId}:${state.round}:${world.camp}`,
      revision,
      world.step,
      loggedBits(state, world),
      now,
      state.seats.get(runtime.self)?.slot ?? -1,
    );
  };
  const paint = (now: number) => {
    // A room that has ended draws nothing more, so its loop ends with it.
    if (over) return;
    // A hidden page, or the phone's MENU open over the pads, reads no gamepad: it must not steer from behind them.
    gamepads.poll(
      !document.hidden && !phone.blocked() && !menu.isOpen() && !modalOpen(),
    );
    const world = stage.hidden ? null : picture(now);
    if (world) {
      if (probe) {
        const slot = runtime.roomState()?.seats.get(runtime.self)?.slot,
          mine = world.heroes.find((hero) => hero.seat === slot);
        Reflect.set(window, "__leadProbe", {
          at: performance.now(),
          x: mine?.x,
          y: mine?.y,
        });
      }
      native.setTransform(1, 0, 0, 1, gutterX, gutterY);
      native.imageSmoothingEnabled = false;
      scene.draw(
        native,
        world,
        Math.floor((now * 60) / 1000),
        model?.hud,
        gutterX || gutterY ? { gutterX, gutterY, clip, restore } : undefined,
      );
      // Resizing the canvas resets its context, smoothing included.
      g.imageSmoothingEnabled = false;
      const { scale, x, y } = fitPlayViewport(
        canvas.width,
        canvas.height,
        VIEW_W,
        VIEW_H,
      );
      g.drawImage(
        pixels,
        x - gutterX * scale,
        y - gutterY * scale,
        pixels.width * scale,
        pixels.height * scale,
      );
    }
    requestAnimationFrame(paint);
  };
  requestAnimationFrame(paint);

  const showCard = (shown: Card | null) => {
    card.hidden = !shown;
    if (!shown) return;
    card.dataset.kind = shown.kind;
    setText(cardTitle, shown.title);
    setText(cardLine, shown.line);
    setText(cardHint, shown.hint);
    setText(cardClock, String(shown.seconds));
    actions.hidden = !shown.canContinue;
    tally.hidden = !shown.rows.length;
    const rows = JSON.stringify(shown.rows);
    if (tally.dataset.rows === rows) return;
    tally.dataset.rows = rows;
    const head = el("tr");
    for (const label of TEXT.tallyHead) head.append(el("th", label));
    tally.replaceChildren(
      head,
      ...shown.rows.map((row) => {
        const line = el("tr"),
          who = el("td");
        line.style.setProperty("--c", row.color);
        who.append(el("b", row.tag), el("span", row.name));
        line.append(
          who,
          el("td", HEROES[row.hero].name),
          el("td", String(row.damage)),
          el("td", String(row.knockdowns)),
        );
        return line;
      }),
    );
  };

  function showRoomScreen(next: Model, view: View) {
    connecting.hidden = true;
    lobby.inert = false;
    main.dataset.screen = next.screen;
    main.dataset.stage = view.stage;
    main.dataset.hero = next.hero ?? "";
    main.dataset.playing = String(next.playing);
    const party = partyLabel(next.members);
    if (canvas.getAttribute("aria-label") !== party)
      canvas.setAttribute("aria-label", party);
    lobby.hidden = next.screen !== "lobby";
    stage.hidden = next.screen !== "play";
    nameEntry.form.hidden = !next.askName;
  }

  function syncControlsGuide(next: Model, view: View) {
    menu.update({
      canLobby: next.canReturn,
      display,
      touch: next.pads && viewer.touch,
      spectator: display || !next.seated,
    });
    roundControls.update({
      round: `${view.matchId}:${view.round}:${!!view.world?.camp}`,
      visible: showAxeRoundControls(view),
      display,
      touch: display || (next.pads && viewer.touch),
      spectator: !display && !next.seated,
    });
  }

  function showLobbyRoster(next: Model, view: View) {
    roster.update(
      next.members.map((member) => ({
        id: member.id,
        removableBot: next.removable.includes(member.id),
        slot: member.slot,
        name: member.name,
        color: member.color,
        status: member.status,
        avatar: member.hero ?? undefined,
      })),
    );
    addBot.hidden = !next.canAddBot;
    // A seat shows the hero the room gave it (this device's own pick until the room answers); before a seat, the one
    // this browser will join with.
    const hero =
      pending.shown(next.hero, next.canPick, view.logTick) ?? storedHero();
    picker.sync(hero);
    picker.element.disabled = next.seated && !next.canPick;
    picker.element.hidden = blurb.hidden = display;
    setText(blurb, `${HEROES[hero].name}: ${HEROES[hero].blurb}`);
    start.hidden = !next.showStart;
    start.disabled = !next.canStart;
    for (const line of [lobbyNote, note, controllerNote]) {
      setText(line, next.note);
      line.hidden = !next.note;
    }
  }

  function showSharedScreen(next: Model) {
    // The shared screen: the host's choice follows the room, and the TV shows its QR code.
    sharedTv.update(next.shared, next.canShare);
    tvInvite.hidden = !next.invite;
    controller.hidden = next.screen !== "controller";
    if (next.controller) {
      controller.style.setProperty("--c", next.controller.color);
      setText(controllerName, next.controller.title);
      const shownHero = next.controller.hero;
      setText(controllerBadge, shownHero ? HEROES[shownHero].name[0]! : "?");
      setText(controllerHero, shownHero ? HEROES[shownHero].name : "");
      controllerBadge.style.setProperty(
        "--hero",
        shownHero ? HEROES[shownHero].color : "",
      );
    }
  }

  function showGameControls(next: Model, view: View) {
    // The pads and the card go where this screen shows them: on the phone's controller, or over the game.
    placePads(next.screen === "controller");
    const cardHome = next.screen === "controller" ? controllerCenter : screen;
    if (card.parentElement !== cardHome) cardHome.append(card);
    // The picture fills a phone from the run's first stage to its end; the lobby and the results are tapped.
    playScreen.update(
      next.screen === "play" &&
        !display &&
        !next.result &&
        (view.stage === "running" || view.stage === "between"),
    );
    touch.hidden =
      !next.pads ||
      next.screen !== "play" ||
      !(view.stage === "running" || !!view.world?.camp);
  }

  function showRunStatus(next: Model, view: View) {
    showCard(next.card);
    // What holds the game: the stage flow's card, or the run's end.
    main.dataset.card = next.card?.kind ?? next.result?.kind ?? "";
    const result = next.result;
    liveResults.render(result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (slot) => SEAT_COLORS[slot % SEAT_COLORS.length]!,
          friend,
        }),
      bar: resultBar,
    });
    phase = {
      // Camp is played as a stage is, so its pads and their hints come up as it begins.
      phase: `${view.stage}:${view.round}:${!!view.world?.camp}`,
      live: view.stage === "running" || !!view.world?.camp,
      results: view.stage === "over",
    };
    layOut(false);
  }

  function render(next: Model, view: View) {
    if (over) return;
    model = next;
    tick = view.logTick;
    showRoomScreen(next, view);
    syncControlsGuide(next, view);
    showLobbyRoster(next, view);
    showSharedScreen(next);
    showGameControls(next, view);
    showRunStatus(next, view);
  }

  // ---- the runtime ----
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false,
    adopted = false;
  // Solo sets out at once; this page opens on the hero picker, so its first frames never show (see `SoloOpening`).
  const opening = solo ? new SoloOpening() : undefined;
  const resultsHistory = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => (display ? "" : viewer.me),
    now: () => performance.now(),
  });
  let forceStop = false;
  function leaveRoom() {
    letGo();
    resultsHistory.close(
      () => ({
        receipts: runtime.roomState()?.history ?? [],
        confirmedTick: runtime.confirmedFrame()?.logTick ?? -1,
      }),
      () => {
        runtime.stop();
        if (!forceStop) location.href = withFlags(endpoints.appUrl());
      },
    );
  }
  const callbacks: AxeCallbacks = {
    state(frame) {
      const confirmed = runtime.confirmedFrame();
      resultsHistory.observe(
        runtime.roomState()?.history ?? [],
        confirmed?.logTick ?? -1,
      );
      if (
        opening?.holds(frame, () =>
          runtime.command({ type: "action", action: "lobby" }),
        )
      )
        return;

      observeConfirmedPlay(
        reportPlay,
        frame,
        () => runtime.confirmedFrame(),
        (frame) => ({
          matchId: frame.matchId,
          roundActive:
            frame.stage === "running" &&
            !!frame.world &&
            !frame.world.camp &&
            !frame.world.cleared,
          roundEnded:
            !!frame.world &&
            !frame.world.camp &&
            (frame.world.cleared || frame.stage === "over"),
          active: frame.stage === "running",
          ended: frame.stage === "over",
          round: frame.round,
          playerCount: frame.seats.filter((seat) => !seat.watcher).length,
          botCount: frame.seats.filter((seat) => seat.bot).length,
          seated: frame.seats.some(
            (seat) => seat.id === viewer.me && !seat.watcher,
          ),
          mode: solo ? "solo" : frame.settings.display ? "shared" : "online",
        }),
      );
      viewer.touch = coarse.matches;
      ownSeat =
        frame.stage === "lobby"
          ? frame.seats.find((seat) => seat.id === viewer.me && !seat.watcher)
          : undefined;
      const next = present(frame, viewer);
      // The frames shown are what is heard: the cues come from them, never from the simulation. A phone that is only
      // a controller stays quiet; the shared screen plays the room's sound.
      audio.frame(frame, next.screen === "controller");
      main.dataset.audio = audio.state;
      main.dataset.cues = String(audio.heard);
      if (next.askName && remembered && !joinSent && !viewer.host) {
        joinSent = true;
        runtime.command({
          type: "join",
          name: remembered,
          avatarId: storedHero(),
        });
      }
      if (next.seated) joinSent = false;
      // Solo seats its player as the default hero: the one this browser picked last is picked for it, once.
      if (solo && !adopted && next.canPick) {
        adopted = true;
        if (next.hero !== storedHero() && runtime.pick(storedHero()))
          pending.pick(storedHero(), frame.logTick);
      }
      render(next, frame);
      runtime.flush();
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
      say("The host removed you from the room", "error");
    },
    ended() {
      say("Room ended", "error");
      over = true;
      playScreen.destroy();
      audio.stop();
      controls.close();
      menu.close();
      menu.update({ canLobby: false });
      roundControls.update({ round: "ended", visible: false });
      for (const part of [
        connecting,
        nameEntry.form,
        lobby,
        stage,
        controller,
        tvInvite,
      ])
        part.hidden = true;
      document.body.classList.remove("fa-phone");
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
  const runtime = new AxeRuntime(
    code,
    {
      display:
        session.kind === "room" &&
        session.role === "host" &&
        store.getItem(names.shared) === "1",
    },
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
    stop: () => {
      forceStop = true;
      resultsHistory.dispose();
      runtime.stop();
    },
    destroy: () => stopPlaytestInput(),
    reload: () => location.reload(),
  });

  // Keys: while this device plays a hero, a focused button does not take ours (they steer the hero, and arrows never
  // scroll); otherwise a focused button or field keeps its own keys (START and the name form work from the keyboard).
  // What counts as ours, and what lets go of them, is `HeldControls`'s. Losing focus or the page lets go of every
  // key, pad and button, the d-pad's thumb included.
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !model?.playing);
  document.addEventListener("keydown", (event) => {
    if (event.repeat) {
      if (controls.holds(event.code)) event.preventDefault();
      return;
    }
    if (
      controls.down(event, menu.isOpen() || modalOpen() || typing(event.target))
    )
      event.preventDefault();
  });
  document.addEventListener("keyup", (event) => {
    if (controls.up(event.code)) event.preventDefault();
  });
  const stopPlaytestInput = registerPlaytestInput(document, { cancel: letGo });
  window.addEventListener("blur", letGo);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) letGo();
    audio.hide(document.hidden);
  });
  runtime.start();
}

if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
