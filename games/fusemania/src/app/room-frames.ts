import type { Model } from "./presenter.js";
import type { WorldView } from "../engine/index.js";
import type { SongRoom } from "./room-screen.js";
import { keyLabel } from "./prefs.js";
import { latencyText } from "./latency.js";
import {
  prefs,
  coarse,
  debugTiming,
  audio,
  updatePrefs,
  withFlags,
  endpoints,
} from "./page-services.js";
import { songs } from "./song-catalog.js";

const DEFAULT_BPM = 120;
const MS_PER_SECOND = 1000;

const LATENCY_REFRESH_MS = 500;

export class RoomFrames {
  private readonly roomApp: SongRoom;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;

    requestAnimationFrame(this.frame);

    if (debugTiming)
      void import("./timing-lab.js").then(({ createTimingLab }) => {
        if (roomApp.pads.labGone) return;
        roomApp.pads.lab = createTimingLab({
          mode: "game",
          doc: document,
          win: window,
          audio,
          songClock: roomApp.pads.songClock,
          probe: roomApp.pads.probe,
          frameLead: roomApp.pads.frameLead,
          prefs: () => prefs,
          setPrefs(next) {
            updatePrefs(next);
            roomApp.lobby.panel.refresh();
          },
          latencyContext: roomApp.playback.latencyContext,
          openScreen() {
            location.href = withFlags(endpoints.appUrl("?timing"));
          },
          now: () => performance.now(),
        });
        document.body.append(roomApp.pads.lab.element);
      });
    // For smokes and for a player's bug report: where the sound, the room and the picture are, read from the console.
    Object.assign(window, {
      fusemania: {
        clock: () => ({
          audible: roomApp.pads.songClock.audible,
          driftMs: roomApp.pads.songClock.drift,
          heardMs: roomApp.pads.songClock.songMs(),
          roomMs: roomApp.runtime.songMs(),
          latencyMs: (audio.clock()?.latency() ?? 0) * MS_PER_SECOND,
          loaded: songs.settled(roomApp.runtime.roomState()?.world?.song ?? ""),
          held: roomApp.runtime.held(),
        }),
        view: () =>
          roomApp.runtime.picture(
            roomApp.pads.songClock.songMs() - prefs.offsetMs,
          ),
        /** Press-to-handler and press-to-frame percentiles, the audio clock's figures and this run's hit errors. */
        latency: () => ({
          ...roomApp.pads.probe.report(),
          ...roomApp.playback.latencyContext(),
        }),
        latencyText: () =>
          latencyText(
            roomApp.pads.probe.report(),
            roomApp.playback.latencyContext(),
          ),
        /** A `?debugtiming` page's whole session: what the panel shows, and its log as JSON lines. */
        timing: () => roomApp.pads.lab?.snapshot(),
        timingLog: () => roomApp.pads.lab?.logText() ?? "",
        /** This device's own notes in the song being played: `[ms, column, kind]`. */
        notes: () => {
          const world = roomApp.runtime.roomState()?.world;
          const mine = world?.players.find(
            (each) => each.id === roomApp.connection.viewer.me,
          );
          const chart =
            world && mine && roomApp.library.steps(world.song, mine.chart);
          return (chart?.notes ?? []).map((note) => [
            note.ms,
            note.column,
            note.kind,
          ]);
        },
      },
    });
  }

  private readonly playbackTime = (
    now: number,
    {
      running,
      still,
      worldMs,
    }: { running: boolean; still: boolean; worldMs: number },
  ) => {
    if (!running) return worldMs;
    return still
      ? this.roomApp.menus.pausedMs
      : this.roomApp.pads.songClock.songMs(now);
  };

  private readonly frame = (now: number) => {
    // Asked first, so one bad frame cannot stop the drawing for good.
    if (!this.roomApp.layout.over) requestAnimationFrame(this.frame);
    const began = performance.now();
    this.roomApp.pads.probe.frameStart(now, began);
    this.roomApp.pads.frameLead.frame(now);
    this.roomApp.playback.sampleSongClock();
    this.drawFrame(this.roomApp.playback.syncPlayback(now), { now, began });
  };

  private drawFrame(
    playback: ReturnType<SongRoom["playback"]["syncPlayback"]>,
    { now, began }: { now: number; began: number },
  ) {
    const { world } = playback;
    if (
      !this.roomApp.run.model ||
      this.roomApp.run.model.screen === "lobby" ||
      !world
    ) {
      this.roomApp.run.before = undefined;
      this.roomApp.stage.unlock.hidden =
        this.roomApp.stage.loadFailed.hidden =
        this.roomApp.stage.holdNote.hidden =
          true;
      return;
    }
    const { running, epoch, heard } = this.prepareSong(playback, {
      now,
      world,
      model: this.roomApp.run.model,
    });
    const { state, song } = playback;
    const view = this.roomApp.runtime.picture(heard - prefs.offsetMs);
    if (!view) return;
    const local = this.roomApp.run.model.localSlot;
    const { mine, timing } = this.roomApp.run.samplePerformance(view, {
      local,
      running,
      epoch,
      heard,
      state,
      song,
    });
    if (this.roomApp.stage.element.hidden) return;
    this.drawSong(view, {
      heard,
      timing,
      model: this.roomApp.run.model,
      local,
    });
    this.finishFrame(view, {
      began,
      mine,
      running,
      epoch,
      title: this.roomApp.run.model.title,
    });
  }

  private prepareSong(
    playback: ReturnType<SongRoom["playback"]["syncPlayback"]>,
    {
      now,
      world,
      model,
    }: { now: number; world: NonNullable<typeof playback.world>; model: Model },
  ) {
    const { state, roomMs, held, still } = playback;
    this.roomApp.playback.showSongHold(model, held, world.song);
    const running = roomMs !== undefined;
    const silent = this.roomApp.playback.showAudioAvailability(model, {
      waiting: held,
      running,
    });
    // Sound that has been heard in this match and stops for a moment (a tab left and returned to) restarts nothing.
    const epoch = state?.epoch ?? -1;
    this.roomApp.playback.syncSilentStart({
      silent,
      running,
      epoch,
      worldMs: world.ms,
    });
    const heard = this.playbackTime(now, { running, still, worldMs: world.ms });
    return { running, epoch, heard };
  }

  private finishFrame(
    view: WorldView,
    {
      began,
      mine,
      running,
      epoch,
      title,
    }: {
      began: number;
      mine: WorldView["players"][number] | undefined;
      running: boolean;
      epoch: number;
      title: string;
    },
  ) {
    const done = performance.now();
    this.roomApp.pads.probe.frameEnd(done);
    this.roomApp.pads.lab?.frame(began, done, {
      mine: mine && !mine.bot ? mine : undefined,
      running,
      audible: this.roomApp.pads.songClock.audible,
      epoch,
      song: view.song,
      title,
    });
    this.refreshLatency(done);
  }

  private drawSong(
    view: WorldView,
    {
      heard,
      timing,
      model,
      local,
    }: {
      heard: number;
      timing: ReturnType<SongRoom["library"]["timing"]>;
      model: Model;
      local: number;
    },
  ) {
    // The frame is seen a refresh after it starts: the arrows are drawn where the sound will be then.
    const drawn = heard + this.roomApp.pads.frameLead.ms + prefs.visualMs;
    const beat = timing?.beatAt(drawn / MS_PER_SECOND) ?? 0;
    this.roomApp.run.scene.draw(view, {
      songMs: drawn,
      beat,
      bpm: timing?.bpmAt(beat) ?? DEFAULT_BPM,
      steps: this.roomApp.run.stepsOf(view),
      names: model.names,
      local,
      speed: prefs.speed,
      down: prefs.down,
      title: model.title,
      chartNames: model.chartNames,
      totals: model.totals,
      totalSongs: model.totalSongs,
      itemKey: coarse() ? "ITEM" : keyLabel(prefs.keys.item[0] ?? ""),
      sideInset: this.roomApp.layout.hud.sideInset,
      topInset: this.roomApp.layout.hud.topInset,
      titleInsets: this.roomApp.layout.hud.titleInsets,
    });
  }
  private readonly refreshLatency = (done: number) => {
    if (
      this.roomApp.playback.latencyBox &&
      done - this.roomApp.playback.latencyShown > LATENCY_REFRESH_MS
    ) {
      this.roomApp.playback.latencyShown = done;
      this.roomApp.playback.latencyBox.textContent = latencyText(
        this.roomApp.pads.probe.report(),
        this.roomApp.playback.latencyContext(),
      );
    }
  };
}
