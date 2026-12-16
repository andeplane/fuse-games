import type { RiderApp } from "./rider-app.js";
import { legendSrc } from "../client/legend-src.js";
import { keyboardKeyLabel } from "../client/controller-keyboard.js";
import { createAvatarPortrait } from "../client/avatar-heads.js";
import { setIfChanged, setAttributeIfChanged, node } from "./dom.js";
import { type RoomView } from "./room-presenter.js";
import type { RoomFrame, RoomPlayer } from "./rider-types.js";

export class RiderActions {
  private readonly riderApp: RiderApp;

  constructor(riderApp: RiderApp) {
    this.riderApp = riderApp;
  }

  updateFire(view: RoomView) {
    setIfChanged(this.riderApp.arena.powerStatus, "hidden", view.power.hidden);
    setIfChanged(
      this.riderApp.arena.powerStatus,
      "textContent",
      view.power.text,
    );
    this.riderApp.lobby.fireButton.classList.toggle(
      "gun-armed",
      view.fire.gunReady,
    );
    this.riderApp.arena.hudFire.classList.toggle(
      "gun-armed",
      view.fire.gunReady,
    );
    const localBombKey = this.riderApp.page.localPlayers?.[0]?.keys?.bomb;
    setIfChanged(
      this.riderApp.lobby.fireButton,
      "title",
      this.riderApp.page.localPlayers
        ? view.fire.title.replace(
            / \(Space\)$/,
            localBombKey ? ` (${keyboardKeyLabel(localBombKey)})` : "",
          )
        : view.fire.title,
    );
    const weapon = view.fire.weapon;
    const artwork = legendSrc(
      this.riderApp.arena.theme.id,
      weapon === "bomb" ? "bomb" : `pickup-${weapon}`,
    );
    if (artwork !== this.riderApp.lobby.fireArtwork) {
      this.riderApp.lobby.fireArtwork = artwork;
      this.riderApp.lobby.fireButton.style.setProperty(
        "--bomb-art",
        `url("${artwork}")`,
      );
      this.riderApp.lobby.fireButton.dataset.weapon = weapon.toUpperCase();
    }
    setAttributeIfChanged(
      this.riderApp.lobby.fireButton,
      "aria-label",
      `${this.riderApp.lobby.fireButton.dataset.weapon}: ${view.fire.label ?? "Hold to fire"}`,
    );
    if (view.playerColor)
      this.riderApp.page.app.style.setProperty(
        "--player-color",
        view.playerColor,
      );
    if (view.fire.label !== undefined)
      setIfChanged(
        this.riderApp.lobby.fireLabel,
        "textContent",
        view.fire.label,
      );
    setIfChanged(this.riderApp.arena.notice, "textContent", view.notice);
  }

  private showReadiness(state: RoomFrame, view: RoomView) {
    const waitingRiders = state.players.filter(
      (p) => p.connected && !p.id.startsWith("bot:"),
    );
    // The count, or why counting is beside the point: a room a rider short cannot race again whatever it votes, so
    // the line that would say "1/1 ready" says what is actually needed instead, and BACK TO LOBBY is what is left.
    const readyText =
      view.actions.rematchBlocked ??
      `${waitingRiders.filter((p) => this.riderApp.session.readyPlayers.includes(p.id)).length}/${waitingRiders.length} ready`;
    const recapOpen = this.riderApp.lobby.dialogs.current() === "recap";
    // The crown can move while the results are up: BACK TO LOBBY follows whoever holds it without reopening the
    // card. READY is not its to hold — every rider votes for itself.
    this.riderApp.menu.recapDialog.update({
      ready: {
        text: readyText,
        hidden:
          this.riderApp.page.solo ||
          !recapOpen ||
          !this.riderApp.session.recapIsReady,
      },
      rematch: {
        label: this.riderApp.page.solo ? "REMATCH" : view.actions.ready.label,
        pressed: view.actions.ready.pressed,
        hidden:
          !recapOpen ||
          (this.riderApp.page.solo
            ? !this.riderApp.session.isHost
            : view.actions.ready.hidden),
      },
      lobbyHidden: !this.riderApp.session.manages,
    });
    setIfChanged(
      this.riderApp.lobby.controllerReadyCount,
      "textContent",
      readyText,
    );
  }

