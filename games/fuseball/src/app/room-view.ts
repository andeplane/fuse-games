import { resultBar, resultReport } from "./result-report.js";
import { type View } from "../online/game.js";
import { teamColor } from "../render/palette.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./game-room.js";
import { party, setText, coarse, social } from "./page-services.js";

function memberStatus(member: Model["lobby"]["members"][number], size: number) {
  const side = member.side === 0 ? "CYAN" : "MAGENTA";
  if (member.bot) return size > 1 ? "BOT · " + side : "BOT";
  return member.connected ? side : "OFFLINE";
}
export class RoomView {
  private readonly game: GameRoom;
  constructor(game: GameRoom) {
    this.game = game;
  }
  private showRoomScreen(next: Model, view: View) {
    this.game.layout.ownSeat = next.lobby.members.find((member) => member.you);
    this.game.layout.connecting.hidden = !party || view.stage !== "lobby";
    if (!this.game.layout.connecting.hidden)
      setText(this.game.layout.connecting, "Joining the Cup…");
    this.game.layout.main.dataset.screen = next.screen;
    this.game.layout.main.dataset.stage = view.stage;
    this.game.layout.main.dataset.phase = view.world?.phase ?? "";
    this.game.layout.main.dataset.score = view.world
      ? view.world.score.join("-")
      : "";
    this.game.layout.main.dataset.riding = String(next.riding);
    this.game.lobby.lobby.hidden = !!party || next.screen !== "lobby";
    this.game.stage.stage.hidden = next.screen !== "play";
    this.game.stage.playScreen.update(
      next.screen === "play" &&
        view.stage === "running" &&
        !this.game.access.display,
    );
    this.game.stage.controller.hidden = next.screen !== "controller";
    this.game.lobby.nameEntry.form.hidden = !!party || !next.askName;
  }

  private showLobbyRoster(next: Model, view: View) {
    // Lobby.
    this.game.lobby.roster.update(
      next.lobby.members.map((member) => ({
        id: member.id,
        removableBot: next.lobby.removable.includes(member.id),
        slot: member.slot,
        // Alone with the bots there is nobody to tell apart from: the seat reads "You", not "You (you)".
        name:
          member.you && !this.game.access.solo
            ? `${member.name} (you)`
            : member.name,
        color: teamColor(member.side),
        status: memberStatus(member, next.lobby.size),
      })),
    );
    this.game.layout.roomLayout.update(
      next.lobby.members.length,
      2 * view.settings.size,
    );
    this.game.lobby.addBot.hidden = !next.lobby.canAddBot;
    this.game.lobby.switchSide.hidden = !next.lobby.canSwitch;
    this.game.lobby.modes.update(next.lobby.size, next.lobby.editable);
    this.game.lobby.start.hidden = !next.lobby.showStart;
    this.game.lobby.start.disabled = !next.lobby.canStart;
    setText(this.game.lobby.lobbyNote, next.lobby.note);
    this.game.lobby.lobbyNote.hidden = !next.lobby.note;
  }

  private showMatchSettings(next: Model, view: View) {
    this.game.lobby.tvOption.hidden = !(
      this.game.access.viewer.host &&
      !this.game.access.display &&
      !this.game.access.solo
    );
    if (this.game.lobby.tvToggle.checked !== view.settings.display)
      this.game.lobby.tvToggle.checked = view.settings.display;
    this.game.lobby.tvLink.hidden = !view.settings.display;
    this.game.lobby.picker.update(
      view.settings.mapId,
      next.lobby.editable,
      view.settings.seed,
    );
    this.game.lobby.seeds.update(
      view.settings.mapId,
      view.settings.seed,
      next.lobby.editable,
    );
    this.game.lobby.lobbySide.hidden = this.game.access.display;
  }

  private syncControlsGuide(next: Model, view: View) {
    const touchGuide = coarse() || next.screen === "controller";
    const watching =
      this.game.access.display || (view.stage !== "lobby" && !next.riding);
    this.game.page.menu.update({
      canLeave: !party,
      canLobby:
        !party &&
        this.game.access.viewer.host &&
        view.stage !== "lobby" &&
        !this.game.access.display,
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

  private showArenaScore(next: Model) {
    // The arena.
    this.game.stage.sideNodes.forEach((node, slot) => {
      const mates = next.sides.filter((side) => side.slot === slot);
      setText(
        node,
        mates
          .map(
            (side) =>
              `${side.name}${side.you ? " (you)" : ""}${side.away ? " · away" : ""}`,
          )
          .join(" · "),
      );
      node.classList.toggle(
        "you",
        mates.some((side) => side.you),
      );
    });
    setText(this.game.stage.arenaName, next.mapName.toUpperCase());
    setText(this.game.stage.note, next.note);
    this.game.stage.note.hidden = !next.note;
  }

  private showArenaControls(next: Model) {
    this.game.stage.touch.hidden = !(
      coarse() &&
      next.riding &&
      !this.game.access.display
    );
    // Pads that leave the screen under a thumb let go of it.
    this.game.stage.touchPads.show(
      !this.game.stage.touch.hidden && !this.game.stage.stage.hidden,
    );
    this.game.stage.controllerPads.set.show(!this.game.stage.controller.hidden);
  }

  private showPhoneController(next: Model) {
    // The phone controller.
    const mine = next.sides.find((side) => side.you);
    if (mine) {
      this.game.stage.controller.style.setProperty("--c", teamColor(mine.slot));
      setText(
        this.game.stage.controllerName,
        `${mine.slot === 0 ? "CYAN" : "MAGENTA"} · ${mine.name}`,
      );
    }
    setText(this.game.stage.controllerState, next.status);
    this.game.stage.controllerResult.hidden =
      !!party || !(next.result && next.result.host);
    setText(this.game.stage.controllerWaiting, next.result?.waiting ?? "");
    this.game.stage.controllerWaiting.hidden = !!party || !next.result?.waiting;
  }

  private showRoundResults(next: Model) {
    // Result.
    const result = party ? undefined : next.result;
    this.game.stage.liveResults.render(
      next.screen === "controller" ? undefined : result,
      {
        friends: social.friends,
        report: (result, friend) =>
          resultReport(result, { color: teamColor, friend }),
        bar: resultBar,
      },
    );
  }

  render(next: Model, view: View) {
    if (this.game.layout.over) return;
    this.game.picture.model = next;
    this.showRoomScreen(next, view);
    this.showLobbyRoster(next, view);
    this.showMatchSettings(next, view);
    this.syncControlsGuide(next, view);
    this.showArenaScore(next);
    this.showArenaControls(next);
    this.showPhoneController(next);
    this.showRoundResults(next);
  }
}
