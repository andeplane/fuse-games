import {
  createMainMenu,
  createQrScanButton,
  mountAttract,
  createTopBar,
} from "fuse-ui";
import { renderBoard } from "../render/board.js";
import type { CraftApplication } from "./app.js";
import type { Screen } from "./craft-state.js";

export class ScreenLifecycle {
  private readonly app: CraftApplication;
  private readonly screenMarkup: Record<Screen, () => string>;
  constructor(app: CraftApplication) {
    this.app = app;

    this.screenMarkup = {
      menu: app.pages.menuMarkup,
      setup: app.pages.setupMarkup,
      multiplayer: app.pages.multiplayerMarkup,
      guide: app.pages.guideScreenMarkup,
      room: app.pages.roomMarkup,
      game: app.pages.gameMarkup,
    };
  }

  private renderBattlefield(modalHost: ParentNode) {
    const app = this.app;

    app.hud.renderGame();
    app.shell.battlefield.start();
    this.focusModal(modalHost);
  }

  unmountBattlefield() {
    const app = this.app;
    const { state } = app;

    state.playScreen?.destroy();
    state.playScreen = state.playStage = undefined;
    app.shell.battlefield.unmount();
    app.shell.matchResults.clear();
  }

  private mountMenu() {
    const app = this.app;
    const { root, state, dependencies } = app;

    const play = root.querySelector<HTMLElement>(".menu-layout")!;
    const marker = root.ownerDocument.createComment("Shared menu");
    play.before(marker);
    const singlePlayerOptions = root.ownerDocument.createElement("div");
    singlePlayerOptions.className = "fui-single-player-options";
    const newGame = play.querySelector<HTMLElement>(
      '[data-action="new-game"]',
    )!;
    newGame.textContent = "New game";
    singlePlayerOptions.append(
      newGame,
      play.querySelector<HTMLElement>('[data-action="tutorial"]')!,
    );
    const menu = createMainMenu({
      background: async (host) =>
        (await import("./attract.js")).createAttract(host),
      title: "FUSE CRAFT",
      description: "Build your network. Keep the signal alive.",
      play,
      singlePlayerContent: [singlePlayerOptions],
      onJoinRoom: () => {
        state.roomError = null;
        state.screen = "multiplayer";
        this.render();
        root.querySelector<HTMLInputElement>("#room-code")?.focus();
      },
      onPlay: dependencies.online
        ? async () => {
            state.screen = "multiplayer";
            await app.rooms.createRoom();
          }
        : () => {
            state.screen = "setup";
            this.render();
          },
      onHowToPlay: () => {
        state.screen = "guide";
        this.render();
      },
    });
    marker.replaceWith(menu.element);
    const scenery = root.querySelector<SVGSVGElement>("#nd-attract-board");
    if (scenery)
      renderBoard(scenery, app.shell.attractScene, {
        selected: null,
        debug: false,
        reducedMotion: true,
        now: 0,
        sprites: dependencies.sprites,
        buildingSprites: dependencies.buildingSprites,
      });
  }

  private installRoomScanner() {
    const app = this.app;
    const { state, dependencies, root } = app;
    const validCode = dependencies.online?.validCode;
    if (state.screen === "multiplayer" && validCode) {
      const scan = createQrScanButton({
        valid: validCode,
        onRoom: (found) => {
          state.roomCode = found.code;
          app.rooms.joinRoom();
        },
        className: "",
        document: root.ownerDocument,
      });
      if (scan) root.querySelector(".join-row")?.after(scan);
    }
  }

  render() {
    const app = this.app;
    const { state, root } = app;

    if (state.disposed) return;
    const layout = root.querySelector<HTMLElement>(".game-layout");
    const modalHost = root.querySelector<HTMLElement>("#game-modal");
    if (state.screen === "game" && layout && modalHost) {
      layout.toggleAttribute("inert", state.pending !== null || state.helpOpen);
      modalHost.innerHTML = app.pages.modal();
      this.renderBattlefield(modalHost);
      return;
    }
    this.unmountBattlefield();
    root.className = `fui-app nd-app screen-${state.screen}`;
    state.roomBackground?.stop();
    state.roomBackground = undefined;
    root.innerHTML = this.screenMarkup[state.screen]();
    this.decorate();
    this.installRoomScanner();
    if (state.screen === "menu") {
      this.mountMenu();
    }
    if (state.screen === "game") this.renderBattlefield(root);
  }

