import { CAPACITY } from "../basics.js";
import { type View } from "../online/game.js";
import { laneColor, laneName } from "../render/palette.js";
import { resultBar, resultReport } from "./result-report.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./game-room.js";
import { party, setText, coarse, social } from "./page-services.js";

export class RoomView {
  private readonly game: GameRoom;
  constructor(game: GameRoom) {
    this.game = game;
  }

  private showRoomScreen(next: Model, view: View) {
    this.game.layout.connecting.hidden = true;
    this.game.layout.main.dataset.screen = next.screen;
    this.game.layout.main.dataset.stage = view.stage;
    this.game.layout.main.dataset.phase = view.world?.phase ?? "";
    this.game.layout.main.dataset.round = String(view.world?.round ?? 0);
    this.game.layout.main.dataset.riding = String(next.riding);
    this.game.lobby.lobby.hidden = next.screen !== "lobby";
    this.game.page.roomCode.hidden = !this.game.lobby.lobby.hidden;
    this.game.stage.stage.hidden = next.screen !== "play";
    this.game.stage.controller.hidden = next.screen !== "controller";
    this.game.lobby.nameEntry.form.hidden = !!party || !next.askName;
  }

  private showLobbySettings(next: Model, view: View) {
    // Lobby.
    this.game.lobby.roster.update(
      next.lobby.members.map((member) => ({
        id: member.id,
        removableBot: next.lobby.removable.includes(member.id),
        slot: member.slot,
        name:
          member.you && !this.game.access.solo
            ? `${member.name} (you)`
            : member.name,
        color: laneColor(member.slot),
        status: member.bot
          ? "BOT"
          : member.connected
            ? laneName(member.slot)
            : "OFFLINE",
      })),
    );
    this.game.lobby.addBot.hidden = !next.lobby.canAddBot;
    this.game.lobby.start.hidden = !next.lobby.showStart;
    this.game.lobby.start.disabled = !next.lobby.canStart;
    setText(this.game.lobby.lobbyNote, next.lobby.note);
    this.game.lobby.lobbyNote.hidden = !next.lobby.note;
    this.game.lobby.tvLink.hidden = !(
      view.settings.display &&
      this.game.access.viewer.host &&
      !this.game.access.display &&
      !this.game.access.solo
    );
    this.game.lobby.picker.update(view.settings, next.lobby.editable);
    this.game.layout.roomLayout.update(next.lobby.members.length, CAPACITY);
    this.game.lobby.lobbySide.hidden = this.game.access.display;
  }

  private syncControlsGuide(next: Model, view: View) {
    const touchGuide = coarse() || next.screen === "controller";
    const watching =
      this.game.access.display || (view.stage !== "lobby" && !next.riding);
    this.game.page.menu.update({
      canLobby:
        !party &&
        this.game.access.viewer.host &&
        view.stage !== "lobby" &&
        !this.game.access.display,
      canLeave: !party,
      touch: touchGuide,
      spectator: watching && view.stage === "running",
      display: this.game.access.display,
    });
    this.game.page.roundControls.update({
      round: next.guideKey,
      visible: next.controlsVisible,
      touch: touchGuide,
      spectator: watching,
      display: this.game.access.display,
    });
    const guideParent =
      next.screen === "controller"
        ? this.game.stage.controller
        : this.game.stage.screen;
    if (this.game.page.roundControls.element.parentElement !== guideParent)
      guideParent.append(this.game.page.roundControls.element);
  }

  private showDeckControls(next: Model, view: View) {
    // The deck.
    setText(this.game.stage.note, next.note);
    this.game.stage.note.hidden = !next.note;
    // Only while the round runs: the results and the lobby are tapped, not played.
    const playing = view.stage === "running" && !next.result;
    this.game.stage.playScreen.update(
      next.screen === "play" && playing && !this.game.access.display,
    );
    this.game.stage.touch.hidden = !(
      coarse() &&
      next.riding &&
      !this.game.access.display &&
      playing
    );
    this.game.layout.main.dataset.touch = String(!this.game.stage.touch.hidden);
    this.game.stage.touchPads.show(
      !this.game.stage.touch.hidden && !this.game.stage.stage.hidden,
    );
    this.game.stage.controllerPads.set.show(!this.game.stage.controller.hidden);
    this.game.picture.scene.resize();
  }

  private showPhoneController(next: Model) {
    // The phone controller.
    const mine = next.riders.find((rider) => rider.you);
    if (mine) {
      this.game.stage.controller.style.setProperty("--c", laneColor(mine.slot));
      setText(
        this.game.stage.controllerName,
        `${laneName(mine.slot)} · ${mine.name}`,
      );
    }
    setText(this.game.stage.controllerState, next.status);
    this.game.stage.controllerResult.hidden = !(
      next.result && next.result.host
    );
  }

  private showRoundResults(next: Model) {
    // Result: the shared screen, on every device but a phone held as a pad.
    const result = next.result;
    this.game.stage.liveResults.render(
      next.screen === "controller" ? undefined : result,
      {
        friends: social.friends,
        report: (result, friend) =>
          resultReport(result, { color: laneColor, friend }),
        bar: resultBar,
      },
    );
  }

  render(next: Model, view: View) {
    if (this.game.layout.over) return;
    this.game.picture.model = next;
    if (party && view.stage !== "running") {
      this.game.stage.stage.hidden = this.game.stage.controller.hidden = true;
      this.game.stage.playScreen.update(false);
      this.game.layout.connecting.hidden = false;
      setText(
        this.game.layout.connecting,
        view.stage === "lobby" ? "Joining the Cup…" : "Confirming the round…",
      );
      return;
    }
    this.showRoomScreen(next, view);
    this.showLobbySettings(next, view);
    this.syncControlsGuide(next, view);
    this.showDeckControls(next, view);
    this.showPhoneController(next);
    this.showRoundResults(next);
  }
}
