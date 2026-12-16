import type { ClockedSong } from "fuse-ui/game-audio";
import type { SongRoom } from "./room-screen.js";
import { type Steps, type WorldView } from "../engine/index.js";
import { createScene } from "../render/scene.js";
import { browserCanvas } from "./attract.js";
import { cuesBetween } from "./audio.js";
import { songShape } from "./song-fx.js";
import { type Model } from "./presenter.js";
import { createRunLogger } from "./run-log.js";
import { sfx, prefs } from "./page-services.js";
import { resultTiming, reportGraph } from "./run-card.js";

const HIT_VIBRATION_MS = 40;
const MS_PER_SECOND = 1000;

export class RoomRun {
  private readonly roomApp: SongRoom;
  // ---- drawing: the room's newest world, this device's own keys played ahead to what it hears, once per frame ----
  readonly scene;

  model: Model | undefined;

  private stepsKey;

  private steps: Steps[];

  before: WorldView | undefined;
  readonly collector;
  readonly judgeTiming;
  readonly clearTiming;
  // ---- the run as the result graphs it: every step's offset, the misses and the combo ----
  private readonly runLogger;

  reportDue;
  readonly drawGraph;
  private readonly showReport;
  readonly clearGraph;
  constructor(roomApp: SongRoom) {
    this.roomApp = roomApp;
    this.scene = createScene(roomApp.stage.canvas, {
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      createCanvas: browserCanvas,
    });
    this.stepsKey = "";
    this.steps = [];
    // ---- timing: this device's own hit errors, and what they say about its input offset ----
    const { collector, judgeTiming, clearTiming } = resultTiming(
      roomApp.stage.card,
    );
    this.collector = collector;
    this.judgeTiming = judgeTiming;
    this.clearTiming = clearTiming;
    this.runLogger = createRunLogger();
    this.reportDue = false;

    const { drawGraph, showReport, clearGraph } = reportGraph(
      roomApp.stage.card,
    );
    this.drawGraph = drawGraph;
    this.showReport = showReport;
    this.clearGraph = clearGraph;
  }
  readonly stepsOf = (view: WorldView): readonly Steps[] => {
    const key = `${view.song}:${view.players.map((each) => each.chart).join()}`;
    if (key !== this.stepsKey) {
      this.stepsKey = key;
      this.steps = view.players.flatMap(
        (each) => this.roomApp.library.steps(view.song, each.chart) ?? [],
      );
    }
    return this.steps;
  };

  private readonly playStepCues = (view: WorldView, local: number) => {
    for (const player of local === -1 ? view.players : [view.players[local]!]) {
      for (const cue of cuesBetween(
        this.before?.players[player.slot],
        player,
      )) {
        sfx.play(cue);
        if (local !== -1 && (cue === "struck" || cue === "mine"))
          navigator.vibrate?.(HIT_VIBRATION_MS);
      }
    }
    this.before = view;
  };

  private readonly recordLocalRun = (
    mine: WorldView["players"][number],
    sample: {
      running: boolean;
      epoch: number;
      heard: number;
      endMs: number;
      finished: boolean;
    },
  ) => {
    const { running, epoch, heard, finished, endMs } = sample;
    if (running && this.roomApp.pads.songClock.audible)
      this.collector.observe(mine, `${epoch}:${prefs.offsetMs}`);
    this.runLogger.observe(mine, String(epoch), heard - prefs.offsetMs);
    // The frame after the song ended has its last steps in it: that is the run the result graphs.
    if (this.reportDue && finished) {
      this.reportDue = false;
      const log = this.runLogger.log();
      this.showReport(
        {
          steps: [...log.steps],
          misses: [...log.misses],
          combo: [...log.combo],
          unplaced: log.unplaced,
        },
        endMs,
      );
    }
  };

  readonly samplePerformance = (
    view: WorldView,
    sample: {
      local: number;
      running: boolean;
      epoch: number;
      heard: number;
      state: ReturnType<SongRoom["runtime"]["roomState"]>;
      song: ClockedSong | undefined;
    },
  ) => {
    const { local, running, epoch, heard, state, song } = sample;
    this.playStepCues(view, local);
    // Only what was played by ear counts: a silent page or a phone used as a pad plays to another clock.
    const mine = local === -1 ? undefined : view.players[local];
    if (mine && !mine.bot)
      this.recordLocalRun(mine, {
        running,
        epoch,
        heard,
        endMs: view.endMs,
        finished: state?.stage === "over",
      });
    const timing = this.roomApp.library.timing(view.song);
    // Fade and Ping-pong change this device's own song, for the rider playing on it. A shared screen plays one song
    // for everybody in the room, so there it is left alone.
    if (song) {
      const shape = mine
        ? songShape(
            mine.effects,
            heard,
            timing?.beatAt(heard / MS_PER_SECOND) ?? 0,
          )
        : undefined;
      song.shape(shape?.level ?? 1, shape?.pan ?? 0);
    }
    return { mine, timing };
  };
}
