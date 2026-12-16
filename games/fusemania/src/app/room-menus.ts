import type { SongRoom } from "./room-screen.js";
import { menuKeys } from "fuse-ui";
import { speedLabel } from "./options.js";
import { RESUME_MS, resumeCount } from "./pause.js";
import { stepSpeed } from "./play-menu.js";
import { prefs, sfx } from "./page-services.js";

export class RoomMenus {
  private readonly roomApp: SongRoom;
  // ---- the pause ----
  /** The song time the picture stands at while paused, and when RESUME's count-in ends (0: none is running). */
  /** A paused song was given up: it stays silent and still until the room has left it. */
  leavingSong;

  pausedMs;

  private resumeAt;
  /** Whether the open room menu is the host's: the room can change hands under it. */
  private menuHost;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;
    this.leavingSong = false;
    this.pausedMs = 0;
    this.resumeAt = 0;
    this.menuHost = false;

    roomApp.page.pause = () => {
      if (roomApp.page.pauseClock.paused || !this.pausable()) return;
      roomApp.page.letGoAll();
      // Before the song clock has the room's position it reads 0: the room's own is the one to stand at.
      this.pausedMs =
        roomApp.pads.songClock.songMs() || (roomApp.runtime.songMs() ?? 0);
      roomApp.page.pauseClock.pause();
      // The song stops where it is; RESUME starts it again on the room's clock.
      roomApp.pads.songClock.stop();
      this.resumeAt = 0;
      roomApp.stage.playMenu.open({
        kind: "solo",
        title: roomApp.run.model?.title ?? "",
        speed: prefs.speed,
      });
    };

    roomApp.page.unpause = (leaving = false) => {
      this.leavingSong = leaving && roomApp.page.pauseClock.paused;
      this.resumeAt = 0;
      roomApp.stage.playMenu.close();
      roomApp.page.pauseClock.resume();
    };
    // Arrows walk a result's buttons, Enter presses the one in focus: no mouse needed. The menu over a song has its own.
    menuKeys(roomApp.stage.results.actions, {
      enabled: () => !roomApp.run.model?.playing,
    });

    roomApp.stage.pauseButton.onclick = this.openMenu;
  }

  readonly pausable = () =>
    this.roomApp.connection.solo &&
    !!this.roomApp.run.model?.playing &&
    this.roomApp.runtime.songMs() !== undefined;
  /** A room's song has a menu, not a pause: the song is everybody's and goes on behind it. */
  readonly menuable = () =>
    !this.roomApp.connection.party &&
    !this.roomApp.connection.solo &&
    !this.roomApp.connection.display &&
    this.roomApp.run.model?.screen === "play" &&
    this.roomApp.view.lastStage === "running";

  private readonly openRoomMenu = () => {
    // A restart that is on its way is not asked for twice.
    if (
      this.roomApp.stage.playMenu.isOpen ||
      !this.menuable() ||
      this.roomApp.playback.restarting
    )
      return;
    this.roomApp.page.letGoAll();
    this.menuHost = this.roomApp.connection.viewer.host;
    this.roomApp.stage.playMenu.open({
      kind: this.menuHost ? "host" : "guest",
      title: this.roomApp.run.model?.title ?? "",
      speed: prefs.speed,
    });
  };
  /** Counts in, so the hands are back on the keys when the arrows move again. */
  readonly resume = () => {
    // A room's song never stopped: its menu just closes.
    if (!this.roomApp.page.pauseClock.paused)
      return this.roomApp.stage.playMenu.close();
    if (this.resumeAt) return;
    this.resumeAt = performance.now() + RESUME_MS;
    this.roomApp.stage.playMenu.count(resumeCount(RESUME_MS));
  };
  /** Escape and the II button: a pause alone, the room's menu with others. */
  readonly openMenu = () =>
    this.roomApp.connection.solo
      ? this.roomApp.page.pause()
      : this.openRoomMenu();
  /** One step slower or faster, from the keys while a song plays: said on screen, and kept. */
  readonly nudgeSpeed = (direction: -1 | 1) => {
    const speed = stepSpeed(prefs.speed, direction);
    if (speed !== prefs.speed) {
      sfx.blip();
      this.roomApp.lobby.setSpeed(speed);
    }
    this.roomApp.stage.flash.show(
      `SPEED ${speedLabel(speed)}`,
      performance.now(),
    );
  };

  readonly syncPauseMenu = (now: number) => {
    const paused = this.roomApp.page.pauseClock.paused;
    if (paused && !this.pausable()) this.roomApp.page.unpause();
    else if (paused && this.resumeAt) {
      if (now >= this.resumeAt) this.roomApp.page.unpause();
      else this.roomApp.stage.playMenu.count(resumeCount(this.resumeAt - now));
    }
    this.refreshRoomMenu();
    this.roomApp.stage.flash.frame(performance.now());
  };

  private readonly refreshRoomMenu = () => {
    // A room's menu goes with its song: the song ended, or the host took the room elsewhere.
    if (
      !this.roomApp.connection.solo &&
      this.roomApp.stage.playMenu.isOpen &&
      !this.menuable()
    )
      this.roomApp.stage.playMenu.close();
    // The room changed hands under the menu: it shows what this player may do now.
    if (
      !this.roomApp.connection.solo &&
      this.roomApp.stage.playMenu.isOpen &&
      this.menuHost !== this.roomApp.connection.viewer.host
    ) {
      this.roomApp.stage.playMenu.close();
      this.openRoomMenu();
    }
  };
}
