import type { RiderApp } from "./rider-app.js";
import { placeRoomElements } from "./room-placement.js";
import { keyboardKeyLabel } from "../client/controller-keyboard.js";
import { STANDARD_PAD } from "../client/controller-gamepad.js";
import { setIfChanged } from "./dom.js";
import { createShortcutsDialog } from "./dialogs/shortcuts.js";
import {
  type RoomScreen,
  type RoomDevice,
  type RoomScreenInput,
  roomScreen,
  screenClasses,
  endedScreen,
} from "./room-screen.js";

const SEATING_GRACE_MS = 8000;
export class RiderLayout {
  private readonly riderApp: RiderApp;

  readonly mac;
  readonly shortcutsDialog;
  // Move the existing actions, keeping their handlers and mobile/lobby destinations intact.
  private readonly desktopQuery;
  // Every class the room screen implies is set here, from the derived screen, and nothing reads one back.
  screen: RoomScreen;

  private shownKind: RoomScreen["kind"] | undefined;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
    this.mac = /Mac|iPhone|iPad/.test(
      navigator.platform || navigator.userAgent,
    );
    this.shortcutsDialog = createShortcutsDialog(riderApp.lobby.dialogs, {
      mac: this.mac,
      solo: riderApp.page.solo,
      canConfigure: () => riderApp.session.manages || riderApp.page.solo,
      driving: riderApp.page.localPlayers?.map((player) => ({
        title: player.name,
        entries: player.keys
          ? [
              [keyboardKeyLabel(player.keys.left), "Steer left"],
              [keyboardKeyLabel(player.keys.right), "Steer right"],
              [
                keyboardKeyLabel(player.keys.bomb),
                "Hold to charge, release to fire",
              ],
            ]
          : [
              [
                player.pad.mapping === STANDARD_PAD
                  ? "D-pad / left stick"
                  : "Configured left / right",
                "Steer",
              ],
              [
                player.pad.mapping === STANDARD_PAD
                  ? "Bottom face button"
                  : "Configured fire button",
                "Hold to charge, release to fire",
              ],
            ],
      })),
    });

    riderApp.lobby.help.onclick = () => this.shortcutsDialog.open();
    this.desktopQuery = matchMedia(
      "(min-width: 1000px) and (hover: hover) and (pointer: fine), " +
        "(min-width: 800px) and (orientation: landscape) and (max-height: 550px) and (hover: hover) and (pointer: fine)",
    );
    // The standings column starts under the game bar, whose height changes as its buttons wrap or hide; measured on change, never per snapshot.
    new ResizeObserver(() =>
      riderApp.page.app.style.setProperty(
        "--standings-top",
        `${riderApp.entry.header.offsetTop + riderApp.entry.header.offsetHeight}px`,
      ),
    ).observe(riderApp.entry.header);
    this.screen = roomScreen(this.screenInput());

    window.addEventListener("resize", this.resizeScreen);

    window.visualViewport?.addEventListener("resize", this.resizeScreen);

