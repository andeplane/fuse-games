import type { RiderApp } from "./rider-app.js";
import { VoiceChat } from "./voice-chat.js";
import { appUrl } from "./endpoints.js";
import { GAME_ID } from "../shared/game-id.js";
import { createTopBar, openTopBarRadio } from "fuse-ui";
import { renderMatchRecap } from "./match-recap-view.js";
import { node } from "./dom.js";
import { roomQuery } from "./landing-route.js";
import { createRecapDialog } from "./dialogs/recap.js";
import { createVoiceDialog } from "./dialogs/voice.js";
import { endedScreen } from "./room-screen.js";
import { track } from "./analytics.js";
import {
  createPlayerFriendsPanel,
  createPlayerAccountPanel,
  setRadioToggle,
} from "./rider-services.js";

export class RiderMenu {
  private readonly riderApp: RiderApp;
  // Friends: JOIN from inside a room is a navigation, since this document is this room's.
  readonly roomFriends;
  readonly roomAccount;
  readonly voice;
  readonly topMenu;
  // The ways out of a race, as in every game: the shared top bar lifts these to the first rows of its ☰ menu (and
  // opens it on Escape). Back to lobby is the host's BACK TO LOBBY; Main menu asks first, as EXIT / ROOM does.
  readonly lobbyExit;
  private readonly homeExit;
  readonly headerContext;
  readonly topBarDialog;
  readonly voiceDialog;
  readonly recapDialog;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
    this.roomFriends = createPlayerFriendsPanel((target) => {
      location.href = appUrl(roomQuery(target));
    });

    this.roomFriends.banner.classList.add("friends-invite-banner");
    this.roomAccount = createPlayerAccountPanel(this.roomFriends.friendButton);

    this.roomAccount.button.classList.add("player-account");

    riderApp.page.app.append(
      this.roomAccount.dialog,
      this.roomFriends.dialog,
      this.roomFriends.banner,
    );

    riderApp.page.app.tabIndex = -1;
    this.voice =
      riderApp.page.party || riderApp.page.solo ? undefined : new VoiceChat();
    this.topMenu = node("nav", "", "game-top-menu");

    this.topMenu.setAttribute("aria-label", "Player menu");

    this.topMenu.append(
      this.roomAccount.matchesButton,
      this.roomAccount.leaderboardButton,
      this.roomFriends.button,
      this.roomAccount.button,
    );

    riderApp.entry.header.append(this.topMenu);
    // One ☰ instead of two wrapped rows of buttons where the viewport is too short to spare them; top-menu.css decides
    // where that is, and the sheet it opens floats over the page so the lobby keeps its height either way.
    this.topMenu.append(
      riderApp.entry.results,
      riderApp.entry.menu,
      riderApp.lobby.help,
    );

    riderApp.entry.menu.hidden = !!riderApp.page.party;
    this.lobbyExit = node(
      "button",
      "BACK TO LOBBY",
      "fui-game-menu-exit fui-game-menu-lobby",
    );
    this.homeExit = node(
      "button",
      "MAIN MENU",
      "fui-game-menu-exit fui-game-menu-leave",
    );

    for (const exit of [this.lobbyExit, this.homeExit]) {
      exit.type = "button";
      exit.dataset.fuiMenuDismiss = "";
    }

    this.lobbyExit.hidden = true;

    this.lobbyExit.onclick = () => riderApp.lobby.reset.click();

    this.homeExit.onclick = riderApp.entry.goHome;

    if (!riderApp.page.party)
      this.topMenu.prepend(this.lobbyExit, this.homeExit);

    this.setupTopBar(riderApp);
    this.headerContext = riderApp.entry.header.querySelector<HTMLElement>(
      ".fui-top-bar-context",
    )!;
    this.topBarDialog =
      riderApp.entry.header.querySelector<HTMLDialogElement>(
        ".fui-top-bar-menu",
      )!;

    for (const extra of [
      this.roomAccount.matchesButton,
      this.roomAccount.leaderboardButton,
      riderApp.entry.results,
    ])
      extra.classList.add("controller-menu-extra");

    window.addEventListener("focus", this.refreshAccount);

    document.addEventListener("visibilitychange", this.refreshAccount);

    window.addEventListener(
      "pagehide",
      () => {
        this.roomAccount.dispose();
        window.removeEventListener("focus", this.refreshAccount);
        document.removeEventListener("visibilitychange", this.refreshAccount);
      },
      { once: true },
    );

    setRadioToggle(() => openTopBarRadio(riderApp.entry.header));

