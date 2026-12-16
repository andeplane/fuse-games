import type { BombersCallbacks } from "../online/runtime.js";
import { css, playerColor } from "../render/palette.js";
import { controllerPadLayout } from "./input/touch.js";
import type { Model, Trouble } from "./presenter.js";
import { resultBar, resultReport } from "./result-report.js";
import { social } from "./room-environment.js";
import type { RoomSession } from "./room-session.js";
import type { RoomShell } from "./room-shell.js";
import type { createRoomScene } from "./room-scene.js";

export class RoomView {
  constructor(
    private readonly room: RoomSession,
    private readonly shell: RoomShell,
    private readonly scene: ReturnType<typeof createRoomScene>,
  ) {}
  model: Model | undefined;
  frame: Parameters<BombersCallbacks["state"]>[0] | undefined;
  shown = "";
  heard: { text: string; kind: Trouble } = { text: "", kind: "" };
  shownPads = "";

  onMenuChange(open: boolean) {
    if (open) this.room.runtime().input(0);
    this.shownPads = "";
    if (this.model) this.render(this.model);
    if (!open && this.model?.flying) {
      // Phone controllers have no visible canvas; both surfaces keep gameplay keys off MENU.
      const play = this.model.controller
        ? this.shell.pad
        : this.room.game.canvas;
      play.tabIndex = -1;
      play.focus({ preventScroll: true });
    }
  }

  showStatus() {
    const { status, live } = this.shell;
    const urgent =
      this.heard.kind === "retry" ||
      (this.heard.kind === "display" &&
        !!this.model &&
        this.model.screen !== "lobby");
    status.show(this.heard.text, urgent ? "error" : "info");
    live.show(this.heard.text, urgent ? "error" : "info");
  }

  private updateMenu(next: Model) {
    const { party, touch, display } = this.room;
    const { menu, roundControls } = this.shell;
    menu.update({
      canLobby: !party && next.host && next.screen !== "lobby",
      canLeave: !party,
      touch,
      display,
      spectator: display || next.follow === undefined,
    });
    roundControls.update({
      round: this.shown,
      visible:
        !menu.isOpen() &&
        !!this.frame &&
        this.frame.stage === "running" &&
        this.frame.startAt > this.frame.logTick,
      touch,
      display,
      spectator: display || next.follow === undefined,
    });
  }

  private showScreen(next: Model) {
    const { party, display } = this.room;
    const { card, root, overlay, playScreen, nameEntry, lobby, pad, phone } =
      this.shell;
    const { controller } = next;
    card.hidden = true;
    root.dataset.screen = overlay.dataset.screen = next.screen;
    root.classList.toggle("fb-match", next.screen !== "lobby" && !controller);
    // From the countdown to the last round's tally; the lobby and the results are tapped.
    playScreen.update(
      !display &&
        !controller &&
        !next.result &&
        (next.screen === "countdown" ||
          next.screen === "playing" ||
          next.screen === "between"),
    );
    nameEntry.form.hidden = !!party || !next.askName;
    lobby.hidden = next.screen !== "lobby";
    overlay.hidden = next.screen === "lobby" || !!controller;
    pad.hidden = !controller;
    document.body.classList.toggle("fb-controller", !!controller);
    phone.update(controller);
  }

  private showResults(next: Model) {
    const { party } = this.room;
    const { liveResults, overlay } = this.shell;
    const { controller } = next;
    const result = controller || party ? null : next.result;
    // Keep a held Space on play input when the results open.
    liveResults.render(result, {
      friends: social.friends,
      report: (result, friend) =>
        resultReport(result, {
          color: (slot) => css(playerColor(slot)),
          friend,
        }),
      bar: resultBar,
    });
    if (overlay.dataset.html !== next.overlay)
      overlay.innerHTML = overlay.dataset.html = next.overlay;
  }

  private updatePads(next: Model) {
    const { input } = this.room;
    const { menu } = this.shell;
    const { controller } = next;
    const color = next.looks[next.follow ?? -1]?.color;
    const label = controller?.state === "ghost" ? "BOMB" : "FIRE";
    // Laying the pads out reads the page's size: only when they changed (a resize redraws them by itself).
    const padsKey = JSON.stringify([next.flying, label, color, !!controller]);
    if (padsKey !== this.shownPads) {
      this.shownPads = padsKey;
      input.setTouchPads(
        next.flying && !menu.isOpen()
          ? [{ label, color: css(color ?? 0) }]
          : [],
        controller ? controllerPadLayout : undefined,
      );
    }
  }

  private showCupWait(lobby: boolean) {
    const { input } = this.room;
    const {
      root,
      overlay,
      pad,
      playScreen,
      roundControls,
      cardTitle,
      cardText,
      card,
    } = this.shell;
    root.dataset.screen = "card";
    root.classList.remove("fb-match");
    overlay.hidden = pad.hidden = true;
    playScreen.update(false);
    roundControls.update({ round: this.shown, visible: false });
    if (this.shownPads) input.setTouchPads([]);
    this.shownPads = "";
    cardTitle.textContent = "FUSE BOMBERS";
    cardText.textContent = lobby ? "Joining the Cup…" : "Confirming the round…";
    card.hidden = false;
  }

  private updateMusic(next: Model) {
    const { audio } = this.room;
    const { root } = this.shell;
    // The lobby's music plays in the lobby; the arena brings its own (`audio.attachRound`), and a controller has
    // none: the TV plays the round.
    if (next.screen !== root.dataset.music) {
      root.dataset.music = next.screen;
      if (next.screen === "lobby") audio.music("lobby");
      else if (next.controller) audio.music(null);
    }
  }

  render(next: Model) {
    const { party } = this.room;
    const { roomLobby } = this.shell;
    const { scene } = this;
    this.model = next;
    roomLobby.setSeat(next.own);
    this.showStatus();
    const controller = next.controller;
    if (
      party &&
      this.frame &&
      (this.frame.stage !== "running" || this.frame.round !== 1)
    ) {
      this.showCupWait(this.frame.stage === "lobby");
      return;
    }
    this.updateMenu(next);
    this.showScreen(next);
    scene.updateLoop(controller);
    roomLobby.updateShared(next);
    this.showResults(next);
    roomLobby.updateRoster(next, this.frame?.managerId);
    scene.looks.splice(0, scene.looks.length, ...next.looks);
    this.updatePads(next);
    this.updateMusic(next);
  }
}
