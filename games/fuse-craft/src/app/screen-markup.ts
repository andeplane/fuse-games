import { roomScreenMarkup } from "./room-screen.js";
import { escapeMarkup as escape } from "./escape-markup.js";
import { setupScreenMarkup } from "./setup-screen.js";
import { createHowToPlay } from "fuse-ui";
import { ROOM_MAPS } from "../online/maps.js";
import { guideMarkup } from "./guide.js";
import type { CraftApplication } from "./app.js";
import { TEAM_COLORS } from "./command-dock.js";

/** The most networks any Versus map seats, in words for the lobby copy. */
const MAX_ROOM_SEATS = Math.max(2, ...ROOM_MAPS.map((map) => map.seats));
const MAX_ROOM_SEATS_TEXT =
  ["two", "three", "four", "five", "six", "seven", "eight"][
    MAX_ROOM_SEATS - 2
  ] ?? String(MAX_ROOM_SEATS);

export class ScreenMarkup {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  private guideContent(): string {
    const app = this.app;
    const { state, dependencies } = app;

    const quickStart =
      state.guideSection === "goal"
        ? createHowToPlay({
            ...app.shell.controlsOptions,
            touchFirst: dependencies.touch,
          })
        : undefined;
    return guideMarkup(state.guideSection, quickStart);
  }

  readonly guideScreenMarkup = (): string => {
    return `${this.header("How to play")}<main class="nd-panel guide-panel">${this.guideContent()}</main>`;
  };

  modal(): string {
    const app = this.app;
    const { state } = app;

    if (!state.pending && state.helpOpen)
      return `<div class="nd-modal-backdrop"><section class="nd-modal guide-modal" role="dialog" aria-modal="true" aria-labelledby="help-title"><div class="guide-modal-head"><h2 id="help-title">How to play</h2><button data-action="close-help" class="secondary">Back</button></div>${this.guideContent()}</section></div>`;
    if (!state.pending) return "";
    const world = app.matches.gameWorld();
    const watching =
      !!state.session && !!world && !app.matches.participant(world);
    return `<div class="nd-modal-backdrop"><section class="nd-modal" role="alertdialog" aria-modal="true" aria-labelledby="discard-title"><p class="eyebrow">Progress will be discarded</p><h2 id="discard-title">${state.pending === "reset" ? "Reset this session?" : "Return to the menu?"}</h2><p>${state.pending === "reset" ? "The same map and spawn will start from the beginning." : watching ? "This battle will be discarded." : "Your current network and research will be lost."}</p><div class="button-row"><button data-action="cancel-confirm" class="secondary">${watching ? "Keep watching" : "Keep playing"}</button><button data-action="confirm-${state.pending}" class="danger">${state.pending === "reset" ? "Reset session" : "Leave session"}</button></div></section></div>`;
  }

  /**
   * The app's bar, and under it a page's own head: Back at the top left, the title, and the page's main action at
   * the right, as on every other page. The menu, the battlefield and the room (which has the shared room's head)
   * pass no title.
   */
  private header(
    title = "",
    options: { back?: string; actions?: string } = {},
  ): string {
    const { dependencies } = this.app;

    return `<header class="nd-header"><div class="brand">FUSE <strong>CRAFT</strong></div>${dependencies.debug ? '<span class="debug-badge">DEBUG</span>' : ""}</header>${title ? `<div class="screen-heading fui-page-head"><button class="fui-back" data-action="${options.back ?? "back-menu"}" aria-label="Back">Back</button><h1 class="fui-page-title">${escape(title)}</h1>${options.actions ? `<div class="fui-page-actions">${options.actions}</div>` : ""}</div>` : ""}`;
  }

  readonly menuMarkup = (): string => {
    const { dependencies } = this.app;

    return `<div class="attract-scene" aria-hidden="true"><svg id="nd-attract-board"></svg></div><div class="attract-shade"></div>${this.header()}<main class="menu-layout fui-landing"><p class="eyebrow">GROW · CONNECT · DEFEND</p><h1 class="fui-landing-title">FUSE<br><span>CRAFT</span></h1><p class="fui-landing-tagline">Build your network.<br>Keep the signal alive.</p><nav class="fui-landing-actions" aria-label="Main menu"><button data-action="new-game" class="fui-button-primary menu-button"><span aria-hidden="true">▶</span> Single player</button>${dependencies.online ? '<button data-action="multiplayer" class="menu-button">Multiplayer</button>' : ""}<button data-action="tutorial" class="menu-button">Tutorial</button><button data-action="guide" class="menu-button">How to play</button></nav></main><footer class="menu-footer">A FUSE GAME <span>${dependencies.online ? "PLAYER VS AI · ONLINE VERSUS" : "SKIRMISH · PLAYER VS AI"}</span></footer>`;
  };

