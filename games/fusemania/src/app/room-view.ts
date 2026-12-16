import type { SongRoom } from "./room-screen.js";
import { BATTLE_MODE } from "../engine/index.js";
import { type View } from "../online/game.js";
import { slotColor } from "../render/palette.js";
import { type Model } from "./presenter.js";
import { sfx, coarse, setText } from "./page-services.js";
import { guide } from "./page-header.js";
import { resultUpdates } from "./room-results.js";

function roundStarting(view: View) {
  return view.stage === "running" && !!view.world && view.world.ms < 0;
}

export class RoomView {
  private readonly roomApp: SongRoom;

  private readonly showSongResults;

  lastStage;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;
    this.showSongResults = resultUpdates({
      results: roomApp.stage.results,
      controllerResult: roomApp.layout.controllerResult,
      controllerRematch: roomApp.layout.controllerRematch,
      controllerLobby: roomApp.layout.controllerLobby,
      rankedStatus: roomApp.stage.rankedStatus,
      rankedRetry: roomApp.stage.rankedRetry,
      card: roomApp.stage.card,
      drawGraph: roomApp.run.drawGraph,
    });
    this.lastStage = "";
  }

  private showRoomScreen(next: Model, view: View) {
    this.roomApp.layout.connecting.hidden = true;
    this.roomApp.layout.main.dataset.screen = next.screen;
    this.roomApp.layout.main.dataset.stage = view.stage;
    this.roomApp.layout.main.dataset.song =
      view.world?.song ?? view.settings.song;
    this.roomApp.layout.main.dataset.playing = String(next.playing);
    // A restart passes through the song select for a moment: it is not shown.
    this.roomApp.lobby.element.hidden =
      next.screen !== "lobby" || this.roomApp.playback.restarting;
    if (this.roomApp.lobby.element.hidden)
      this.roomApp.lobby.lobbyBar.menu.close();
    this.roomApp.stage.element.hidden = next.screen !== "play";
    this.roomApp.layout.controller.hidden = next.screen !== "controller";
    this.roomApp.lobby.nameEntry.form.hidden = !next.askName;
  }

  private syncSongPreview(next: Model, view: View) {
    // The song select's music plays in the lobby only; a match's song is the audio clock's.
    if (
      next.screen === "lobby" &&
      !this.roomApp.connection.display &&
      !this.roomApp.playback.restarting
    ) {
      this.roomApp.preview.show(view.settings.song);
    } else this.roomApp.preview.stop();
    if (view.stage === "over" && this.lastStage === "running" && next.result)
      sfx.fanfare(
        !next.result.rows.some((row) => row.you && /^[CD]$/.test(row.grade)),
      );
  }

  private syncTimingReport(view: View) {
    if (
      !this.roomApp.connection.party &&
      view.stage === "over" &&
      this.lastStage === "running" &&
      view.world
    ) {
      this.roomApp.run.judgeTiming(view.world.song);
      this.roomApp.run.reportDue = true;
    } else if (view.stage !== "over") {
      this.roomApp.run.clearTiming();
      this.roomApp.run.reportDue = false;
      this.roomApp.run.clearGraph();
    }
  }

  private syncStage(next: Model, view: View) {
    // A calibration or a key capture left open takes every key: it ends when the room moves on.
    if (view.stage !== this.lastStage) this.roomApp.lobby.panel.cancel();
    this.lastStage = view.stage;
    // Whoever is not the host is told why their song stopped or began again.
    const hostDid = this.roomApp.stage.hostWatch(view.stage, performance.now());
    if (
      hostDid &&
      !this.roomApp.connection.solo &&
      !this.roomApp.connection.viewer.host &&
      !this.roomApp.connection.display
    )
      this.roomApp.stage.flash.show(hostDid, performance.now());
    // A restart still prepares the lobby, in case the next start is refused.
    if (next.screen === "lobby") this.roomApp.lobby.renderLobby(next, view);
  }

  private syncControlsGuide(next: Model, view: View) {
    const touchGuide = coarse() || next.screen === "controller";
    const watching =
      this.roomApp.connection.display ||
      (view.stage !== "lobby" && !next.playing);
    this.roomApp.page.menu.update({
      canLobby:
        this.roomApp.connection.viewer.host &&
        view.stage !== "lobby" &&
        !this.roomApp.connection.display,
      touch: touchGuide,
      spectator: watching && view.stage === "running",
      display: this.roomApp.connection.display,
      controls: guide().controls,
    });
    this.roomApp.page.roundControls.update({
      round: view.matchId,
      visible: roundStarting(view),
      touch: touchGuide,
      spectator: watching,
      display: this.roomApp.connection.display,
      controls: guide().controls,
    });
    const guideParent =
      next.screen === "controller"
        ? this.roomApp.layout.controller
        : this.roomApp.stage.screen;
    if (this.roomApp.page.roundControls.element.parentElement !== guideParent)
      guideParent.append(this.roomApp.page.roundControls.element);
  }

  private showSongControls(next: Model, view: View) {
    // The song.
    setText(this.roomApp.stage.note, next.note);
    this.roomApp.stage.note.hidden = !next.note;
    // Only while the song runs: the results are tapped, not played.
    const live =
      next.screen === "play" &&
      next.playing &&
      !this.roomApp.connection.display &&
      !next.result;
    this.roomApp.layout.playScreen.update(live);
    const touchOn = coarse() && live;
    this.roomApp.pads.touch.row.hidden = !touchOn;
    const battle = view.play.mode === BATTLE_MODE;
    this.roomApp.pads.touch.item.hidden =
      this.roomApp.pads.controllerPads.item.hidden = !battle;
    this.roomApp.layout.main.dataset.touch = String(touchOn);
    this.roomApp.layout.measurePlayHud();
    this.roomApp.run.scene.resize();
  }

  private showPhoneController(next: Model) {
    // The phone controller.
    if (next.localSlot !== -1) {
      this.roomApp.layout.controller.style.setProperty(
        "--c",
        slotColor(next.localSlot),
      );
      setText(
        this.roomApp.layout.controllerName,
        next.names[next.localSlot] ?? "",
      );
    }
    setText(this.roomApp.layout.controllerState, next.status);
  }

  render(next: Model, view: View) {
    if (this.roomApp.layout.over) return;
    this.roomApp.run.model = next;
    this.roomApp.layout.ownSeat = view.seats.find(
      (seat) => seat.id === this.roomApp.connection.viewer.me && !seat.watcher,
    );
    if (this.roomApp.connection.party && next.screen === "lobby") {
      this.roomApp.layout.connecting.hidden = false;
      this.roomApp.stage.element.hidden =
        this.roomApp.layout.controller.hidden = true;
      return;
    }
    this.showRoomScreen(next, view);
    this.syncSongPreview(next, view);
    this.syncTimingReport(view);
    this.syncStage(next, view);
    this.syncControlsGuide(next, view);
    this.showSongControls(next, view);
    this.showPhoneController(next);
    this.showSongResults(next, !!this.roomApp.connection.party);
  }
}
