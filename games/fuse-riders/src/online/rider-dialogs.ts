import { setupMenu, setupRoomSettings } from "./rider-room-menu.js";
import { setupRiderProfile } from "./rider-profile.js";
import type { RiderApp } from "./rider-app.js";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { appUrl } from "./endpoints.js";
import { displayQuery } from "./landing-route.js";
import { createRoomLayout } from "fuse-ui";
import { MAX_RIDERS } from "./room-presenter.js";
function powerupShortcut(
  event: KeyboardEvent,
  { mac }: Pick<RiderApp["layout"], "mac">,
) {
  return !(
    event.code !== "KeyP" ||
    event.repeat ||
    event.altKey ||
    event.shiftKey ||
    (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)
  );
}
export class RiderDialogs {
  private readonly menuDialog;
  private readonly roomSettingsDialog;
  private readonly openSettings;
  // Every dialog now exists: they take the place the one shared dialog had, right after the phone HUD.
  readonly dialogElements;

  constructor(riderApp: RiderApp) {
    this.menuDialog = setupMenu(riderApp);
    riderApp.entry.menu.onclick = this.menuDialog.open;
    const { avatarDialog, colorDialog, nameDialog } =
      setupRiderProfile(riderApp);
    // The lobby card already carries the QR and the copyable link, so this opens the shared-screen display directly instead of a dialog that repeats them.
    riderApp.lobby.share.title = "Open this room on a shared screen";

    riderApp.lobby.share.onclick = () => {
      window.open(
        appUrl(displayQuery(riderApp.page.code)),
        "_blank",
        "noopener",
      );
    };
    this.roomSettingsDialog = setupRoomSettings(riderApp);
    this.openSettings = this.roomSettingsDialog.open;
    this.dialogElements = [
      riderApp.layout.shortcutsDialog.element,
      ...(riderApp.menu.voiceDialog ? [riderApp.menu.voiceDialog.element] : []),
      this.menuDialog.element,
      avatarDialog.element,
      colorDialog.element,
      nameDialog.element,
      this.roomSettingsDialog.element,
      riderApp.menu.recapDialog.element,
    ];

    riderApp.arena.hud.after(...this.dialogElements);

    riderApp.lobby.settingsButton.onclick = () => this.openSettings();
    // The shared room labels the trigger once, even when the host controls borrow it during play.
    createRoomLayout({
      autoSeat: !riderApp.page.party,
      // Seated already: any open seat is a move. The head goes along, and the colour is asked for again (`movedColor`).
      ownSlot: () => riderApp.session.ownSeat?.slot,
      onMove: (slot) => {
        if (!riderApp.session.ownSeat) return;
        const { name, colorIndex } = riderApp.session.ownSeat;
        if (riderApp.network.runtime.command({ type: "join", name, slot }))
          riderApp.session.movedColor ??= {
            from: riderApp.session.ownSeat.slot,
            colorIndex,
          };
      },
      primaryAction: riderApp.lobby.primaryPlay,
      background: async (host) =>
        (await import("./menu-attract.js")).createAttract(host),
      element: riderApp.lobby.sharedLobby,
      invite: riderApp.lobby.qrCard,
      roster: riderApp.lobby.lobbyRoster,
      capacity: MAX_RIDERS,
      join: riderApp.entry.joinForm.element,
      addAI: riderApp.lobby.addAI,
      settingsTrigger: riderApp.lobby.settingsButton,
      onSettings: () => this.openSettings(),
      actions: [riderApp.lobby.lobbyFooter],
      // Back, the heading, Settings and READY across the room's top, as in every game's room.
      actionsInHeader: true,
      heading: riderApp.page.solo ? "Solo game" : "Room",
      // A solo run is a room on one device: one column, no invitation.
      compact: riderApp.page.solo,
      // The connection's state is the line at the room's foot; `placeElements` lends it to the game bar in a match.
      status: riderApp.entry.status,
      // ADD FRIEND on each rider's row and INVITE FRIENDS under Copy link are the shared room's.
      friends: riderApp.menu.roomFriends,
    });
    // The layout seats each rider's row in a slot and hides the roster they came from, so the watching list
    // cannot stay nested in it: it goes under the slots, where it is still read after the seats.
    riderApp.lobby.sharedLobby
      .querySelector(".fui-room-open-slots")!
      .after(riderApp.lobby.lobbyWatchers);

    riderApp.lobby.sharedLobby
      .querySelector(".fui-room-join")!
      .append(riderApp.lobby.addAI);

    riderApp.lobby.addAI.textContent = "Add AI";
    // Ctrl+P (⌘P on a Mac) goes to the power-ups page instead of the browser's print dialog (#168). The key is only taken when it will act:
    // a joiner, a display or an ended room keeps the browser's print dialog, and an open dialog keeps its own chrome.
    window.addEventListener("keydown", (event) => {
      if (!powerupShortcut(event, riderApp.layout)) return;
      if (
        document.activeElement?.closest(
          'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
        )
      )
        return;
      if (
        playtestInputBlocked(document) ||
        riderApp.input.roomDialogOpen() ||
        riderApp.session.roomEnded ||
        !(riderApp.session.manages || riderApp.page.solo)
      )
        return;
      event.preventDefault();
      this.openSettings("powerups");
    });
  }
}