    riderApp.arena.preferences.element.append(
      riderApp.lobby.controllerLayoutSetting,
    );
    this.voiceDialog = this.setupVoice(riderApp, this.voice);
    this.recapDialog = createRecapDialog(riderApp.lobby.dialogs, {
      rematch: () => {
        if (riderApp.page.solo) riderApp.lobby.start.click();
        else riderApp.lobby.readyButton.click();
      },
      backToLobby: () => riderApp.lobby.reset.click(),
    });

    riderApp.entry.results.onclick = () => {
      track("Recap Reopened");
      this.openRecap();
    };
  }

  private readonly refreshAccount = () => {
    if (!document.hidden) this.roomAccount.refresh();
  };

  readonly openRecap = () => {
    if (!this.riderApp.session.snapshot) return;
    this.recapDialog.open(
      renderMatchRecap(
        this.riderApp.session.snapshot.matchStats,
        this.riderApp.session.snapshot.moments,
        {
          playerId: this.riderApp.session.id,
          friendButton: (playerId) => {
            const publicId = this.roomFriends.publicIdOfMember(playerId);
            return publicId && playerId !== this.riderApp.session.id
              ? this.roomFriends.friendButton(publicId)
              : undefined;
          },
          canWatch: (key) =>
            !this.riderApp.layout.screen.arenaHidden &&
            !!this.riderApp.arena.replay.recorder.clip(key),
          watch: (key) => {
            const clip = this.riderApp.arena.replay.recorder.clip(key);
            if (!clip) return;
            this.riderApp.arena.audio.unlock();
            this.riderApp.arena.reopenRecap = true;
            this.riderApp.lobby.dialogs.close("recap");
            this.riderApp.arena.replay.play(clip, performance.now());
          },
        },
      ),
      {
        hasStats: this.riderApp.session.snapshot.matchStats.length > 0,
        rematchHidden: this.riderApp.page.solo
          ? !this.riderApp.session.manages
          : !this.riderApp.session.joined || this.riderApp.page.displayOnly,
        lobbyHidden: !this.riderApp.session.manages,
      },
    );
  };

  stopRoomReplay() {
    this.riderApp.arena.replay.cancel();
    this.riderApp.arena.replayOverlay.stop(this.riderApp.arena.canvas);
    this.riderApp.page.app.classList.remove("replaying");
    this.riderApp.arena.replayKey = "";
    this.riderApp.arena.reopenRecap = false;
  }

  showEndedCard() {
    this.riderApp.arena.announcer.hidden = true;
    this.riderApp.arena.hud.hidden = true;
    this.riderApp.page.app.classList.remove("announcing");
    this.riderApp.input.clearControls();
    this.riderApp.lobby.controls.hidden = true;
    this.riderApp.entry.joinPanel.hidden = true;
    this.riderApp.lobby.hostControls.hidden = true;
    if (this.riderApp.arena.canvas.isConnected)
      this.riderApp.arena.canvas.after(this.riderApp.entry.overCard);
    else this.riderApp.page.app.append(this.riderApp.entry.overCard);
    this.riderApp.layout.showScreen(endedScreen(this.riderApp.layout.screen));
  }

  private setupTopBar(riderApp: RiderApp) {
    createTopBar({
      music: false,
      element: riderApp.entry.header,
      brand: riderApp.entry.title,
      account: this.roomAccount.button,
      gameId: GAME_ID,
      sound: riderApp.arena.audio.master,
      radioControls: riderApp.arena.audio.controls,
      onOpenChange(open) {
        if (open) riderApp.input.clearControls();
        else if (
          (riderApp.layout.screen.kind === "arena" ||
            riderApp.layout.screen.kind === "controller") &&
          riderApp.entry.header.contains(document.activeElement) &&
          !document.querySelector("dialog[open]")
        )
          riderApp.page.app.focus({ preventScroll: true });
      },
      playerOptions: () => {
        if (this.voice)
          riderApp.arena.preferences.element.append(this.voice.controls);
        return riderApp.arena.preferences.refresh();
      },
    });
  }

  private setupVoice(riderApp: RiderApp, voice: VoiceChat | undefined) {
    const voiceDialog = voice
      ? createVoiceDialog(riderApp.lobby.dialogs, voice.controls)
      : undefined;

    if (voice && voiceDialog) {
      this.topMenu.prepend(voice.button);
      voice.button.onclick = voiceDialog.open;
      voice.setChanged(() => {
        for (const [playerId, row] of riderApp.lobby.rosterEntries)
          row.entry.dataset.voice = voice.indicator(playerId);
        for (const [playerId, entry] of riderApp.lobby.lobbyRoster.entries())
          entry.dataset.voice = voice.indicator(playerId);
      });
    }
    return voiceDialog;
  }
}