    this.desktopQuery.addEventListener("change", this.resizeScreen);
  }

  private readonly placeElements = (screen: RoomScreen) =>
    placeRoomElements(screen, this.riderApp.page.role, {
      app: this.riderApp.page.app,
      header: this.riderApp.entry.header,
      scoreboard: this.riderApp.lobby.scoreboard,
      headerContext: this.riderApp.menu.headerContext,
      footer: this.riderApp.lobby.footer,
      topMenu: this.riderApp.menu.topMenu,
      accountButton: this.riderApp.menu.roomAccount.button,
      roster: this.riderApp.lobby.roster,
      sharedLobby: this.riderApp.lobby.sharedLobby,
      primaryPlay: this.riderApp.lobby.primaryPlay,
      readyButton: this.riderApp.lobby.readyButton,
      start: this.riderApp.lobby.start,
      controllerRematch: this.riderApp.lobby.controllerRematch,
      hostControls: this.riderApp.lobby.hostControls,
      joinPanel: this.riderApp.entry.joinPanel,
      joinForm: this.riderApp.entry.joinForm,
      lobbyFooter: this.riderApp.lobby.lobbyFooter,
      addAI: this.riderApp.lobby.addAI,
      settingsButton: this.riderApp.lobby.settingsButton,
      status: this.riderApp.entry.status,
      statusAction: this.riderApp.entry.statusAction,
      notice: this.riderApp.arena.notice,
    });

  private readonly device = (): RoomDevice => ({
    touch:
      navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches,
    width: innerWidth,
    height: innerHeight,
    desktopPointer: this.desktopQuery.matches,
  });

  readonly screenInput = (): RoomScreenInput => ({
    role: this.riderApp.page.role,
    booted: this.riderApp.entry.booted,
    joined: this.riderApp.session.joined,
    watching: this.riderApp.session.watching,
    // An arrival on its way to a seat, not a device waiting at the door: the same condition the auto-join fires on,
    // so the join card comes up only for one the room will not seat.
    seating:
      this.riderApp.session.seatsItself &&
      !this.riderApp.entry.everInRoom &&
      !this.riderApp.page.displayOnly &&
      !this.riderApp.entry.kickedFromRoom &&
      !this.riderApp.session.roomEnded &&
      (this.riderApp.entry.seatingSince === 0 ||
        performance.now() - this.riderApp.entry.seatingSince <
          SEATING_GRACE_MS),
    phase: this.riderApp.session.snapshot?.phase ?? "lobby",
    recapReady: this.riderApp.session.recapIsReady,
    shared: this.riderApp.session.settings.mode === "shared",
    device: this.device(),
  });

  readonly showScreen = (next: RoomScreen, resized = false) => {
    this.screen = next;
    for (const [name, on] of Object.entries(screenClasses(next)))
      this.riderApp.page.app.classList.toggle(name, on);
    // Nothing reads it back; it names the screen for a person in the inspector, so it is written only when it changes.
    if (next.kind !== this.shownKind)
      this.riderApp.page.app.dataset.screen = this.shownKind = next.kind;
    setIfChanged(this.riderApp.arena.canvas, "hidden", next.arenaHidden);
    setIfChanged(this.riderApp.lobby.sharedLobby, "hidden", !next.lobbyCard);
    setIfChanged(this.riderApp.lobby.roster, "hidden", next.lobbyCard);
    // VISUAL STYLE only changes the arena, which a shared-TV controller never draws, lobby included.
    setIfChanged(
      this.riderApp.arena.preferences.style,
      "hidden",
      next.arenaController,
    );
    setIfChanged(
      this.riderApp.lobby.controllerLayoutSetting,
      "hidden",
      !next.arenaController && !next.mobile.active && !next.mobile.lobby,
    );
    this.riderApp.input.mobileLayout.update(
      next.mobile,
      this.riderApp.session.snapshot?.phase ?? "lobby",
      next.kind !== "ended" && this.riderApp.session.recapIsReady,
      resized,
      next.controllerOnly,
    );
    this.riderApp.lobby.roundControls.update({
      state: this.riderApp.session.snapshot,
      scope: this.riderApp.arena.renderScope,
      joined: this.riderApp.session.joined && !this.riderApp.page.localPlayers,
      displayOnly: this.riderApp.page.displayOnly,
      ended: next.kind === "ended",
      touch: next.mobile.active || next.arenaController,
      spectator: this.riderApp.session.watching,
    });

    this.placeElements(next);
  };
  // A rotation or a resize changes the screen now, not at the next frame; after the room closed only the desktop bar follows it.
  private readonly resizeScreen = () =>
    this.showScreen(
      this.riderApp.session.roomEnded
        ? endedScreen(this.screen, this.device())
        : roomScreen(this.screenInput()),
      true,
    );
}
