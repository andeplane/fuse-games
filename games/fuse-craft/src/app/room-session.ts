import type { OnlineSession } from "./contracts.js";
import { updateContent } from "./dom-update.js";
import type { CraftApplication } from "./app.js";

export class RoomSession {
  private readonly app: CraftApplication;

  constructor(app: CraftApplication) {
    this.app = app;
  }

  openRoom(code: string) {
    const app = this.app;
    const { dependencies, state } = app;

    if (!dependencies.online) return;
    app.matches.disposeSession();
    const created = dependencies.online.openRoom(code);
    state.online = created;
    state.session = created;
    state.panel = "inspect";
    state.placement = null;
    state.placementCell = null;
    state.autoSeated = false;
    state.unsubscribe = created.subscribe(this.onRoomChange);
    state.screen = "room";
    app.views.render();
    const link = dependencies.online.roomLink(code);
    void dependencies.online
      .qr?.(link)
      .then((url) => {
        state.roomQr = { code, url };
        if (state.screen === "room") app.views.render();
      })
      .catch(() => {});
  }

  private refreshRoom() {
    const app = this.app;
    const { root, state } = app;

    const nameOpen =
      root.querySelector<HTMLDialogElement>("[data-room-name]")?.open;
    const backgroundNodes = [
      ...(state.roomBackground?.root.querySelectorAll(
        ":scope > .fui-attract, :scope > .fui-attract-toggle",
      ) ?? []),
    ];
    backgroundNodes.forEach((node) => node.remove());
    const settingsOpen = root.querySelector<HTMLDialogElement>(
      "[data-room-settings]",
    )?.open;
    updateContent(root, app.pages.roomMarkup());
    if (state.roomBackground?.root.isConnected)
      state.roomBackground.root.append(...backgroundNodes);
    app.views.decorate();
    if (nameOpen)
      root.querySelector<HTMLDialogElement>("[data-room-name]")?.showModal();
    if (settingsOpen)
      root
        .querySelector<HTMLDialogElement>("[data-room-settings]")
        ?.showModal();
  }

  private seatViewer(
    online: OnlineSession,
    room: ReturnType<OnlineSession["room"]>,
  ) {
    const { state, dependencies } = this.app;
    // Opening or entering a room is taking a seat in it: once, for a viewer whose name is known, whichever seat is
    // free. "Sit here" moves the player from there, and a seat given up later is not retaken.
    if (!state.autoSeated && room.stage === "lobby" && !room.closed) {
      state.autoSeated = true;
      const name = (
        dependencies.online?.savedName() || state.playerName
      ).trim();
      if (name && !room.seats.some((seat) => seat.id === room.self))
        online.join(name);
    }
  }
  /** Follows the room between its lobby and the battlefield. */
  private readonly onRoomChange = () => {
    const app = this.app;
    const { state } = app;

    if (!state.online || state.disposed) return;
    const room = state.online.room();
    const playing = room.stage === "running" || room.stage === "over";
    this.seatViewer(state.online, room);
    if (state.screen === "room" && playing && !room.closed) {
      state.helpOpen = false;
      state.selectedCell =
        state.online
          .view()
          .structures.find(
            (s) =>
              s.ownerId === state.online?.localPlayerId && s.kind === "brain",
          )?.cell ?? null;
      state.screen = "game";
      app.views.render();
      return;
    }
    if (state.screen === "game" && (!playing || room.closed)) {
      app.shell.gameMenu.close();
      state.pending = null;
      state.helpOpen = false;
      state.screen = "room";
      app.views.render();
      return;
    }
    if (state.screen === "room") {
      this.refreshRoom();
      return;
    }
    if (state.screen === "game") app.hud.renderGame();
  };

  async createRoom() {
    const app = this.app;
    const { dependencies, state } = app;

    if (!dependencies.online || state.creatingRoom) return;
    state.creatingRoom = true;
    state.roomError = null;
    app.views.render();
    try {
      const { code } = await dependencies.online.createRoom();
      // Someone who left the multiplayer screen meanwhile stays where they went.
      if (state.disposed || state.screen !== "multiplayer") return;
      dependencies.online.enterRoom(code);
      this.openRoom(code);
    } catch (error) {
      state.roomError =
        error instanceof Error
          ? error.message
          : "The room could not be created.";
    } finally {
      state.creatingRoom = false;
      if (state.screen === "multiplayer") app.views.render();
    }
  }

  readonly joinRoom = () => {
    const app = this.app;
    const { state, dependencies } = app;

    const code = state.roomCode.trim().toUpperCase();
    if (!dependencies.online?.validCode(code)) {
      state.roomError = "That is not a room code: check it and try again.";
      app.views.render();
      return;
    }
    state.roomError = null;
    dependencies.online.enterRoom(code);
    this.openRoom(code);
  };
}
