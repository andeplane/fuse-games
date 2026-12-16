import type { SongRoom } from "./room-screen.js";
import { type ClockedSong } from "fuse-ui/game-audio";
import { el } from "fuse-ui";
import { type Model } from "./presenter.js";
import { measureBias } from "./timing-bias.js";
import { SONG_LOAD_TRIES } from "./song-load.js";
import { audio, prefs, coarse } from "./page-services.js";
import { songs } from "./song-catalog.js";

const SILENT_RESTART_WINDOW_MS = 30_000;

function showLatency(screen: HTMLElement) {
  const latencyBox = new URLSearchParams(location.search).has("latency")
    ? el("pre", "", "fm-latency")
    : undefined;
  if (latencyBox) screen.append(latencyBox);
  return latencyBox;
}

function readyForSong(model: Model | undefined, song: string) {
  if (!model || model.screen === "lobby") return false;
  return model.screen !== "play" || songs.settled(song);
}

const MS_PER_SECOND = 1000;

export class RoomPlayback {
  private readonly roomApp: SongRoom;

  readonly latencyBox;

  latencyShown;
  /** A solo song that began before the browser let sound out starts over once it does. */
  restarting;
  /** A solo song that began before the browser let sound out starts over once it does. */
  private startedSilent;
  /** A solo song that began before the browser let sound out starts over once it does. */
  private heardEpoch;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;
    this.latencyBox = showLatency(roomApp.stage.screen);
    this.latencyShown = 0;
    this.restarting = false;
    this.startedSilent = false;
    this.heardEpoch = -1;
  }

  readonly latencyContext = () => {
    const bias = measureBias(this.roomApp.run.collector.hits()),
      detail = audio.clock()?.latencies?.();
    return {
      baseMs:
        detail?.base === undefined ? undefined : detail.base * MS_PER_SECOND,
      outputMs:
        detail?.output === undefined
          ? undefined
          : detail.output * MS_PER_SECOND,
      driftMs: this.roomApp.pads.songClock.drift,
      audible: this.roomApp.pads.songClock.audible,
      offsetMs: prefs.offsetMs,
      hits: bias,
    };
  };

  readonly restartSong = () => {
    this.roomApp.page.unpause(true);
    // START is refused while the match runs: it is sent once the room is back at the song select.
    // Refused itself (this is no longer the host), nothing is waited for.
    this.restarting = this.roomApp.runtime.command({
      type: "action",
      action: "lobby",
    });
  };

  readonly sampleSongClock = () => {
    this.roomApp.pads.songClock.sample();
    const mapping = this.roomApp.pads.songClock.mapping();
    if (mapping)
      this.roomApp.pads.probe.clock(mapping.reading, mapping.smoothed);
    if (mapping?.pairedMs !== undefined)
      this.roomApp.pads.probe.pair(mapping.pairedMs);
  };

  private readonly syncRestart = (
    state: ReturnType<SongRoom["runtime"]["roomState"]>,
  ) => {
    this.roomApp.stage.pauseButton.hidden =
      this.roomApp.stage.playMenu.isOpen ||
      !(this.roomApp.menus.pausable() || this.roomApp.menus.menuable()) ||
      !coarse() ||
      this.roomApp.connection.display;
    if (this.restarting && state?.stage === "lobby") {
      this.restarting = false;
      // Should START be refused, the song select it was hidden behind is there again.
      this.roomApp.lobby.element.hidden =
        this.roomApp.run.model?.screen !== "lobby";
      this.roomApp.runtime.command({ type: "action", action: "start" });
    }
  };

  readonly showSongHold = (model: Model, waiting: boolean, songId: string) => {
    this.roomApp.stage.holdNote.hidden = !waiting || model.screen !== "play";
    if (waiting && !this.roomApp.stage.holdNote.hidden)
      this.roomApp.stage.songHold.update(
        model.waiting,
        songs.settled(songId),
        songs.progress(songId),
      );
  };

  readonly showAudioAvailability = (
    model: Model,
    playback: { waiting: boolean; running: boolean },
  ) => {
    const { waiting, running } = playback;
    const silent =
      running &&
      model.screen === "play" &&
      !audio.forcedMute &&
      !audio.prefs.muted &&
      audio.clock()?.running === false;
    this.roomApp.stage.unlock.hidden = !silent || !!waiting;
    this.roomApp.stage.loadFailed.hidden =
      silent || !running || !!waiting || songs.failures() < SONG_LOAD_TRIES;
    return silent;
  };

  readonly syncSilentStart = (playback: {
    silent: boolean;
    running: boolean;
    epoch: number;
    worldMs: number;
  }) => {
    const { silent, running, epoch, worldMs } = playback;
    if (!silent && running && audio.clock()?.running) this.heardEpoch = epoch;
    if (silent && this.roomApp.connection.solo && this.heardEpoch !== epoch)
      this.startedSilent = true;
    else if (this.startedSilent && running) {
      this.startedSilent = false;
      if (worldMs < SILENT_RESTART_WINDOW_MS) {
        // START is refused while the match runs: it is sent once the room is back at the song select.
        this.roomApp.runtime.command({ type: "action", action: "lobby" });
        this.restarting = true;
      }
    }
  };

  private readonly screenTrack = (
    world:
      | NonNullable<ReturnType<SongRoom["runtime"]["roomState"]>>["world"]
      | undefined,
    roomMs: number | undefined,
  ): ClockedSong | undefined => {
    // A phone that is a controller makes no music: the shared screen does.
    return world &&
      roomMs !== undefined &&
      this.roomApp.run.model?.screen === "play"
      ? songs.song(world.song)
      : undefined;
  };

  syncPlayback(now: number) {
    const state = this.roomApp.runtime.roomState();
    const roomMs = this.roomApp.runtime.songMs();
    const world = state?.world;
    const song = this.screenTrack(world, roomMs);
    // A started song waits for every device's audio: this one says when it is done getting it, or needs none (a
    // phone that is a pad makes no music).
    const held = this.roomApp.runtime.held();
    if (held && world && readyForSong(this.roomApp.run.model, world.song))
      this.roomApp.runtime.ready();
    this.roomApp.menus.syncPauseMenu(now);
    // A paused song is silent and stays where it stood: it is not followed until the clock runs again.
    if (this.roomApp.menus.leavingSong && state?.stage !== "running")
      this.roomApp.menus.leavingSong = false;
    const still =
      this.roomApp.page.pauseClock.paused || this.roomApp.menus.leavingSong;
    // Held, the song is silent at its first moment; it starts when the room lets it go.
    if (!still)
      this.roomApp.pads.songClock.follow(roomMs, held ? undefined : song);
    this.syncRestart(state);
    return { state, roomMs, world, song, held, still };
  }
}