  updateActions(state: RoomFrame, view: RoomView) {
    setIfChanged(
      this.riderApp.lobby.addAI,
      "disabled",
      view.actions.addAIDisabled,
    );
    if (this.riderApp.lobby.startLabel !== view.actions.start.label)
      this.riderApp.lobby.start.textContent = this.riderApp.lobby.startLabel =
        view.actions.start.label;
    setIfChanged(
      this.riderApp.lobby.start,
      "disabled",
      view.actions.start.disabled,
    );
    this.showReadiness(state, view);
    setIfChanged(this.riderApp.lobby.start, "hidden", !this.riderApp.page.solo);
    setIfChanged(
      this.riderApp.lobby.readyButton,
      "hidden",
      !!this.riderApp.page.party || view.actions.ready.hidden,
    );
    setIfChanged(
      this.riderApp.lobby.readyButton,
      "textContent",
      view.actions.ready.label,
    );
    setAttributeIfChanged(
      this.riderApp.lobby.readyButton,
      "aria-pressed",
      String(view.actions.ready.pressed),
    );
    setIfChanged(
      this.riderApp.lobby.settingsButton,
      "hidden",
      !this.riderApp.session.manages,
    );
    setIfChanged(
      this.riderApp.lobby.addAI,
      "hidden",
      !this.riderApp.session.manages,
    );
    setIfChanged(
      this.riderApp.lobby.hostControls,
      "hidden",
      view.actions.hidden,
    );
    setIfChanged(
      this.riderApp.lobby.primaryPlay,
      "hidden",
      view.actions.hidden,
    );
    setIfChanged(
      this.riderApp.lobby.reset,
      "disabled",
      view.actions.reset.disabled,
    );
    setIfChanged(
      this.riderApp.lobby.reset,
      "hidden",
      !this.riderApp.session.manages || view.actions.reset.hidden,
    );
    setIfChanged(
      this.riderApp.menu.lobbyExit,
      "hidden",
      !this.riderApp.session.manages ||
        view.actions.reset.hidden ||
        view.actions.reset.disabled,
    );
    // The invite is the creator's: it carries the room code its device owns.
    setIfChanged(
      this.riderApp.lobby.share,
      "hidden",
      !!this.riderApp.page.party ||
        !this.riderApp.session.isHost ||
        this.riderApp.entry.replacedHost ||
        view.actions.shareHidden,
    );
  }

  updateVoiceRoster(state: RoomFrame) {
    this.riderApp.menu.voice?.setRoster(
      this.riderApp.session.id,
      state.players,
    );
    for (const [playerId, row] of this.riderApp.lobby.rosterEntries)
      if (this.riderApp.menu.voice)
        setIfChanged(
          row.entry.dataset,
          "voice",
          this.riderApp.menu.voice.indicator(playerId),
        );
    for (const [playerId, entry] of this.riderApp.lobby.lobbyRoster.entries())
      if (this.riderApp.menu.voice)
        setIfChanged(
          entry.dataset,
          "voice",
          this.riderApp.menu.voice.indicator(playerId),
        );
  }

  announceRound(state: RoomFrame, view: RoomView) {
    setIfChanged(this.riderApp.entry.roundChip, "textContent", view.roundClock);
    setIfChanged(this.riderApp.entry.roundChip, "hidden", view.roundChipHidden);
    this.riderApp.arena.showAnnouncement(state, {
      id: this.riderApp.session.id,
      touchInput: this.riderApp.arena.touchInput,
      manages: this.riderApp.session.manages,
      visible:
        view.announcerVisible && !this.riderApp.layout.screen.controllerOnly,
    });
    if (!this.riderApp.page.solo) {
      setIfChanged(
        this.riderApp.arena.announceAction,
        "hidden",
        !!this.riderApp.page.party ||
          view.actions.ready.hidden ||
          state.phase !== "matchOver",
      );
      setIfChanged(
        this.riderApp.arena.announceAction,
        "textContent",
        view.actions.ready.label,
      );
    }
  }

  updatePhoneHud(player: RoomPlayer | undefined, view: RoomView) {
    // Phone HUD: who you are, what the fire button would do, match points and the clock. The thirds themselves stay transparent.
    setIfChanged(this.riderApp.arena.hud, "hidden", view.hudHidden);
    if (player)
      setIfChanged(
        this.riderApp.lobby.arcadeIdentity,
        "textContent",
        player.name,
      );
    if (player && view.hud) {
      if (this.riderApp.arena.hudAvatar !== player.avatarId) {
        this.riderApp.arena.hudWho.replaceChildren(
          createAvatarPortrait(player.avatarId),
          node("b", "YOU"),
        );
        this.riderApp.arena.hudAvatar = player.avatarId;
      }
      setIfChanged(this.riderApp.arena.hudFire, "textContent", view.hud.fire);
      setIfChanged(this.riderApp.arena.hudWins, "textContent", view.hud.wins);
      setIfChanged(this.riderApp.arena.hudRound, "textContent", view.hud.clock);
    }
  }
}