  private showSeatFriends() {
    const { root, dependencies } = this.app;

    // ADD FRIEND on a seat's row, once the room has matched the seat to an account. The row's place for it is
    // kept across re-renders (`data-fui-preserve`), so the button is made once per account.
    for (const place of root.querySelectorAll<HTMLElement>(".seat-friend")) {
      const publicId = dependencies.friends?.publicIdOfMember(
        place.dataset.member ?? "",
      );
      if ((place.dataset.account ?? "") === (publicId ?? "")) continue;
      place.dataset.account = publicId ?? "";
      const button = publicId
        ? dependencies.friends?.friendButton(publicId)
        : undefined;
      button?.classList.add("fui-roster-friend");
      place.replaceChildren(...(button ? [button] : []));
    }
  }

  private refreshHeader() {
    const app = this.app;
    const { root, dependencies, state } = app;

    const head = root.querySelector(".nd-header");
    if (head && dependencies.social) {
      const social = dependencies.social();
      if (!head.contains(social)) head.append(social);
    }
    if (head && dependencies.portal) {
      state.portal ??= dependencies.portal();
      if (!head.contains(state.portal)) head.prepend(state.portal);
    }
    if (head) {
      if (state.screen === "game" && !head.contains(app.shell.gameMenu.element))
        head.append(app.shell.gameMenu.element);
      createTopBar({
        playerOptions: app.pages.playerOptions,
        onOpenChange: app.shell.menuInputChanged,
        element: head as HTMLElement,
        gameId: "fuse-craft",
        sound: dependencies.audio
          ? {
              enabled: () => !state.preferences.mute,
              forcedMute: dependencies.forcedMute,
              setEnabled(on) {
                if (on === state.preferences.mute) app.shell.toggleMute();
              },
            }
          : undefined,
      });
    }
  }

  /** Fuse styling and the app portal, after the page markup is replaced or reconciled. */
  decorate() {
    const { state, root } = this.app;

    const roomRoot =
      state.screen === "room"
        ? root.querySelector<HTMLElement>(".fui-room-layout")
        : null;
    if (roomRoot && state.roomBackground?.root !== roomRoot) {
      state.roomBackground?.stop();
      state.roomBackground = {
        root: roomRoot,
        stop: mountAttract(roomRoot, async (host) =>
          (await import("./attract.js")).createAttract(host),
        ),
      };
    }
    root
      .querySelectorAll<HTMLElement>(".primary")
      .forEach((button) => button.classList.add("fui-button-primary"));
    this.showSeatFriends();
    // Preserve the open portal by reattaching its element in each header.
    this.refreshHeader();
  }

  /**
   * Puts focus inside an open dialog after its markup is rebuilt, so Escape
   * and Tab reach it: the confirmation's safe choice, or the guide's open tab.
   */
  private focusModal(host: ParentNode) {
    const { state } = this.app;

    const control = state.pending
      ? host.querySelector<HTMLElement>('[data-action="cancel-confirm"]')
      : state.helpOpen
        ? (host.querySelector<HTMLElement>(
            `[role="dialog"] [data-section="${state.guideSection}"]`,
          ) ??
          host.querySelector<HTMLElement>(
            '[role="dialog"] [data-action="close-help"]',
          ))
        : null;
    control?.focus?.();
  }

  readonly openHelp = () => {
    const { root, state } = this.app;

    const active = root.ownerDocument.activeElement;
    state.helpReturn =
      active && root.contains(active) ? (active as HTMLElement) : null;
    state.helpOpen = true;
    this.render();
    root
      .querySelector<HTMLElement>('[role="dialog"] [data-action="close-help"]')
      ?.focus?.();
  };

  readonly closeHelp = () => {
    const { state, root } = this.app;

    state.helpOpen = false;
    this.render();
    // Back to where the player was, or the help button that opened it.
    const back =
      state.helpReturn?.isConnected && root.contains(state.helpReturn)
        ? state.helpReturn
        : root.querySelector<HTMLElement>('[data-action="help"]');
    state.helpReturn = null;
    back?.focus?.({ preventScroll: true });
  };
}