  readonly playerOptions = (): HTMLElement => {
    const { root, state, dependencies } = this.app;

    const panel = root.ownerDocument.createElement("div");
    panel.className = "settings-panel";
    panel.innerHTML = `<label class="setting-row"><span>Effects volume</span><input type="range" min="0" max="1" step="0.05" data-setting="volume" value="${state.preferences.volume}" ${dependencies.forcedMute ? "disabled" : ""}></label><label class="setting-row"><span><strong>Reduced motion</strong><small>Reduce particle animation and flashes</small></span><input type="checkbox" data-setting="reducedMotion" ${state.preferences.reducedMotion ? "checked" : ""}></label><label class="setting-row"><span><strong>Edge scrolling</strong><small>Move the camera when the mouse rests at the board's edge</small></span><input type="checkbox" data-setting="edgeScroll" ${state.preferences.edgeScroll ? "checked" : ""}></label>`;
    return panel;
  };

  readonly setupMarkup = (): string => {
    const { state, dependencies } = this.app;

    return setupScreenMarkup(
      {
        mode: state.mode,
        catalog: state.catalog,
        mapState: state.mapState,
        selectedId: state.selectedId,
        selectedSlot: state.selectedSlot,
        aiStrategy: state.aiStrategy,
        firstAiStrategy: state.firstAiStrategy,
        tutorialError: state.tutorialError,
        launchError: state.launchError,
        launching: state.launching,
        powerups: state.powerups,
        debug: dependencies.debug,
        instantConstruction: state.instantConstruction,
        instantResearch: state.instantResearch,
      },
      (actions) => this.header("New game", { actions }),
    );
  };

  readonly gameMarkup = (): string => {
    const { state } = this.app;

    const roomMap = state.online?.room().mapId;
    const title = state.online
      ? ROOM_MAPS.find((m) => m.id === roomMap)?.title
      : state.catalog?.status === "ready"
        ? state.catalog.value.find((m) => m.id === state.selectedId)?.title
        : undefined;
    return `${this.header()}<main class="game-layout" aria-label="${escape(title ?? "Neural field")} battlefield" ${state.pending ? "inert" : ""}>
      <section class="board-shell">
      <div id="nd-viewport" class="board-scroll"><svg id="nd-board" class="nd-board" tabindex="0" aria-label="Hex board. Use arrow keys to move selection."></svg><canvas id="nd-light" class="nd-light" aria-hidden="true"></canvas></div>
      <div id="dominance-banner" class="dominance-banner" role="status" hidden></div><aside id="tutorial-coach" class="tutorial-coach" aria-live="polite" hidden></aside>
      </section>
      <aside id="game-sidebar" class="game-sidebar"></aside></main><div id="game-modal">${this.modal()}</div>`;
  };

  fullscreenButton(): string {
    const { dependencies } = this.app;

    const full = dependencies.fullscreen;
    if (!full) return "";
    const on = full.active();
    return `<button data-action="fullscreen" class="secondary" aria-pressed="${on}" aria-label="${on ? "Leave full screen" : "Full screen"}" title="${on ? "Leave full screen (F)" : "Full screen (F)"}">⛶</button>`;
  }

  readonly multiplayerMarkup = (): string => {
    const { state } = this.app;

    return `${this.header("Multiplayer")}<main class="setup-layout multiplayer-layout"><section class="nd-panel"><p class="section-index">01 / NEW ROOM</p><h2>Host a Versus match</h2><p>Create a room, share its code or link, add bots if you like, and start when everyone has joined. Two to ${MAX_ROOM_SEATS_TEXT} networks depending on the map, one brain each.</p><button data-action="create-room" class="primary" ${state.creatingRoom ? "disabled" : ""}>${state.creatingRoom ? "Creating…" : "Create room"}</button></section><section class="nd-panel"><p class="section-index">02 / JOIN</p><h2>Join a friend</h2><label class="field-label" for="room-code">Room code</label><div class="join-row"><input id="room-code" data-field="room-code" autocomplete="off" spellcheck="false" maxlength="12" value="${escape(state.roomCode)}" placeholder="CODE"><button data-action="join-room" class="primary">Join</button></div>${state.roomError ? `<p class="error-card" role="alert">${escape(state.roomError)}</p>` : ""}</section></main>`;
  };

  readonly roomMarkup = (): string => {
    const { state, dependencies } = this.app;

    const room = state.online?.room();
    if (!state.online || !room) return this.multiplayerMarkup();
    return roomScreenMarkup(
      {
        room,
        roomQr: state.roomQr,
        playerName: state.playerName,
        friendsAvailable: Boolean(dependencies.friends?.open),
        colors: TEAM_COLORS,
      },
      () => this.header(),
      () => this.header("Versus room", { back: "leave-room" }),
    );
  };
}
